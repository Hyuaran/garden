import "server-only";

import { queueRosterPush } from "@/app/root/_lib/roster-push.server";
import { TEAMS } from "@/app/root/_lib/team-history";
import { isEmployeeActive, isRetiredByDate, tokyoDateString } from "@/lib/auth/employee-access";
import { ChatworkClient } from "@/lib/chatwork";
import { personName } from "@/lib/line/person-name";
import { syncRichMenus } from "@/lib/line/richmenu.server";
import { enqueueRelayJob, waitRelayJob } from "@/lib/relay/queue.server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

type KotEmployee = { key?: string; code?: string; typeName?: string; resignationDate?: string | null };
type Team = Exclude<(typeof TEAMS)[number], "所属なし">;
type Change = { employeeId: string; name: string; from: string | null; to: Team };

function kotTeam(employee: KotEmployee, today: string) {
  if (isRetiredByDate(employee.resignationDate, today)) return;
  if (typeof employee.typeName !== "string") return;
  const separator = employee.typeName.indexOf("_");
  if (separator < 0) return;
  const suffix = employee.typeName.slice(separator + 1);
  return TEAMS.find((team): team is Team => team !== "所属なし" && team === suffix);
}

function notice(changed: Change[], warnings: string[]) {
  const lines = changed.map(({ name, from, to }) => `${name}さん：${from ?? "所属なし"}→${to}`);
  lines.push("Kintone の従業員名簿と公式 LINE のメニューも合わせて直しました。");
  if (warnings.length) lines.push(`警告：${warnings.join("／")}`);
  return `[info][title]KOT のチームを Garden に反映しました[/title]${lines.join("\n")}[/info]`;
}

export async function syncTeamsFromKot({ dryRun, today = tokyoDateString() }: { dryRun: boolean; today?: string }) {
  const job = await enqueueRelayJob("kot", { method: "GET", path: "/employees" }, "kot-team-sync");
  const result = await waitRelayJob(job.id, { timeoutMs: 60_000 });
  if (!Array.isArray(result) || result.some(row => !row || typeof row !== "object" || Array.isArray(row))) {
    throw new Error("KOT の従業員一覧の形式が不正です。");
  }

  const employees = result as KotEmployee[];
  const changed: Change[] = [];
  const warnings: string[] = [];
  const byKey = new Map<string, KotEmployee>();
  const byCode = new Map<string, KotEmployee>();
  for (const employee of employees) {
    if (employee.key) byKey.set(employee.key, employee);
    if (employee.code) byCode.set(employee.code, employee);
  }
  if (!employees.some(employee => kotTeam(employee, today))) {
    return { checked: employees.length, changed, warnings };
  }

  const db = getSupabaseAdmin();
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await db.from("root_employees")
      .select("employee_id,name,kot_employee_id,employee_number,termination_date")
      .eq("is_active", true).is("deleted_at", null)
      .order("employee_id").range(offset, offset + pageSize - 1);
    if (error) throw error;

    for (const employee of data ?? []) {
      if (!isEmployeeActive(employee, today)) continue;
      // Garden の kot_employee_id には KOT の従業員コード（社員番号）が入っている。key・コードのどちらでも引けるようにする。
      const kot = (employee.kot_employee_id && (byKey.get(employee.kot_employee_id) ?? byCode.get(employee.kot_employee_id)))
        || byCode.get(employee.employee_number);
      const to = kot && kotTeam(kot, today);
      if (!to) continue;

      const employeeId = employee.employee_id;
      const name = personName(employee.name);
      const current = await db.rpc("root_current_team", { p_employee_id: employeeId, on_date: today });
      if (current.error) {
        warnings.push(`${name}さんの現在のチームを確認できませんでした`);
        continue;
      }
      const from = current.data as string | null;
      if (from === to) continue;

      if (!dryRun) {
        const saved = await db.from("root_employee_team_history").insert({
          employee_id: employeeId,
          effective_date: today,
          team: to,
          memo: "KOT の雇用区分から自動反映",
          entered_by: "KOT自動反映",
          source: "garden",
        });
        if (saved.error) {
          warnings.push(`${name}さんの所属履歴を保存できませんでした`);
          continue;
        }
        try {
          const push = await queueRosterPush(employeeId, "team");
          if (push.warning) warnings.push(`${name}さん：${push.warning}`);
          if (push.status === "held") warnings.push(`${name}さんの Kintone 名簿への反映は保留中です`);
        } catch {
          warnings.push(`${name}さんの Kintone 名簿への反映に失敗しました`);
        }
        try {
          await syncRichMenus(employeeId);
        } catch {
          warnings.push(`${name}さんの LINE メニューへの反映に失敗しました`);
        }
      }
      changed.push({ employeeId, name, from, to });
    }

    if ((data?.length ?? 0) < pageSize) break;
  }

  if (!dryRun && changed.length) {
    try {
      const client = new ChatworkClient(process.env.CHATWORK_API_TOKEN ?? "", {
        fetchImpl: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(15_000) }),
      });
      await client.sendMessage(process.env.GARDEN_NOTICE_CHATWORK_ROOM_ID || "450125458", notice(changed, warnings));
    } catch {
      warnings.push("Garden通知への送信に失敗しました");
    }
  }
  return { checked: employees.length, changed, warnings };
}
