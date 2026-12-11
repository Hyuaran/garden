"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import DataTable, { type DataColumn } from "@/app/system/_components/DataTable/DataTable";
import Modal from "@/app/system/_components/Modal/Modal";
import UploadDropZone from "@/app/system/_components/UploadDropZone/UploadDropZone";
import { yen } from "@/lib/bud/crew-policy";
import { roles, type State, type Result } from "@/lib/bud/payroll-monthly";
import { attendanceIssueMessage, type AttendanceIssue, type AttendanceNotice } from "@/lib/bud/payroll-monthly/attendance-check";
import { payrollMultipartLimit, payrollWorkbookAccept, payrollWorkbookLimit } from "@/lib/bud/payroll-monthly/upload";
import PayrollChrome, { type TabProps } from "./PayrollChrome";
import styles from "./payroll-estimate.module.css";

type Row = { employee_id: string; values: Result["values"] } & Partial<Omit<Result, "values">>;
type Baseline = { employee_id: string; name: string; state: State; confirmed_at: string | null };
type HistoryRow = { month: string; headcount: number; points: number; wage: number | null; calculated_at: string };
type Data = {
  month: string | null; months?: string[]; manager: boolean; results: Row[];
  history?: HistoryRow[];
  calculated_at?: string | null;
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
  attendance: "勤怠を取り込む", draft: "出発点の下書きを作る",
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

function post(body: Record<string, unknown> | FormData) {
  return request(endpoint, body instanceof FormData ? { method: "POST", body } : {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
}

async function importWorkbook(file: File, month: string) {
  if (file.size <= payrollMultipartLimit) {
    const form = new FormData();
    form.append("file", file);
    form.append("month", month);
    await post(form);
    return;
  }
  const { id, url, contentType } = await post({ action: "prepare-import", month, file_name: file.name, size: file.size });
  const uploaded = await fetch(url, { method: "PUT", headers: { "Content-Type": contentType, "x-upsert": "false" }, body: file });
  if (!uploaded.ok) throw new Error("管理表をアップロードできませんでした。");
  await post({ action: "import", month, file_name: file.name, id });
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
const historyColumns: DataColumn<HistoryRow>[] = [
  { id: "month", label: "年月", type: "date", value: row => row.month, render: row => monthLabel(row.month) },
  { id: "headcount", label: "人数", type: "number", align: "number", value: row => row.headcount },
  { id: "points", label: "付与Pの合計", type: "number", align: "number", value: row => row.points,
    render: row => row.points.toLocaleString("ja-JP", { maximumFractionDigits: 2 }) },
  { id: "wage", label: "時給の平均", type: "number", align: "number", value: row => row.wage ?? "",
    render: row => row.wage === null ? "—" : yen(Math.round(row.wage)) },
  { id: "calculated", label: "計算日時", type: "date", value: row => row.calculated_at, render: row => timestamp(row.calculated_at) },
];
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

export default function MonthlyPayroll({ select, history = false }: TabProps & { history?: boolean }) {
  const [data, setData] = useState<Data | null>(null);
  const [busy, setBusy] = useState<string | null>("read");
  const [showBaselines, setShowBaselines] = useState(false);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [error, setError] = useState("");
  const [chosen, setChosen] = useState<File | null>(null);
  const [openCalculation, setOpenCalculation] = useState<string | null>(null);
  const inProgress = useRef(false);
  const readEndpoint = history ? endpoint + "?history=1" : endpoint;
  const selectedMonth = data?.month ?? undefined;
  const baselines = data?.baselines ?? [];
  const ranks = data?.ranks ?? [];

  useEffect(() => {
    const abort = new AbortController();
    void request(readEndpoint, { signal: abort.signal }).then(value => {
      if (!abort.signal.aborted) setData(value);
    }).catch(reason => {
      if (!abort.signal.aborted) setError(errorText(reason));
    }).finally(() => {
      if (!abort.signal.aborted) setBusy(null);
    });
    return () => abort.abort();
  }, [readEndpoint]);

  async function run(action: string, month = selectedMonth, input?: File | Record<string, unknown>) {
    if (busy || inProgress.current) return;
    inProgress.current = true;
    setBusy(action);
    setError("");
    try {
      if (action !== "read") {
        if (input instanceof File && month) await importWorkbook(input, month);
        else await post({ action, month, ...input });
        if (action === "edit") setEditor(null);
        if (action === "draft") setShowBaselines(true);
      }
      const next: Data = await request(readEndpoint + (month ? (history ? "&" : "?") + "month=" + encodeURIComponent(month) : ""));
      if (data?.month !== next.month) {
        setShowBaselines(false);
        setOpenCalculation(null);
      }
      if (action === "import" || data?.month !== next.month) {
        setChosen(null);
      }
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
    void run("edit", selectedMonth, { employee_id: baseline.employee_id, state: {
      rank: form.get("rank"), wage: Number(form.get("wage")), role: form.get("role"),
      closerCount: Number(form.get("closerCount")), closerSince: since ? since + "-01" : null,
      training: form.has("training"), trainingHours: Number(form.get("trainingHours")),
    } });
  }

  const calculatedAt = data?.current?.calculated_at ?? data?.calculated_at;
  const calculationKey = calculatedAt ? `${data?.month}:${calculatedAt}` : null;
  const collapsible = Boolean(calculationKey && !data?.current?.needs_calculation);
  const stepsOpen = !collapsible || openCalculation === calculationKey;
  const changed = !history && calculatedAt && data?.manager ? data.results.filter(row => row.differences?.length) : [];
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
  return <PayrollChrome active={history ? "history" : "monthly"} select={select} date={calculatedAt ?? data?.history?.[0]?.calculated_at}
    refresh={() => void run("read")} busy={Boolean(busy)} disabled={Boolean(editor)} status={busy ? progress[busy] + "…" : undefined}>
    {error && <p role="alert" className={styles.error}>{error}</p>}
    {warning.length > 0 && <ul role="alert" className={styles.error}>{[...new Set(warning)].map(message => <li key={message}>{message}</li>)}</ul>}
    {changed.length > 0 && <details open className={styles.error}>
      <summary>アポランと違う人が {changed.length} 人います</summary>
      <ul>{changed.map(row => <li key={row.employee_id}>{row.values.name}　{row.differences!.map(diffLabel).join("、")}</li>)}</ul>
    </details>}
    {data && history && <div className={`${styles.table} ${styles.monthlyTable}`}>
      <DataTable rows={data.history ?? []} columns={historyColumns} rowKey={row => row.month} searchable={false}
        defaultSort={{ id: "month", direction: "desc" }} emptyText="計算済みの月はありません。"
        selectedKey={selectedMonth} rowClickable={() => !busy} onRowClick={row => void run("read", row.month)} />
    </div>}
    {data && selectedMonth && !history && <>
      <div className={styles.line}>
        <label>実績月 <select aria-label="実績月" disabled={Boolean(busy)} value={selectedMonth} onChange={event => void run("read", event.target.value)}>
          {data.months?.map(month => <option key={month} value={month}>{monthLabel(month)}</option>)}
        </select></label>
        {data.manager && <input aria-label="別の実績月" type="month" disabled={Boolean(busy)} value={selectedMonth.slice(0, 7)}
          onChange={event => { if (event.target.value) void run("read", event.target.value + "-01"); }} />}
      </div>
      {data.manager && collapsible && <div className={`${styles.line} ${styles.calculationSummary}`}>
        <strong>計算の手順（管理表・勤怠・出発点・計算）</strong>
        <span>{timestamp(calculatedAt)} 計算済み</span>
        <button type="button" aria-expanded={stepsOpen} aria-controls="payroll-calculation-steps"
          onClick={() => setOpenCalculation(stepsOpen ? null : calculationKey)}>{stepsOpen ? "たたむ" : "開く"}</button>
      </div>}
      {data.manager && <ol id="payroll-calculation-steps" className={styles.payrollSteps} hidden={!stepsOpen}>
        {stepsOpen && <><li className={data.latest ? styles.importedWorkbook : undefined}>
          <div className={`${styles.line} ${styles.uploadHeading}`}>
            <strong>管理表</strong>{data.latest && <span>
              {`${data.latest.file_name}（${data.latest.attempt}回目・${timestamp(data.latest.imported_at)}・${data.latest.importer_name}）`}
            </span>}
          </div>
          <UploadDropZone accept={payrollWorkbookAccept} notes={["Excel（.xlsm・.xlsx）", "20MBまで"]}
            label={data.latest ? "取り込み直す" : "管理表をアップロード"} compact={Boolean(data.latest)}
            maxBytes={payrollWorkbookLimit} disabled={Boolean(busy)} file={chosen} onFile={file => {
              setChosen(file);
              void run("import", selectedMonth, file);
            }} />
        </li>
        <li className={styles.line}>
          <strong>勤怠</strong><span>KING OF TIME　{monthLabel(selectedMonth)}（{timestamp(data.current?.attendance_at)}）</span>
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
            {data.current?.needs_calculation && "（計算し直してください）"}</span>
          <button type="button" disabled={Boolean(busy || blocked || !data.latest || !data.current?.attendance_at || !data.startingPointsReady)}
            onClick={() => void run("calculate")}>{controls.calculate}</button>
        </li></>}
      </ol>}
    </>}
    {data && selectedMonth && calculatedAt && <div className={`${styles.table} ${styles.monthlyTable}`}>
        {history && <h2 className={styles.historyHeading}>{monthLabel(selectedMonth)}の給与計算結果</h2>}
        <DataTable rows={data.results} columns={resultColumns} rowKey={row => row.employee_id} searchable={false}
          defaultSort={{ id: "name", direction: "asc" }}
          emptyText="給与計算の結果がありません。"
          rowClickable={() => !busy} onRowClick={data.manager ? result => setEditor({ result }) : undefined} />
      </div>}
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
        <label>今のクローザーの始まりの月<input type="month" name="closerSince" max={selectedMonth?.slice(0, 7)}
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
