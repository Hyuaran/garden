import { withSystemView } from "@/lib/auth/system-view-page.server";
import { japanDate } from "@/lib/notices";
import { viewPermissionContext } from "@/lib/auth/view-permission.server";
import { ENTRY_SCOPE, ENTRY_START, ENTRY_TITLE, entryQuery } from "./entry";
import { readEntryPage } from "./queries.server";
import { loadEntryDetail } from "./actions";
import { kandenTab, orderTab } from "@/lib/leaf-kanden/tabs";
import { UUID } from "@/lib/leaf-kanden/submissions";
import EntryScreen from "./EntryScreen";
import { ResultMessage } from "@/app/system/forms/_components/form-kit";
import SystemBreadcrumb from "@/app/system/_components/SystemBreadcrumb/SystemBreadcrumb";
import styles from "@/app/soil/soil.module.css";

export const metadata = { title: `${ENTRY_TITLE} | Garden` };

async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const today = japanDate();
  const { viewer, userId } = await viewPermissionContext();
  // 12/7 の展開までは全権管理者だけ（試し使い）
  if (today < ENTRY_START && viewer.role !== "super_admin") {
    return <section className={styles.pageShell}>
      <SystemBreadcrumb root={{ label: "Leaf", href: "/leaf" }} items={[{ label: "関電" }]} />
      <h1>{ENTRY_TITLE}</h1>
      <ResultMessage success>2026年12月7日から利用できます。</ResultMessage>
    </section>;
  }
  const params = await searchParams;
  const requested = typeof params.order === "string" ? params.order : undefined;
  const linked = requested && UUID.test(requested)
    ? await loadEntryDetail({ id: requested, intake: false }) : null;
  const detail = linked && "detail" in linked ? linked.detail : null;
  const orderId = detail ? requested : undefined;
  const tab = detail ? orderTab(detail.status) : kandenTab(params.tab);
  const query = { ...entryQuery, search: !detail && typeof params.q === "string" ? params.q : "" };
  const { list, calendar } = await readEntryPage(tab, query, orderId);
  const id = orderId ?? list?.rows[0]?.[0];
  const result = detail ? { detail } : id ? await loadEntryDetail({ id, intake: false }) : null;
  return <EntryScreen key={JSON.stringify([tab, params.order, query.search])} list={list}
    initialTab={tab} initialId={id} initialQuery={{ ...query, page: list?.page ?? 1 }}
    calendar={calendar} today={today} viewerId={userId}
    initialDetail={result && "detail" in result ? result.detail : null}
    initialError={params.order !== undefined && !detail ? "案件が見つかりません"
      : result && "error" in result ? result.error : undefined} />;
}

export default withSystemView(ENTRY_SCOPE, Page, undefined, "/leaf/kanden/entry");
