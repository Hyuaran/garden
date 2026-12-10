"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import DataTable from "@/app/system/_components/DataTable/DataTable";
import HelpButton from "@/app/system/_components/HelpButton/HelpButton";
import Modal from "@/app/system/_components/Modal/Modal";
import SystemBreadcrumb from "@/app/system/_components/SystemBreadcrumb/SystemBreadcrumb";
import SystemTabs from "@/app/system/_components/SystemTabs/SystemTabs";
import UpdatedStamp from "@/app/system/_components/UpdatedStamp/UpdatedStamp";
import { SystemViewButton } from "@/app/system/_components/ViewPermissionButton/SystemViewContext";
import { monthRange, normalizeName } from "@/app/system/kanri/_lib/kanri-core";
import { DEFAULT_PAYROLL_BASE_WAGE, DEFAULT_PAYROLL_TRAINING_WAGE } from "@/app/system/kanri/_lib/calc/payroll-sheet";
import { payrollColumns } from "./payroll-columns";
import { personFields, wageFields, type PayrollEstimateData } from "./payroll-fields";
import styles from "./payroll-estimate.module.css";

const endpoint = "/api/system/kanri/payroll-estimate";
const monthLabel = (month: string) => month.slice(0, 4) + "年" + Number(month.slice(5)) + "月";
const shortDate = (date: string) => date.slice(5).split("-").map(Number).join("/");
const yen = (amount: string | number) => Number(String(amount).replaceAll(",", "")).toLocaleString("ja-JP") + "円";
const errorMessage = (error: unknown) => error instanceof Error ? error.message : "処理を完了できませんでした。";

async function requestJson<T>(url: string, message: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, options).catch(() => { throw new Error(message); });
  const body = await response.json().catch(() => null);
  if (!response.ok || !body) throw new Error(body?.error ?? message);
  return body as T;
}

function readEstimate(month?: string, signal?: AbortSignal) {
  return requestJson<PayrollEstimateData>(endpoint + (month ? "?month=" + encodeURIComponent(month) : ""),
    "給与試算を読み込めませんでした。", { signal, cache: "no-store" });
}

type Editor = { person?: string; original: Record<string, string> };

