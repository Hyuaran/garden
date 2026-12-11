import { useEffect, useRef, useState, type FormEvent } from "react";
import DataTable, { type DataColumn } from "@/app/system/_components/DataTable/DataTable";
import Modal from "@/app/system/_components/Modal/Modal";
import { baseWageOn, policyVersionOn, yen, type BaseWageRecord, type PolicyData } from "@/lib/bud/crew-policy";
import PayrollChrome, { type TabProps } from "./PayrollChrome";
import PolicyPoster from "./PolicyPoster";
import PolicyTables from "./PolicyTables";
import styles from "./payroll-estimate.module.css";
import policyStyles from "./crew-policy.module.css";

const endpoint = "/api/bud/crew-policy";
const wageColumns: DataColumn<BaseWageRecord>[] = [
  { id: "date", label: "いつから", type: "date", value: row => row.effective_from },
  { id: "wage", label: "基本時給", type: "number", value: row => row.amount, render: row => yen(row.amount) },
  { id: "note", label: "メモ", type: "text", value: row => row.note, wrap: true },
];

async function request<T>(options: RequestInit, message: string): Promise<T> {
  const response = await fetch(endpoint, { cache: "no-store", ...options }).catch(() => { throw new Error(message); });
  const body = await response.json().catch(() => null);
  if (!response.ok || !body) throw new Error(body?.error ?? message);
  return body;
}

export default function CrewPolicy({ select }: TabProps) {
  const [data, setData] = useState<PolicyData | null>(null);
  const [selected, setSelected] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState<"read" | "save" | null>("read");
  const [editor, setEditor] = useState(false);
  const [draft, setDraft] = useState({ effective_from: "", amount: "", note: "" });
  const operation = useRef(false);

  useEffect(() => {
    const abort = new AbortController();
    void request<PolicyData>({ signal: abort.signal }, "人事制度を読み込めませんでした。").then(result => {
      if (!abort.signal.aborted) setData(result);
    }).catch((reason: Error) => {
      if (!abort.signal.aborted) setError(reason.message);
    }).finally(() => {
      if (!abort.signal.aborted) setPending(null);
    });
    return () => abort.abort();
  }, []);

  async function perform(kind: "read" | "save", run: () => Promise<void>) {
    if (operation.current || pending) return;
    operation.current = true;
    setPending(kind);
    setError("");
    try {
      await run();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "処理を完了できませんでした。");
    } finally {
      operation.current = false;
      setPending(null);
    }
  }

  const refresh = () => void perform("read", async () =>
    setData(await request<PolicyData>({}, "人事制度を読み込めませんでした。")));

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!data?.canAdd) return;
    void perform("save", async () => {
      const row = await request<BaseWageRecord>({
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...draft, amount: Number(draft.amount) }),
      }, "基本時給を保存できませんでした。").catch(reason => {
        setEditor(false);
        throw reason;
      });
      setData({ ...data, wages: [row, ...data.wages] });
      setDraft({ effective_from: "", amount: "", note: "" });
      setEditor(false);
    });
  }

  const version = data ? data.versions.find(item => item.id === selected) ?? policyVersionOn(data.versions, data.today) : null;
  const lastUpdate = data ? [...data.versions, ...data.wages].map(row => row.created_at).sort().at(-1) : null;
  return <PayrollChrome active="policy" select={select} date={lastUpdate} refresh={refresh}
    busy={pending === "read"} disabled={Boolean(pending || editor)}>
    <div className={policyStyles.panel}>
      {error && <p className={styles.error} role="alert">{error}</p>}
      {!data && pending === "read" && <p role="status">読み込んでいます。</p>}
      {data && <>
        <label className={`${styles.line} ${policyStyles.version}`}>版
          <select value={version?.id ?? ""} onChange={event => setSelected(event.target.value)}>
            {!version && <option value="" disabled>適用中の版がありません</option>}
            {data.versions.map(item => <option key={item.id} value={item.id}>
              {item.label}（{item.effective_month} の実績から・改訂日 {item.revised_on}・改定者 {item.reviser}）
            </option>)}
          </select>
        </label>
        {version && <>
          <PolicyPoster version={version} />
          <PolicyTables calc={version.calc} baseWage={baseWageOn(data.today, data.wages)} />
        </>}
        <section className={`${styles.table} ${policyStyles.tables}`}>
          <div className={styles.line}>
            <h2>基本時給の履歴</h2>
            {data.canAdd && <button type="button" disabled={Boolean(pending)} onClick={() => {
              setError("");
              setDraft(previous => previous.effective_from ? previous : { ...previous, effective_from: data.today });
              setEditor(true);
            }}>追加する</button>}
          </div>
          <DataTable rows={data.wages} columns={wageColumns} rowKey={row => row.id}
            defaultSort={{ id: "date", direction: "desc" }} searchable={false} />
        </section>
      </>}
    </div>
    {editor && <Modal title="基本時給の追加" size="sm" className={styles.modal}
      onClose={() => setEditor(false)} dismissible={!pending} actions={<>
        <button type="button" onClick={() => setEditor(false)} disabled={Boolean(pending)}>キャンセル</button>
        <button type="submit" form="crew-base-wage" className={styles.primary} disabled={Boolean(pending)}>
          {pending === "save" ? "保存しています" : "保存する"}
        </button>
      </>}>
      <form id="crew-base-wage" className={`${styles.fields} ${policyStyles.wageForm}`} onSubmit={save}>
        <label>いつから<input type="date" required value={draft.effective_from} readOnly={Boolean(pending)}
          onChange={event => setDraft({ ...draft, effective_from: event.target.value })} /></label>
        <label>基本時給<input type="number" required min="1" step="1" value={draft.amount} readOnly={Boolean(pending)}
          onChange={event => setDraft({ ...draft, amount: event.target.value })} /></label>
        <label>メモ<input value={draft.note} readOnly={Boolean(pending)}
          onChange={event => setDraft({ ...draft, note: event.target.value })} /></label>
      </form>
    </Modal>}
  </PayrollChrome>;
}
