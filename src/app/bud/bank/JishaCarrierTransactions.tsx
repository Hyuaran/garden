"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import BoxSelect from "@/app/system/_components/BoxSelect/BoxSelect";
import DataTable, { type DataColumn } from "@/app/system/_components/DataTable/DataTable";
import type { JishaCarrierList } from "@/lib/bud/mf/jisha-carrier-accounts";
import PeriodSelect from "./PeriodSelect";
import styles from "./bank.module.css";

type Row = JishaCarrierList["rows"][number];
const emptyText = "この期間の自社キャリア事業の入出金はありません。";
const loadError = "入出金を読み込めませんでした。時間をおいてもう一度お試しください。";
const dateTime = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Tokyo", dateStyle: "short", timeStyle: "medium",
});
const amount = new Intl.NumberFormat("ja-JP");
const detailHref = (row: Row) => `/bud/bank/accounts/${encodeURIComponent(row.accountId)}`;
const columns: DataColumn<Row>[] = [
  { id: "date", label: "日付", type: "date", value: row => row.date, render: row =>
    <Link className={styles.detailLink} href={detailHref(row)} prefetch={false}>{row.date.replaceAll("-", "/")}</Link> },
  { id: "bank", label: "銀行", type: "text", align: "fixed", value: row => row.bank },
  { id: "direction", label: "入金／支払", type: "text", align: "fixed", value: row => row.direction },
  { id: "name", label: "取引名", type: "text", value: row => row.name },
  { id: "detail", label: "詳細", type: "text", value: row => row.detail },
  { id: "amount", label: "金額", type: "number", value: row => row.amount, render: row => amount.format(row.amount) },
  { id: "sentAt", label: "知らせた日時", type: "number", align: "fixed",
    value: row => row.sentAt ? Date.parse(row.sentAt) : 0,
    render: row => row.sentAt ? dateTime.format(new Date(row.sentAt)) : "─" },
];

export default function JishaCarrierTransactions({ revision, onLoaded }: {
  revision: number;
  onLoaded: (fetchedAt?: string) => void;
}) {
  const router = useRouter();
  const [period, setPeriod] = useState("current");
  const [account, setAccount] = useState("");
  const [result, setResult] = useState<{ key: string; data?: JishaCarrierList; error?: string }>();
  const query = new URLSearchParams({ period, account }).toString();
  const key = `${revision}:${query}`;

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(`/api/bud/mf-accounts/jisha?${query}`, { signal: controller.signal, cache: "no-store" });
        if (!response.ok) {
          if (!controller.signal.aborted) setResult({ key, error: response.status === 403 ? "この画面を見る権限がありません。" : loadError });
          return;
        }
        const data: JishaCarrierList = await response.json();
        if (controller.signal.aborted) return;
        setResult({ key, data });
        onLoaded(data.fetchedAt);
      } catch {
        if (!controller.signal.aborted) setResult({ key, error: loadError });
      }
    }
    void load();
    return () => controller.abort();
  }, [key, query, onLoaded]);

  // 期間・銀行を変えたときは、前の表を出したまま中身だけ差し替える（表を消して描き直さない）。
  const loading = result?.key !== key;
  if (!result) return <p role="status" className={styles.jishaLoading}>読み込んでいます</p>;
  if (!loading && !result.data) return <p role="alert" className={styles.error}>{result.error}</p>;
  const data: JishaCarrierList = result.data ?? ({ rows: [], accounts: [] } as unknown as JishaCarrierList);

  return <DataTable loading={loading} rows={data.rows} columns={columns} rowKey={row => row.id} searchable={false}
    defaultSort={{ id: "date", direction: "desc" }} emptyText={emptyText}
    onRowClick={row => router.push(detailHref(row))}
    toolbar={<div className={styles.jishaFilters}>
      <PeriodSelect variant="jisha" value={period} onChange={setPeriod} />
      <BoxSelect label="銀行" value={[account]} onChange={values => setAccount(values[0])} multiple={false}
        options={[{ value: "", label: "すべて" }, ...data.accounts.map(a => ({ value: a.id, label: a.name }))]} />
      <span>件数 {data.rows.length.toLocaleString("ja-JP")} 件</span>
    </div>} />;
}
