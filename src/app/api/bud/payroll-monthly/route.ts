import { isRoleAtLeast } from "@/app/root/_constants/types";
import { normalizeName, tokyoToday } from "@/app/system/kanri/_lib/kanri-core";
import { loadKanriPoints } from "@/app/system/kanri/_lib/kanri-points.server";
import { punchRelay } from "@/lib/attendance/kot-punch-push.server";
import { BUD_PAYROLL_ESTIMATE_SCOPE } from "@/lib/auth/bud-view-scopes";
import { budViewResponse } from "@/lib/auth/bud-view.server";
import { viewPermissionContext } from "@/lib/auth/view-permission.server";
import { type BaseWage, type PolicyCalc } from "@/lib/bud/crew-policy";
import { aporanFor, calculatePerson, makeDraft, roles, shiftMonth, skipAporan,
  type Day, type ImportedPerson, type MonthlyOptions, type State } from "@/lib/bud/payroll-monthly";
import { readClosingWorkbook } from "@/lib/bud/payroll-monthly/workbook";
import type { PayrollRosterStatus } from "@/lib/bud/payroll-monthly/roster";
import { payrollMultipartLimit, payrollWorkbookLimit } from "@/lib/bud/payroll-monthly/upload";
import { readMonthlyAttendance } from "@/lib/bud/payroll-monthly/attendance";
import { attendanceIssueMessage, type AttendanceIssue, type AttendanceNotice } from "@/lib/bud/payroll-monthly/attendance-check";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

export const maxDuration = 300;
type Db = ReturnType<typeof getSupabaseAdmin>;
type Import = { id: string; file_name: string; imported_at: string; importer_name: string; attempt: number; warnings: string[] };
type Month = {
  month: string; attendance_at: string | null; attendance_warnings: string[];
  attendance_issues: AttendanceIssue[] | null; attendance_notices: AttendanceNotice[];
  calculated_at: string | null; needs_calculation: boolean;
};
type SavedState = { employee_id: string; state: State; confirmed_at: string | null };
type Policy = { id: string; calc: PolicyCalc & { monthly: MonthlyOptions } };
type RosterRow = { employee_id: string; name: string; kot_employee_id: string | null; employment_type?: string | null } & PayrollRosterStatus;
class InputError extends Error {}

function checked<T>(response: { data: T; error: unknown }): T {
  if (response.error) throw response.error;
  return response.data;
}

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
const validMonth = (value: unknown): value is string => typeof value === "string" && /^[1-9]\d{3}-(0[1-9]|1[0-2])-01$/.test(value);
const workbookExtension = (name: unknown) => typeof name === "string" ? /\.(xlsm|xlsx)$/i.exec(name)?.[1].toLowerCase() : undefined;
const workbookType = (extension: string) => extension === "xlsm"
  ? "application/vnd.ms-excel.sheet.macroEnabled.12"
  : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

async function all<T>(read: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>) {
  const pageSize = 500;
  const rows: T[] = [];
  for (let offset = 0; ; offset += pageSize) {
    const page = checked(await read(offset, offset + pageSize - 1)) ?? [];
    rows.push(...page);
    if (page.length < pageSize) return rows;
  }
}

async function latestImport(db: Db, month: string): Promise<Import | null> {
  return checked(await db.from("bud_payroll_imports").select("id,file_name,imported_at,importer_name,attempt,warnings")
    .eq("month", month).order("attempt", { ascending: false }).limit(1).maybeSingle()) as Import | null;
}

async function readStates(db: Db, month: string, kind: "baseline" | "result") {
  return all<SavedState>((from, to) => db.from("bud_payroll_person_states").select("employee_id,state,confirmed_at")
    .eq("month", month).eq("kind", kind).order("employee_id").range(from, to));
}

async function readPeople(db: Db, id: string) {
  return all<ImportedPerson>((from, to) => db.from("bud_payroll_import_people")
    .select("name,employee_id,role,telema,credit,kanden,aporan").eq("import_id", id).order("name_key").range(from, to));
}

async function monthStatus(db: Db, month: string) {
  return checked(await db.from("bud_payroll_months").select("*").eq("month", month).maybeSingle()) as Month | null;
}

