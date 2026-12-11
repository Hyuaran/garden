import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { mfAccess } from "./access";
import { visibleAccounts } from "./balances";
import { jishaCarrierAccounts } from "./jisha-carrier-accounts";

export async function jishaCarrierAccess() {
  const auth = await mfAccess();
  if (!auth.ok) return auth;

  const db = getSupabaseAdmin();
  const [accounts, groups] = await Promise.all([
    db.from("bud_mf_accounts")
      .select("mf_account_id,name,bank_name,corp_code,kind,hidden,visible_employee_ids,sort_order,fiscal_start_date,fetched_at")
      .eq("corp_code", "CR").eq("kind", "bank").eq("hidden", false),
    db.from("bud_mf_group_viewers").select("kind,employee_ids").eq("kind", "bank"),
  ]);
  if (accounts.error || groups.error) return { ok: false as const, status: 500 };
  const visible = jishaCarrierAccounts(visibleAccounts(accounts.data, auth.employeeId, auth.admin, groups.data));
  if (!visible.length) return { ok: false as const, status: 403 };
  return { ok: true as const, db, accounts: visible, admin: auth.admin };
}