export default function PayrollEstimate() {
  const [data, setData] = useState<PayrollEstimateData | null>(null);
  const [pending, setPending] = useState<"read" | "save" | "calculate" | null>("read");
  const [error, setError] = useState("");
  const [editor, setEditor] = useState<Editor | null>(null);
  const operation = useRef(false);

  useEffect(() => {
    const abort = new AbortController();
    void readEstimate(undefined, abort.signal).then(result => {
      if (!abort.signal.aborted) setData(result);
    }).catch(reason => {
      if (!abort.signal.aborted) setError(errorMessage(reason));
    }).finally(() => {
      if (!abort.signal.aborted) setPending(null);
    });
    return () => abort.abort();
  }, []);

  async function perform(kind: NonNullable<typeof pending>, task: () => Promise<void>) {
    if (operation.current || pending) return;
    operation.current = true;
    setPending(kind);
    setError("");
    try {
      await task();
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      operation.current = false;
      setPending(null);
    }
  }

  const reload = (month?: string) => perform("read", async () => setData(await readEstimate(month)));
  const wages = {
    baseWage: data?.wages.baseWage ?? data?.grid?.settings.baseWage ?? DEFAULT_PAYROLL_BASE_WAGE,
    trainingWage: data?.wages.trainingWage ?? data?.grid?.settings.trainingWage ?? DEFAULT_PAYROLL_TRAINING_WAGE,
  };

  function openEditor(person?: string) {
    if (!data?.canEdit || pending) return;
    setError("");
    const values: Record<string, string | number | null | undefined> | undefined = person === undefined ? wages
      : Object.entries(data.people).find(([name]) => name === person)?.[1]
        ?? Object.entries(data.people).find(([name]) => normalizeName(name) === normalizeName(person))?.[1];
    setEditor({
      person,
      original: Object.fromEntries((person === undefined ? wageFields : personFields).map(({ key }) =>
        [key, key === "nextStatus" ? String(values?.[key] ?? "") : String(values?.[key] ?? "").replaceAll(",", "")])),
    });
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor || !data) return;
    const form = new FormData(event.currentTarget);
    const values = Object.fromEntries(Object.entries(editor.original).flatMap(([key, original]) => {
      const value = String(form.get(key) ?? "");
      if (value === original) return [];
      const parsed = key === "nextStatus" ? value
        : value === "" && editor.person === undefined ? null : Number(value);
      return [[key, parsed]];
    }));
    if (!Object.keys(values).length) {
      setEditor(null);
      return;
    }
    void perform("save", async () => {
      await requestJson(endpoint, "入力値を保存できませんでした。", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ month: data.month, runId: data.runId, person: editor.person, values }),
      });
      setEditor(null);
      setData(await readEstimate(data.month));
    });
  }

  function calculate() {
    const runId = data?.runId;
    if (!data || !runId) return;
    void perform("calculate", async () => {
      await requestJson("/api/system/kanri/runs/" + encodeURIComponent(runId) + "/calculate?view=payroll-estimate",
        "計算できませんでした。", { method: "POST" });
      setData(await readEstimate(data.month));
    });
  }

  const range = data ? monthRange(data.month + "-01") : null;
  const period = data?.grid?.period ?? range;
  const months = data ? [...new Set([...data.months, data.month])].sort().reverse() : [];

  return <section className={styles.page}>
    <header>
      <div className={styles.line}>
        <SystemBreadcrumb root={{ label: "Bud", href: "/bud/dashboard" }} items={[{ label: "給与試算" }]} />
        <UpdatedStamp label="" date={data?.calculatedAt} showSeconds refreshLabel="給与試算を読み直す"
          onRefresh={() => void reload(data?.month)} busy={pending === "read"} disabled={Boolean(pending || editor)} />
      </div>
      <div className="garden-help-heading"><h1>給与試算</h1><HelpButton /></div>
    </header>
    <SystemTabs actions={<SystemViewButton />} />
    {error && <p className={styles.error} role="alert">{error}</p>}
    {!data && pending === "read" && <p role="status">読み込んでいます。</p>}
    {data && <>
      <div className={styles.line}>
        <select aria-label="対象月" value={data.month} disabled={Boolean(pending || editor)}
          onChange={event => void reload(event.target.value)}>
          {months.map(month => <option key={month} value={month}>{monthLabel(month)}</option>)}
        </select>
        <span>今月の設定　基準時給 {yen(wages.baseWage)}・研修時給 {yen(wages.trainingWage)}</span>
        {data.canEdit && <button type="button" disabled={Boolean(pending) || !data.runId} onClick={() => openEditor()}>変更する</button>}
      </div>
      <div className={styles.line}>
        {period && <span>期間 {shortDate(period.start)}〜{shortDate(period.end)}</span>}
        <span>支給予定日 {data.grid ? shortDate(data.grid.period.scheduledPayDate) : "—"}</span>
        {data.canCalculate && <button type="button" disabled={Boolean(pending) || !data.runId} onClick={calculate}>
          {pending === "calculate" ? "計算しています" : "計算する"}
        </button>}
      </div>
      {data.grid ? <div className={styles.table}>
        <DataTable key={data.month} rows={data.grid.rows} columns={payrollColumns}
          rowKey={row => row.rank + "-" + row.personName} defaultSort={{ id: "rank", direction: "asc" }}
          searchable={false} rowClickable={row => data.canEdit && !pending && Boolean(row.personName.trim())}
          onRowClick={row => openEditor(row.personName)} />
      </div> : <p>まだ計算結果がありません。</p>}
    </>}
    {editor && data && <Modal className={styles.modal} title={(editor.person ?? "今月の設定") + "（" + monthLabel(data.month) + "）"}
      onClose={() => setEditor(null)} dismissible={!pending} actions={<>
        <button type="button" disabled={Boolean(pending)} onClick={() => setEditor(null)}>キャンセル</button>
        <button form="payroll-estimate-inputs" className={styles.primary} disabled={Boolean(pending)} type="submit">
          {pending === "save" ? "保存しています" : "保存する"}
        </button>
      </>}>
      {error && <p className={styles.error} role="alert">{error}</p>}
      <form id="payroll-estimate-inputs" className={styles.fields} onSubmit={save}>
        {(editor.person === undefined ? wageFields : personFields).map(({ key, label, step }) =>
          <label key={key}>{label}<input name={key} type={step === undefined ? "text" : "number"}
            step={step} defaultValue={editor.original[key]} readOnly={Boolean(pending)} /></label>)}
      </form>
    </Modal>}
  </section>;
}