async function checkedAttendance(db: Db, month: string) {
  const status = await monthStatus(db, month);
  const count = status?.attendance_issues?.length ?? 0;
  if (count) throw new InputError(attendanceIssueMessage(count));
  return status;
}

async function policyFor(db: Db, month: string): Promise<Policy> {
  const policy = checked(await db.from("bud_crew_policy_versions").select("id,calc")
    .lte("effective_month", month).order("effective_month", { ascending: false }).limit(1).maybeSingle()) as Policy | null;
  if (!policy?.calc.monthly) throw new InputError("この実績月に適用する人事制度がありません。");
  return policy;
}

function candidates(people: ImportedPerson[], calc: PolicyCalc, previous: SavedState[], baseline: SavedState[]) {
  const ids = new Set([...previous, ...baseline].map(row => row.employee_id));
  return people.filter((row): row is ImportedPerson & { employee_id: string } => {
    const aporan = aporanFor(row);
    return Boolean(row.employee_id && (!aporan || !skipAporan(aporan)) &&
      (ids.has(row.employee_id) || row.role || calc.ranks.some(rank => rank.label === aporan?.status)));
  });
}

function pendingPeople(people: ImportedPerson[], calc: PolicyCalc, previous: SavedState[], baseline: SavedState[]) {
  const prior = new Set(previous.map(row => row.employee_id));
  return candidates(people, calc, previous, baseline).filter(row => !prior.has(row.employee_id));
}

export async function GET(request: Request) {
  const denied = await budViewResponse(BUD_PAYROLL_ESTIMATE_SCOPE);
  if (denied) return denied;
  const { viewer } = await viewPermissionContext();
  const manager = isRoleAtLeast(viewer.role, "manager");
  const today = tokyoToday().slice(0, 7) + "-01";
  const defaultMonth = shiftMonth(today, -1);
  const params = new URL(request.url).searchParams;
  const selected = params.get("month");
  const history = params.get("history") === "1";
  const month = selected ?? defaultMonth;
  if (!validMonth(month)) return json({ error: "実績月を確認してください。" }, 400);
  try {
    const db = getSupabaseAdmin();
    const readResults = () => all((from, to) => db.from("bud_payroll_results")
        .select(manager ? "employee_id,values,segments,basis,differences,calculated_at" : "employee_id,values,calculated_at")
        .eq("month", month).order("employee_id").range(from, to));
    if (history) {
      const summary = await all<{ month: string; calculated_at: string }>((from, to) =>
        db.from("bud_payroll_history").select("month,headcount,points,wage,calculated_at")
          .order("month", { ascending: false }).range(from, to));
      const calculation = summary.find(row => row.month === selected);
      return json({ history: summary, month: calculation?.month ?? null, manager,
        calculated_at: calculation?.calculated_at, results: calculation ? await readResults() : [] });
    }
    const [results, months] = await Promise.all([
      readResults(),
      all<{ month: string; calculated_at: string | null }>((from, to) => {
        const query = db.from("bud_payroll_months").select("month,calculated_at");
        return (manager ? query : query.not("calculated_at", "is", null)).order("month").range(from, to);
      }),
    ]);
    const choices = [...new Set([month, defaultMonth, today, ...months.map(row => row.month)])].sort().reverse();
    if (!manager) return json({ month, months: choices, results, manager,
      calculated_at: months.find(row => row.month === month)?.calculated_at ?? null });
    const [current, latest, baseline, previous, policy] = await Promise.all([
      monthStatus(db, month), latestImport(db, month), readStates(db, month, "baseline"),
      readStates(db, shiftMonth(month, -1), "result"),
      policyFor(db, month).catch(error => { if (error instanceof InputError) return null; throw error; }),
    ]);
    const people = latest ? await readPeople(db, latest.id) : [];
    const needed = policy ? pendingPeople(people, policy.calc, previous, baseline) : [];
    const neededIds = new Set(needed.map(row => row.employee_id));
    const startingPointsReady = needed.every(person => baseline.some(row => row.employee_id === person.employee_id && row.confirmed_at));
    const baselines = baseline.filter(row => neededIds.has(row.employee_id))
      .map(row => ({ ...row, name: people.find(person => person.employee_id === row.employee_id)!.name }));
    return json({ month, months: choices, results, manager, current, latest, baselines,
      startingPointsReady, previousCount: previous.length,
      ranks: policy?.calc.ranks.map(({ id, label }) => ({ id, label })) ?? [] });
  } catch {
    return json({ error: "給与計算を読み込めませんでした。" }, 500);
  }
}

