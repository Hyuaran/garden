import { StatusBadge } from "@/app/system/forms/_components/form-kit";
import styles from "./case-dialog.module.css";

const format = new Intl.NumberFormat("ja-JP");

export function UrgentBadge({ month }: { month: number | null }) {
  return <span className={styles.urgent}>至急SW{month ? ` ${month}月` : ""}</span>;
}

export function TabCounts({ total, urgent }: { total: number; urgent?: number }) {
  return <><StatusBadge muted>{format.format(total)}</StatusBadge>
    {!!urgent && <> <span className={styles.urgent}>至急 {format.format(urgent)}</span></>}</>;
}
