import type { ReactNode } from "react";
import HelpButton from "@/app/system/_components/HelpButton/HelpButton";
import SystemBreadcrumb from "@/app/system/_components/SystemBreadcrumb/SystemBreadcrumb";
import SystemTabs from "@/app/system/_components/SystemTabs/SystemTabs";
import UpdatedStamp from "@/app/system/_components/UpdatedStamp/UpdatedStamp";
import { SystemViewButton } from "@/app/system/_components/ViewPermissionButton/SystemViewContext";
import styles from "./payroll-estimate.module.css";

export type PayrollTab = "monthly" | "history" | "estimate" | "policy";
export type TabProps = { select: (tab: PayrollTab) => void };

export default function PayrollChrome({ active, select, date, refresh, busy, disabled, status, children }: TabProps & {
  active: PayrollTab; date?: string | null; refresh: () => void; busy: boolean; disabled: boolean; status?: string; children: ReactNode;
}) {
  const id = (tab: PayrollTab) => "bud-payroll-tab-" + tab;
  return <section className={styles.page}>
    <header>
      <div className={styles.line}>
        <SystemBreadcrumb root={{ label: "Bud", href: "/bud/dashboard" }} items={[{ label: "給与試算" }]} />
        <UpdatedStamp label="" date={date} showSeconds refreshLabel={active === "policy" ? "人事制度を読み直す" : active === "history" ? "過去の給与計算を読み直す" : active === "monthly" ? "給与計算を読み直す" : "給与試算を読み直す"}
          onRefresh={refresh} busy={busy} disabled={disabled} />
      </div>
      <div className="garden-help-heading"><h1>給与試算</h1><HelpButton /></div>
    </header>
    <SystemTabs aria-label="給与試算" actions={<SystemViewButton />}>
      <button type="button" role="tab" id={id("monthly")} aria-controls="bud-payroll-panel"
        aria-selected={active === "monthly"} onClick={() => select("monthly")}>給与計算</button>
      <button type="button" role="tab" id={id("history")} aria-controls="bud-payroll-panel"
        aria-selected={active === "history"} onClick={() => select("history")}>過去の給与計算</button>
      <button type="button" role="tab" id={id("estimate")} aria-controls="bud-payroll-panel"
        aria-selected={active === "estimate"} onClick={() => select("estimate")}>管理表の試算</button>
      <button type="button" role="tab" id={id("policy")} aria-controls="bud-payroll-panel"
        aria-selected={active === "policy"} onClick={() => select("policy")}>人事制度</button>
    </SystemTabs>
    <div role="tabpanel" id="bud-payroll-panel" aria-labelledby={id(active)}>
      <div className={styles.statusSlot}>{status && <span role="status">{status}</span>}</div>
      {children}
    </div>
  </section>;
}