async function calculateMonth(db: Db, month: string, previous: SavedState[], wages: BaseWage[], meta: Month | null) {
  const [latest, policy, baseline, days] = await Promise.all([
    latestImport(db, month), policyFor(db, month), readStates(db, month, "baseline"),
    all<Day>((from, to) => db.from("bud_payroll_attendance_days").select("employee_id,work_date,work_minutes,rounded_minutes")
      .eq("month", month).order("work_date").order("employee_id").range(from, to)),
  ]);
  if (!latest || !meta?.attendance_at) throw new InputError(`${month.slice(0, 7)} の管理表と勤怠を取り込んでください。`);
  const people = candidates(await readPeople(db, latest.id), policy.calc, previous, baseline);
  if (!people.length) throw new InputError("計算対象の社員を確認できません。");
  const attendance = new Map<string, Day[]>();
  for (const day of days) {
    const list = attendance.get(day.employee_id) ?? [];
    list.push(day);
    attendance.set(day.employee_id, list);
  }
  const prior = new Map(previous.map(row => [row.employee_id, row.state]));
  const confirmed = new Map(baseline.filter(row => row.confirmed_at).map(row => [row.employee_id, row.state]));
  const results = [];
  const states: SavedState[] = [];
  for (const person of people) {
    const old = prior.get(person.employee_id) ?? confirmed.get(person.employee_id);
    if (!old) throw new InputError(`${month.slice(0, 7)} の出発点を確定してください：${person.name}`);
    const workings = attendance.get(person.employee_id);
    if (!workings) throw new InputError(`KING OF TIME の日別勤怠を確認してください：${person.name}`);
    const { state, result } = calculatePerson(person, old, workings, month, policy.calc, wages);
    states.push({ employee_id: person.employee_id, state, confirmed_at: null });
    results.push({ employee_id: person.employee_id, import_id: latest.id, policy_id: policy.id, ...result });
  }
  return { month, states, results };
}

function editState(input: Record<string, unknown>, existing: State, calc: PolicyCalc, month: string) {
  const { rank, wage, role, closerCount, closerSince, training, trainingHours } = input;
  if (!calc.ranks.some(row => row.id === rank) || !roles.some(item => item === role) ||
    typeof wage !== "number" || !Number.isSafeInteger(wage) || wage <= 0 ||
    (closerCount !== 1 && closerCount !== 2 && !(closerCount === 0 && role !== "クローザー")) ||
    (closerSince !== null && (!validMonth(closerSince) || closerSince > month)) ||
    (role === "クローザー" && !closerSince) ||
    typeof training !== "boolean" || typeof trainingHours !== "number" || !Number.isFinite(trainingHours) || trainingHours < 0) {
    throw new InputError("ランク・時給・役職・クローザーの開始月・研修時間を確認してください。");
  }
  return { ...existing, rank, wage, role, closerCount, closerSince, training, trainingHours, inferred: false };
}

