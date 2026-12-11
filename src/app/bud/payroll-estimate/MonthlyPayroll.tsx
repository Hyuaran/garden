"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import DataTable, { type DataColumn } from "@/app/system/_components/DataTable/DataTable";
import Modal from "@/app/system/_components/Modal/Modal";
import { yen } from "@/lib/bud/crew-policy";
import { roles, type State, type Result } from "@/lib/bud/payroll-monthly";
import { attendanceIssueMessage, type AttendanceIssue, type AttendanceNotice } from "@/lib/bud/payroll-monthly/attendance-check";
import PayrollChrome, { type TabProps } from "./PayrollChrome";
import styles from "./payroll-estimate.module.css";

type Row = { employee_id: string; values: Result["values"]; calculated_at?: string } & Partial<Omit<Result, "values">>;
type Baseline = { employee_id: string; name: string; state: State; confirmed_at: string | null };
type Data = {
  month: string; months: string[]; manager: boolean; results: Row[];
  latest?: { file_name: string; imported_at: string; importer_name: string; attempt: number; warnings: string[] };
  current?: { attendance_at: string | null; attendance_warnings: string[]; calculated_at: string | null; needs_calculation: boolean;
    attendance_issues: AttendanceIssue[] | null; attendance_notices: AttendanceNotice[] };
  baselines?: Baseline[];
  previousCount?: number;
  startingPointsReady?: boolean;
  ranks?: { id: State["rank"]; label: string }[];
};
type Editor = { baseline: Baseline } | { result: Row };
const endpoint = "/api/bud/payroll-monthly";
const timestamp = (value?: string | null) => value ? new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo", dateStyle: "short", timeStyle: "short",
}).format(new Date(value)) : "未実施";
const monthLabel = (value: string) => `${value.slice(0, 4)}年${Number(value.slice(5, 7))}月`;
const errorText = (error: unknown) => error instanceof Error ? error.message : "操作を完了できませんでした。";
const controls = {
  import: "管理表を取り込む", attendance: "勤怠を取り込む", draft: "出発点の下書きを作る",
  confirm: "出発点を確定する", calculate: "計算する",
};
const progress: Record<string, string> = {
  read: "読み込んでいます", import: "管理表を取り込んでいます", attendance: "勤怠を取り込んでいます",
  draft: "下書きを作っています", edit: "保存しています", confirm: "確定しています", calculate: "計算しています",
};

async function request(url: string, options?: RequestInit) {
  const response = await fetch(url, { cache: "no-store", ...options });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.error ?? "給与計算の操作を完了できませんでした。");
  return data;
}

function textColumn(id: keyof Result["values"], label: string, align?: DataColumn<Row>["align"]): DataColumn<Row> {
  return { id, label, align, type: "text", value: row => String(row.values[id] || "—") };
}
function numericColumn(id: keyof Result["values"], label: string, digits: number): DataColumn<Row> {
  return { id, label, type: "number", align: "number", value: row => Number(row.values[id] ?? 0),
    render: row => typeof row.values[id] === "number"
      ? Number(row.values[id]).toLocaleString("ja-JP", { minimumFractionDigits: digits, maximumFractionDigits: digits })
      : "—" };
}
const resultColumns = [
  textColumn("name", "氏名"), textColumn("department", "部署"), textColumn("role", "役職"), textColumn("rank", "ランク"),
  numericColumn("wage", "時給", 0), numericColumn("hours", "稼働", 1), numericColumn("points", "付与P", 2),
  numericColumn("timeEfficiency", "時間効率", 2), numericColumn("tossEfficiency", "トス効率", 2), numericColumn("sales", "成約", 1),
  { id: "marks", label: "印", type: "text", align: "mark", value: (row: Row) => row.values.marks.join("・") },
] satisfies DataColumn<Row>[];
const attendanceDate = (date: string) => date.slice(5).replace("-", "/");
const attendanceColumns: DataColumn<AttendanceIssue>[] = [
  { id: "name", label: "氏名", type: "text", value: row => row.name },
  { id: "date", label: "日付", type: "date", value: row => row.date, render: row => attendanceDate(row.date) },
  { id: "shift", label: "シフト", type: "text", align: "fixed", value: row => row.shift },
  { id: "clockIn", label: "出勤", type: "text", align: "fixed", value: row => row.clockIn },
  { id: "clockOut", label: "退勤", type: "text", align: "fixed", value: row => row.clockOut },
  { id: "reason", label: "内容", type: "text", value: row => row.reason },
];

