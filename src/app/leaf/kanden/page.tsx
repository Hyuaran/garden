import { withSystemView } from "@/lib/auth/system-view-page.server";
import { InitialUrlView } from "@/lib/ui/InitialUrlView";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { caseQuery, fiscalYear, type CaseList } from "./cases";
import { canView, viewPermissionContext } from "@/lib/auth/view-permission.server";
import { readCaseList } from "./case-queries.server";
import { UUID } from "@/lib/leaf-kanden/submissions";
import { loadCaseDetail } from "./actions";
import { kandenTab } from "@/lib/leaf-kanden/tabs";
import { japanDate } from "@/lib/notices";
import { ENTRY_SCOPE, ENTRY_START } from "./entry/entry";
import KandenCases from "./KandenCases";

export const metadata = { title: "関電 案件一覧 | Garden" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

async function Page({ searchParams }: Props) {
  const query = await searchParams;
  const tab = kandenTab(query.tab);
  const currentYear = fiscalYear(new Date());
  const year = typeof query.year === "string" && /^[1-9]\d{3}$/.test(query.year) ? Number(query.year) : currentYear;
  const search = typeof query.q === "string" ? query.q : "";
  const { viewer } = await viewPermissionContext();
  const settingsAllowed = viewer.role === "super_admin";
  const [list, entryAllowed, settings] = await Promise.all([
    readCaseList(year, tab, caseQuery(search), true).catch((): CaseList | null => {
      console.error("leaf_kanden_case_page: read failed");
      return null;
    }),
    (settingsAllowed || japanDate() >= ENTRY_START) && canView(ENTRY_SCOPE, "", viewer).catch(() => false),
    settingsAllowed ? getSupabaseAdmin().from("leaf_kanden_settings").select("singleton")
      .eq("singleton", true).not("image_download_password_hash", "is", null).maybeSingle() : null,
  ]);
  const orderId = typeof query.order === "string" && UUID.test(query.order) ? query.order : undefined;
  const order = orderId ? loadCaseDetail(orderId) : null;

  return (
    <InitialUrlView key={`${year}/${tab}/${orderId ?? ""}`} search={new URLSearchParams({ q: search }).toString()}>
      <KandenCases list={list} year={year} currentYear={currentYear} tab={tab} search={search}
        settingsAllowed={settingsAllowed} passwordConfigured={!!settings?.data}
        entryAllowed={entryAllowed} linkedOrder={order} linkedOrderId={orderId} />
    </InitialUrlView>
  );
}

export default withSystemView("leaf-kanden", Page, undefined, "/leaf/kanden");