export async function POST(request: Request) {
  const denied = await budViewResponse(BUD_PAYROLL_ESTIMATE_SCOPE);
  if (denied) return denied;
  const { viewer, userId, name } = await viewPermissionContext();
  if (!isRoleAtLeast(viewer.role, "manager")) return json({ error: "操作する権限がありません。" }, 403);

  try {
    const multipart = request.headers.get("content-type")?.startsWith("multipart/form-data");
    const form = multipart ? await request.formData() : null;
    const body = form ? { action: "import", month: form.get("month") } : await request.json().catch(() => null);
    const month: unknown = body?.month;
    if (!validMonth(month)) throw new InputError("実績月を確認してください。");
    const db = getSupabaseAdmin();
    const uploadFolder = `${month.slice(0, 7)}/${userId}`;
    if (body.action === "prepare-import") {
      const extension = workbookExtension(body.file_name);
      if (!extension || !Number.isSafeInteger(body.size) || body.size < 1 || body.size > payrollWorkbookLimit) {
        throw new InputError("20 MB 以下の管理表（.xlsm・.xlsx）を選んでください。");
      }
      const id = crypto.randomUUID();
      const path = `${uploadFolder}/${id}.${extension}`;
      const signed = checked(await db.storage.from("bud-payroll-closing").createSignedUploadUrl(path));
      return json({ id, url: signed!.signedUrl, contentType: workbookType(extension) });
    }
    const { revision } = checked(await db.from("bud_payroll_revision").select("revision").single())!;
    const write = async (action: string, data: unknown) => {
      checked(await db.rpc("bud_payroll_write", { p_action: action, p_month: month, p_actor: userId, p_revision: revision, p_data: data }));
    };
    const roster = () => all<RosterRow>((from, to) => db.from("root_employees").select("employee_id,name,kot_employee_id,is_active,termination_date,employment_type")
      .is("deleted_at", null).order("employee_id").range(from, to));

    if (body.action === "import") {
      const file = form?.get("file");
      const fileName = file instanceof File ? file.name : body.file_name;
      const extension = workbookExtension(fileName);
      const staged = !form;
      const id = staged ? body.id : crypto.randomUUID();
      if (!extension || (staged ? typeof id !== "string" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)
        : !(file instanceof File) || !file.size || file.size > payrollMultipartLimit)) {
        throw new InputError("管理表（.xlsm・.xlsx）のファイルを確認してください。");
      }
      const path = staged ? `${uploadFolder}/${id}.${extension}` : `${month.slice(0, 7)}/${id}.${extension}`;
      const bucket = db.storage.from("bud-payroll-closing");
      if (staged) {
        const saved = checked(await db.from("bud_payroll_imports").select("id").eq("storage_path", path).maybeSingle());
        if (saved) return json({ ok: true });
      }
      const blob = file instanceof File ? file : checked(await bucket.download(path));
      if (!blob?.size || blob.size > payrollWorkbookLimit) throw new InputError("20 MB 以下の管理表を選んでください。");
      const [employees, master] = await Promise.all([roster(), loadKanriPoints(month.slice(0, 7))]);
      if (master.error) throw master.error;
      const points = master.data;
      if (!points?.length) throw new InputError("管理表のポイント設定を確認できません。");
      const bytes = Buffer.from(await blob.arrayBuffer());
      const parsed = await readClosingWorkbook(bytes, month, employees, points).catch(async error => {
        if (staged) await bucket.remove([path]);
        throw new InputError(error instanceof Error ? error.message : "管理表を読み込めませんでした。");
      });
      if (!staged) checked(await bucket.upload(path, bytes, { contentType: workbookType(extension) }));
      try {
        await write("import", { id, file_name: fileName, storage_path: path, importer_name: name,
          ...parsed, people: parsed.people.map(row => ({ ...row, name_key: normalizeName(row.name) })) });
      } catch (error) {
        // タイムアウト時は、保存の成否を確認できた場合だけ元ファイルを消す。
        const saved = await db.from("bud_payroll_imports").select("id").eq("id", id).maybeSingle();
        if (!saved.error && !saved.data && (error as { code?: string })?.code === "40001") await bucket.remove([path]);
        throw error;
      }
    } else if (body.action === "attendance") {
      const [employees, policy, latest] = await Promise.all([roster(), policyFor(db, month), latestImport(db, month)]);
      if (!latest) throw new InputError("先に①の管理表を取り込んでください。");
      // 照らし合わせは、管理表に載っているアルバイトのクルーだけを対象にする
      // （役員・正社員・業務委託や管理表にない社員は出さない。総務のアルバイト給与チェックと同じ範囲）。
      const listed = new Set((await readPeople(db, latest.id)).map(person => person.employee_id).filter(Boolean));
      const crew = new Set(employees.filter(row => listed.has(row.employee_id) && row.employment_type === "アルバイト")
        .map(row => row.employee_id));
      const data = await readMonthlyAttendance(month, employees, policy.calc.attendanceMinutes,
        (path, timeout) => punchRelay({ method: "GET", path }, viewer.employeeId, false, timeout))
        .catch(error => { throw new InputError(error instanceof Error ? error.message : "勤怠を取り込めませんでした。"); });
      await write("attendance", { ...data,
        // 勤務時間は管理表に載っている人すべて（業務委託のクルーも給与計算に使う）。照らし合わせだけアルバイトに絞る。
        days: data.days.filter(day => listed.has(day.employee_id)),
        issues: data.issues.filter(issue => crew.has(issue.employee_id)),
        notices: data.notices.filter(notice => crew.has(notice.employee_id)) });
    } else if (body.action === "calculate") {
      const meta = await checkedAttendance(db, month);
      const [wages, later, prior] = await Promise.all([
        all<BaseWage>((from, to) => db.from("bud_crew_base_wages").select("effective_from,amount").order("effective_from").range(from, to)),
        all<{ month: string }>((from, to) => db.from("bud_payroll_months").select("month").not("calculated_at", "is", null)
          .gt("month", month).order("month").range(from, to)),
        readStates(db, shiftMonth(month, -1), "result"),
      ]);
      const previousMonth = await monthStatus(db, shiftMonth(month, -1));
      if (previousMonth?.needs_calculation && previousMonth.calculated_at) {
        throw new InputError("前の実績月で入力が更新されています。先に前の実績月を計算してください。");
      }
      const batches = [await calculateMonth(db, month, prior, wages, meta)];
      for (const next of later) {
        const last = batches.at(-1)!;
        if (next.month !== shiftMonth(last.month, 1)) break;
        batches.push(await calculateMonth(db, next.month, last.states, wages, await checkedAttendance(db, next.month)));
      }
      await write("calculate", batches);
    } else if (["draft", "edit", "confirm"].includes(body.action)) {
      if (body.action !== "edit") await checkedAttendance(db, month);
      const [latest, policy, previous, baseline] = await Promise.all([
        latestImport(db, month), policyFor(db, month), readStates(db, shiftMonth(month, -1), "result"), readStates(db, month, "baseline"),
      ]);
      if (!latest) throw new InputError("先に管理表を取り込んでください。");
      const needed = pendingPeople(await readPeople(db, latest.id), policy.calc, previous, baseline);
      if (body.action === "draft") {
        const existing = new Set(baseline.map(row => row.employee_id));
        const drafts = needed.filter(person => !existing.has(person.employee_id)).flatMap(person => {
          const state = makeDraft(person, policy.calc, month);
          return state ? [{ employee_id: person.employee_id, state }] : [];
        });
        if (!drafts.length) throw new InputError(needed.length ? "アポランにランクと時給のある新しい出発点がありません。" : "新しく出発点が必要な人はいません。");
        await write("draft", drafts);
      } else if (body.action === "edit") {
        const row = baseline.find(item => item.employee_id === body.employee_id);
        if (!row || !needed.some(person => person.employee_id === row.employee_id) || !body.state) {
          throw new InputError("変更する出発点を確認してください。");
        }
        await write("edit", { employee_id: row.employee_id, state: editState(body.state, row.state, policy.calc, month) });
      } else {
        const ids = needed.map(person => person.employee_id);
        const missing = needed.filter(person => !baseline.some(row => row.employee_id === person.employee_id));
        if (missing.length) throw new InputError("出発点の下書きがありません：" + missing.map(row => row.name).join("、"));
        if (!ids.length) throw new InputError("確定する出発点がありません。");
        await write("confirm", ids);
      }
    } else {
      throw new InputError("操作を確認してください。");
    }
    return json({ ok: true });
  } catch (error) {
    if (error instanceof InputError) return json({ error: error.message }, 400);
    if ((error as { code?: string })?.code === "40001") return json({ error: "他の操作が先に保存されました。読み直してやり直してください。" }, 409);
    return json({ error: "給与計算の操作を完了できませんでした。" }, 500);
  }
}
