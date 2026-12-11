"use client";
import { useEffect, useState } from "react";
import DataTable, { type DataColumn } from "@/app/system/_components/DataTable/DataTable";
import UpdatedStamp from "@/app/system/_components/UpdatedStamp/UpdatedStamp";
import { ActionButton, RadioGroup, ResultMessage, formStyles } from "@/app/system/forms/_components/form-kit";
import {
  emptyReportText, moveReportDate, reportPeriod, shortReportDate, tokyoDate,
  type ChangeReport, type ReportKind, type ReportPerson,
} from "@/lib/shift/change-report";

const metrics = [
  ["changes", "変更"], ["absences", "欠勤"],
  ["additions", "出勤を追加"], ["timeChanges", "時間の変更"],
] as const;

const columns: DataColumn<ReportPerson>[] = [
  { id: "name", label: "氏名", value: row => row.name, type: "text" },
  { id: "team", label: "チーム", value: row => row.team, type: "text" },
  ...metrics.map(([id, label]): DataColumn<ReportPerson> => ({
    id, label, value: row => row[id], type: "number",
  })),
];

export default function ShiftChangeReport() {
  const [kind, setKind] = useState<ReportKind>("weekly");
  const [date, setDate] = useState(() => tokyoDate(new Date()));
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{
    request: string; report?: ChangeReport; loadedAt?: Date; error?: string;
  }>();
  const { start, last } = reportPeriod(date, kind);
  const query = new URLSearchParams({ kind, date: start }).toString();
  const request = query + "&revision=" + revision;
  const current = result?.request === request ? result : undefined;

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      const response = await fetch("/api/system/shift/change-report?" + query, {
        cache: "no-store", signal: controller.signal,
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "シフト変更の集計を読み込めませんでした。");
      if (!controller.signal.aborted) setResult({ request, report: body, loadedAt: new Date() });
    }
    void load().catch(() => {
      if (!controller.signal.aborted) setResult({ request, error: "シフト変更の集計を読み込めませんでした。" });
    });
    return () => controller.abort();
  }, [query, request]);

  const label = kind === "monthly"
    ? `${start.slice(0, 4)}年${Number(start.slice(5, 7))}月`
    : `${start.slice(0, 4)}/${shortReportDate(start)}〜${last.slice(0, 4) === start.slice(0, 4) ? "" : last.slice(0, 4) + "/"}${shortReportDate(last)}`;
  const report = current?.report;
  return (
    <section aria-label="シフト変更・欠勤の集計">
      <ResultMessage>{current?.error}</ResultMessage>
      <div className={formStyles.shiftTopRow}>
        <RadioGroup name="shift-change-report-period" label="集計の単位" options={["週", "月"]}
          value={kind === "weekly" ? "週" : "月"}
          onChange={value => setKind(value === "週" ? "weekly" : "monthly")} />
        <ActionButton onClick={() => setDate(moveReportDate(start, kind, -1))}
          aria-label="前の期間">◀</ActionButton>
        <span aria-live="polite">{label}</span>
        <ActionButton onClick={() => setDate(moveReportDate(start, kind, 1))}
          aria-label="次の期間">▶</ActionButton>
        <UpdatedStamp label="" date={current?.loadedAt} busy={!current}
          refreshLabel="変更の集計を更新する" onRefresh={() => setRevision(value => value + 1)} />
      </div>
      {!current?.error && <DataTable key={query} rows={report?.rows ?? []} columns={columns}
        rowKey={row => row.employeeId} searchable={false} defaultSort={{ id: "", direction: "asc" }}
        loading={!current} emptyText={emptyReportText}
        footer={report && <tr>
          <th scope="row" colSpan={2} className="garden-cell-text">合計</th>
          {metrics.map(([id]) => <td key={id} className="garden-cell-number">{report.total[id]}</td>)}
        </tr>} />}
    </section>
  );
}
