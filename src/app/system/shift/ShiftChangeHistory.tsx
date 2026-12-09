"use client";
import DataTable, { type DataColumn } from "@/app/system/_components/DataTable/DataTable";
import { changeResult, shiftChangeDate, shiftChangeTime, type NamedShiftChange } from "@/lib/shift/change";
import { stamp } from "@/lib/shift/rules";

const columns: DataColumn<NamedShiftChange>[] = [
  { id: "name", label: "氏名", value: row => row.name, type: "text" },
  { id: "date", label: "日付", value: row => row.work_date, render: row => shiftChangeDate(row.work_date), type: "date" },
  { id: "change", label: "変更前 → 変更後", type: "text", value: row =>
    shiftChangeTime(row.before_kind, row.before_start, row.before_end) + " → " +
    shiftChangeTime(row.after_kind, row.after_start, row.after_end) },
  { id: "reason", label: "理由", value: row => row.reason, type: "text", wrap: true },
  { id: "status", label: "状態", value: row => changeResult(row.status, row.kot_error), type: "text", wrap: true },
  { id: "created", label: "変更日時", value: row => row.created_at, render: row => stamp(row.created_at), type: "date" },
];

// 同じ人・同じ日の最後の変更が休みのときだけ、欠勤の入力が要る（あとで出勤に戻した日は出さない）
export function absenceRows(rows: NamedShiftChange[]) {
  const latest = new Map<string, NamedShiftChange>();
  for (const row of rows) {
    const key = row.employee_id + "|" + row.work_date;
    const seen = latest.get(key);
    if (!seen || row.created_at > seen.created_at) latest.set(key, row);
  }
  return [...latest.values()].filter(row => row.needs_absence)
    .sort((x, y) => x.work_date.localeCompare(y.work_date) || x.name.localeCompare(y.name, "ja"));
}

export default function ShiftChangeHistory({ rows }: { rows: NamedShiftChange[] }) {
  const absences = absenceRows(rows);
  return <>
    <section>
      <h3>KING OF TIME で欠勤の入力が必要な日</h3>
      {absences.length ? <ul>
        {absences.map(row => <li key={row.id}>
          {row.name}　{shiftChangeDate(row.work_date)}　{row.reason}　{stamp(row.created_at)}
        </li>)}
      </ul> : <p>欠勤の入力が必要な日はありません。</p>}
    </section>
    <section>
      <h3>変更の記録</h3>
      <DataTable rows={rows} columns={columns} rowKey={row => row.id}
        defaultSort={{ id: "created", direction: "desc" }} searchable={false}
        emptyText="変更の記録はありません。" />
    </section>
  </>;
}
