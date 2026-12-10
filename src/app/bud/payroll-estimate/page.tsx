import { BudView } from "@/lib/auth/bud-view.server";
import { BUD_PAYROLL_ESTIMATE_SCOPE } from "@/lib/auth/bud-view-scopes";
import { withInitialUrlView } from "@/lib/ui/withInitialUrlView.server";
import PayrollEstimate from "./PayrollEstimate";

export const metadata = { title: "給与試算 | Garden-Bud" };

function PayrollEstimatePage() {
  return <BudView pageKey={BUD_PAYROLL_ESTIMATE_SCOPE}><PayrollEstimate /></BudView>;
}

export default withInitialUrlView(PayrollEstimatePage);
