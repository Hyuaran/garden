import { withInitialUrlView } from "@/lib/ui/withInitialUrlView.server";
import { jishaCarrierAccess } from "@/lib/bud/mf/jisha-carrier-access";
import BankAccounts from "./BankAccounts";

async function BankPage() {
  const access = await jishaCarrierAccess();
  return <BankAccounts initialJishaVisible={access.ok} initialAdmin={access.ok && access.admin} />;
}

export default withInitialUrlView(BankPage);
