import { CLARITY_MASK } from "@/app/_lib/clarity-mask";
import { StatusBadge, TextField } from "@/app/system/forms/_components/form-kit";
import type { OrderStatus } from "@/lib/leaf-kanden/status";
import type { EntryDraft } from "./entry";
import EntryCriterion, { type EntryCriteria } from "./EntryCriterion";
import styles from "./entry.module.css";

const steps = [
  ["ordered_on", "受注", "受注", "受注日"],
  ["specs_on", "諸元待ち", "諸元回収OK", "諸元回収日"],
  ["entered_on", "エントリー待ち", "エントリーOK", "エントリー日"],
  ["application_received_on", "申込書待ち", "申込書受取OK", "申込書受取日"],
  ["mailed_on", "郵送待ち", "郵送OK", "郵送日"],
  ["paid_on", "入金待ち", "入金OK", "入金日"],
  [null, "完了", "完了", ""],
] as const;

// スマホの幅では日付の欄が狭いので「26/04/01」の形で見せる（押すと今までどおり日付を選べる・2026-12-01）
export function shortDate(date: string) {
  return `${date.slice(2, 4)}/${date.slice(5, 7)}/${date.slice(8, 10)}`;
}

type EditFlow = {
  draft: EntryDraft; paidOn: string | null; status: OrderStatus; progress: OrderStatus; specsReady: boolean;
  canEdit: boolean; setDraft: (draft: EntryDraft) => void;
};

export default function EntryFlow(props: EditFlow | { criteria: EntryCriteria }) {
  const editing = "criteria" in props ? null : props;
  const status = editing?.status;
  const current = steps.findIndex(([, waiting]) => waiting === editing?.progress);
  const exception = status === "キャンセル" ? status : status === "保留" || status === "差し戻し" ? "差し戻し" : null;
  return <div className={styles.flow} aria-label="業務ステータス" {...CLARITY_MASK}>
    {steps.map(([key, waiting, done, label], index) => {
      const date = key === "paid_on" ? editing?.paidOn : key && editing?.draft[key];
      const finished = !!date || (key === "specs_on" && editing?.specsReady);
      return <div key={waiting} className={styles.step} data-passed={finished || index < current}
        data-waiting-specs={key === "specs_on"} aria-current={index === current ? "step" : undefined}>
        <strong>{finished ? done : waiting}</strong>
        {"criteria" in props ? <label className={styles.stepDate}>
          <EntryCriterion criteria={props.criteria} name={key ?? "completed_on"} label={label || "完了日"} date compact />
        </label> : key === "paid_on" ? <span><span className={styles.stepDateFull}>{date ?? "―"}</span><span className={styles.stepDateShortText}>{date ? shortDate(date) : "―"}</span></span> : key && editing &&
          <label className={styles.stepDate}>
            <span className={styles.stepDateShort} aria-hidden="true">{date ? shortDate(date) : "--/--/--"}</span>
            <TextField type="date" aria-label={label} value={date ?? ""} disabled={!editing.canEdit}
              onChange={event => editing.setDraft({ ...editing.draft, [key]: event.target.value || null })} />
          </label>}
      </div>;
    })}
    {exception && <div className={styles.flowException}><StatusBadge>{exception}</StatusBadge></div>}
  </div>;
}