function paidLeaveByPerson(notices: AttendanceNotice[]) {
  const people = new Map<string, { name: string; dates: string[] }>();
  for (const notice of [...notices].sort((a, b) => a.date.localeCompare(b.date))) {
    const person = people.get(notice.employee_id) ?? { name: notice.name, dates: [] };
    const hours = notice.hours === undefined ? "" : `（${notice.hours.toLocaleString("ja-JP")}時間）`;
    person.dates.push(attendanceDate(notice.date) + hours);
    people.set(notice.employee_id, person);
  }
  return people;
}
const diffLabel = ({ label, sheet, garden }: NonNullable<Row["differences"]>[number]) => {
  const format = (value: string | number | null) => label === "時給" && typeof value === "number" ? yen(value) : value ?? "—";
  return `${label} 管理表 ${format(sheet)}／Garden ${format(garden)}`;
};

export default function MonthlyPayroll({ select }: TabProps) {
  const [data, setData] = useState<Data | null>(null);
  const [busy, setBusy] = useState<string | null>("read");
  const [showBaselines, setShowBaselines] = useState(false);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [error, setError] = useState("");
  const inProgress = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const baselines = data?.baselines ?? [];
  const ranks = data?.ranks ?? [];

  useEffect(() => {
    const abort = new AbortController();
    void request(endpoint, { signal: abort.signal }).then(value => {
      if (!abort.signal.aborted) setData(value);
    }).catch(reason => {
      if (!abort.signal.aborted) setError(errorText(reason));
    }).finally(() => {
      if (!abort.signal.aborted) setBusy(null);
    });
    return () => abort.abort();
  }, []);

  async function run(action: string, month = data?.month, input?: FormData | Record<string, unknown>) {
    if (busy || inProgress.current) return;
    inProgress.current = true;
    setBusy(action);
    setError("");
    try {
      if (action !== "read") {
        await request(endpoint, input instanceof FormData ? { method: "POST", body: input } : {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action, month, ...input }),
        });
        if (action === "edit") setEditor(null);
        if (action === "draft") setShowBaselines(true);
      }
      const next: Data = await request(endpoint + (month ? "?month=" + encodeURIComponent(month) : ""));
      if (data?.month !== next.month) setShowBaselines(false);
      setData(next);
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      inProgress.current = false;
      setBusy(null);
    }
  }

  function saveBaseline(event: FormEvent<HTMLFormElement>, baseline: Baseline) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const since = String(form.get("closerSince") ?? "");
    void run("edit", data?.month, { employee_id: baseline.employee_id, state: {
      rank: form.get("rank"), wage: Number(form.get("wage")), role: form.get("role"),
      closerCount: Number(form.get("closerCount")), closerSince: since ? since + "-01" : null,
      training: form.has("training"), trainingHours: Number(form.get("trainingHours")),
    } });
  }

  const changed = data?.manager ? data.results.filter(row => row.differences?.length) : [];
  const attendanceIssues = data?.current?.attendance_issues ?? [];
  const blocked = attendanceIssues.length > 0;
  const paidLeave = paidLeaveByPerson(data?.current?.attendance_notices ?? []);
  const warning = [...(data?.latest?.warnings ?? []), ...(data?.current?.attendance_warnings ?? [])];
  if (blocked) warning.push(attendanceIssueMessage(attendanceIssues.length));
  const confirmed = baselines.length > 0 && baselines.every(row => row.confirmed_at)
    ? baselines.map(row => row.confirmed_at!).sort().at(-1) : null;
  const columns: DataColumn<Baseline>[] = [
    { id: "name", label: "氏名", type: "text", value: row => row.name },
    { id: "rank", label: "ランク", type: "text", value: row => ranks.find(rank => rank.id === row.state.rank)?.label ?? row.state.rank },
    { id: "role", label: "役職", type: "text", value: row => row.state.role },
    { id: "wage", label: "時給", type: "number", align: "number", value: row => row.state.wage },
    { id: "confirmed", label: "状態", type: "text", align: "mark",
      value: row => [row.confirmed_at ? "確定済み" : "未確定", row.state.inferred ? "役職は推定" : ""].filter(Boolean).join("・") },
  ];
  return <PayrollChrome active="monthly" select={select} date={data?.current?.calculated_at ?? data?.results[0]?.calculated_at}
    refresh={() => void run("read")} busy={Boolean(busy)} disabled={Boolean(editor)}>
    {error && <p role="alert" className={styles.error}>{error}</p>}
    {warning.length > 0 && <ul role="alert" className={styles.error}>{[...new Set(warning)].map(message => <li key={message}>{message}</li>)}</ul>}
    {changed.length > 0 && <details open className={styles.error}>
      <summary>アポランと違う人が {changed.length} 人います</summary>
      <ul>{changed.map(row => <li key={row.employee_id}>{row.values.name}　{row.differences!.map(diffLabel).join("、")}</li>)}</ul>
    </details>}
    {busy && <p role="status" className={styles.monthlyStatus}>{progress[busy]}…</p>}
    {data && <>
      <div className={styles.line}>
        <label>実績月 <select aria-label="実績月" disabled={Boolean(busy)} value={data.month} onChange={event => void run("read", event.target.value)}>
          {data.months.map(month => <option key={month} value={month}>{monthLabel(month)}</option>)}
        </select></label>
        {data.manager && <input aria-label="別の実績月" type="month" disabled={Boolean(busy)} value={data.month.slice(0, 7)}
          onChange={event => { if (event.target.value) void run("read", event.target.value + "-01"); }} />}
      </div>
      {data.manager && <ol className={styles.payrollSteps}>
        <li className={styles.line}>
          <strong>管理表</strong><span>{data.latest
            ? `${data.latest.file_name}（${data.latest.attempt}回目・${timestamp(data.latest.imported_at)} ${data.latest.importer_name}）` : "未取り込み"}</span>
          <input ref={fileInput} hidden type="file" accept=".xlsm" onChange={event => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (!file) return;
            const form = new FormData();
            form.append("file", file);
            form.append("month", data.month);
            void run("import", data.month, form);
          }} />
          <button type="button" disabled={Boolean(busy)} onClick={() => fileInput.current?.click()}>{controls.import}</button>
        </li>
        <li className={styles.line}>
          <strong>勤怠</strong><span>KING OF TIME　{monthLabel(data.month)}（{timestamp(data.current?.attendance_at)}）</span>
          <button type="button" disabled={Boolean(busy)} onClick={() => void run("attendance")}>{controls.attendance}</button>
        </li>
        {(data.current?.attendance_at || blocked || paidLeave.size > 0) && <li>
          {blocked ? <div className={`${styles.table} ${styles.monthlyTable}`}>
            <p>勤怠に確認が必要なところは {attendanceIssues.length} 件あります。修正するまで出発点・計算に進めません。</p>
            <DataTable rows={attendanceIssues} columns={attendanceColumns} searchable={false}
              rowKey={row => `${row.employee_id}:${row.date}:${row.reason}`} defaultSort={{ id: "date", direction: "asc" }} />
          </div> : data.current?.attendance_issues ? <p>勤怠の照らし合わせ：確認が必要なところはありません</p>
            : <p>スケジュールと打刻を照らし合わせるには、［勤怠を取り込む］を押してください。</p>}
          {paidLeave.size > 0 && <p>有休：{[...paidLeave.values()].map(person => `${person.name}　${person.dates.join("・")}`).join("、")}
            （有休手当は給与に手で足してください）</p>}
        </li>}
        <li className={styles.line}>
          <strong>出発点</strong><span>{confirmed ? `確定済み（${timestamp(confirmed)}）` :
            baselines.length ? "未確定" : data.previousCount ? "前月の状態あり" : "未作成"}</span>
          <button type="button" disabled={Boolean(busy || blocked)} onClick={() => setShowBaselines(!showBaselines)}>
            {showBaselines ? "出発点を閉じる" : "出発点を見る"}
          </button>
        </li>
        {showBaselines && !blocked && <li className={`${styles.table} ${styles.monthlyTable}`}>
          <div className={styles.line}>
            <button type="button" disabled={Boolean(busy || !data.latest)} onClick={() => void run("draft")}>{controls.draft}</button>
            <button type="button" disabled={Boolean(busy || !baselines.some(row => !row.confirmed_at))} onClick={() => void run("confirm")}>{controls.confirm}</button>
          </div>
          <DataTable rows={baselines} columns={columns} rowKey={row => row.employee_id} searchable={false}
            defaultSort={{ id: "name", direction: "asc" }}
            rowClickable={() => !busy} onRowClick={baseline => setEditor({ baseline })} />
        </li>}
        <li className={styles.line}>
          <strong>計算</strong><span>{timestamp(data.current?.calculated_at)}
            {data.current?.calculated_at && data.current.needs_calculation && "（入力更新あり・再計算待ち）"}</span>
          <button type="button" disabled={Boolean(busy || blocked || !data.latest || !data.current?.attendance_at || !data.startingPointsReady)}
            onClick={() => void run("calculate")}>{controls.calculate}</button>
        </li>
      </ol>}
      <div className={`${styles.table} ${styles.monthlyTable}`}>
        <DataTable rows={data.results} columns={resultColumns} rowKey={row => row.employee_id} searchable={false}
          defaultSort={{ id: "name", direction: "asc" }}
          emptyText="給与計算の結果がありません。"
          onRowClick={data.manager ? result => setEditor({ result }) : undefined} />
      </div>
    </>}
    {editor && "baseline" in editor && <Modal title={editor.baseline.name + "の出発点"} className={styles.modal}
      onClose={() => setEditor(null)} dismissible={!busy}
      actions={<button className={styles.primary} form="monthly-baseline" type="submit" disabled={Boolean(busy)}>保存</button>}>
      {error && <p role="alert" className={styles.error}>{error}</p>}
      <form id="monthly-baseline" className={styles.fields} onSubmit={event => saveBaseline(event, editor.baseline)}>
        <label>ランク<select name="rank" defaultValue={editor.baseline.state.rank}>
          {ranks.map(rank => <option key={rank.id} value={rank.id}>{rank.label}</option>)}
        </select></label>
        <label>時給<input required type="number" min="1" name="wage" defaultValue={editor.baseline.state.wage} /></label>
        <label>役職<select name="role" defaultValue={editor.baseline.state.role}>
          {roles.map(role => <option key={role}>{role}</option>)}
        </select></label>
        <label>クローザーの回数<select name="closerCount" defaultValue={editor.baseline.state.closerCount}>
          <option value="0">経験なし</option><option value="1">はじめて</option><option value="2">2回目以降</option>
        </select></label>
        <label>今のクローザーの始まりの月<input type="month" name="closerSince" max={data?.month.slice(0, 7)}
          defaultValue={editor.baseline.state.closerSince?.slice(0, 7)} /></label>
        <label>研修の累計時間<input required type="number" min="0" step="any" name="trainingHours" defaultValue={editor.baseline.state.trainingHours} /></label>
        <label><span><input type="checkbox" name="training" defaultChecked={editor.baseline.state.training} /> 研修中</span></label>
      </form>
    </Modal>}
    {editor && "result" in editor && <Modal title={editor.result.values.name + "の計算根拠"} className={styles.modal} onClose={() => setEditor(null)}>
      <p>{editor.result.values.rank}　{yen(editor.result.values.wage)}</p>
      <ul>{editor.result.basis?.map((line, index) => <li key={index}>{line}</li>)}</ul>
      {editor.result.segments && editor.result.segments.length > 0 && <details>
        <summary>日別の時給内訳</summary>
        <ul>{editor.result.segments.map(segment => <li key={segment.date + segment.kind}>
          {segment.date}　{segment.kind} {segment.hours}時間　{yen(segment.wage)}{segment.incentive ? ` ＋ 差額 ${yen(segment.incentive)}` : ""}
        </li>)}</ul>
      </details>}
      {editor.result.differences && editor.result.differences.length > 0 && <>
        <h3>アポランとの違い</h3><ul>{editor.result.differences.map(item => <li key={item.label}>{diffLabel(item)}</li>)}</ul>
      </>}
    </Modal>}
  </PayrollChrome>;
}
