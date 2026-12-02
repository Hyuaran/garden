"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import BoxSelect from "@/app/system/_components/BoxSelect/BoxSelect";
import DataTable, { type DataColumn, type TableQuery } from "@/app/system/_components/DataTable/DataTable";
import SystemBreadcrumb from "@/app/system/_components/SystemBreadcrumb/SystemBreadcrumb";
import SystemTabs, { TabActionButton } from "@/app/system/_components/SystemTabs/SystemTabs";
import UpdatedStamp, { UpdatedStampRow } from "@/app/system/_components/UpdatedStamp/UpdatedStamp";
import { ResultMessage } from "@/app/system/forms/_components/form-kit";
import styles from "@/app/soil/soil.module.css";
import { CLARITY_MASK } from "@/app/_lib/clarity-mask";
import { LEAF_MENUS } from "../_constants/menus";
import { CASE_DETAIL_ERROR, CASE_LIST_ERROR, caseListHref, caseQuery, sortCaseYears, type CaseList, type CaseRow } from "./cases";
import { loadCaseList } from "./case-list-actions";
import { KANDEN_TABS, type KandenTab } from "@/lib/leaf-kanden/tabs";
import { TabCounts, UrgentBadge } from "./UrgentBadge";
import PhotoPasswordSettings from "./PhotoPasswordSettings";
import CaseDialog from "./CaseDialog";
import { loadCaseDetail } from "./actions";
import detailStyles from "./case-dialog.module.css";

const rowFields = [
  ["kanri_no", "管理番号", "text", "fixed"],
  ["ordered_on", "受注日", "date", "fixed"],
  ["customer_name", "お客様名", "text", "text"],
  ["acquisition", "区分", "text", "mark"],
  ["contract_type", "契約種別", "text", "text"],
  ["progress", "進捗", "text", "mark"],
  ["entered_on", "エントリー日", "date", "fixed"],
  ["mailed_on", "郵送日", "date", "fixed"],
  ["invoice_sent_on", "請求Excel送付日", "date", "fixed"],
  ["sales_name", "受注者", "text", "text"],
  ["clerk_name", "事務担当", "text", "text"],
] as const;

const columns: DataColumn<CaseRow>[] = rowFields.map(([id, label, type, align]) => ({
  id, label, type, align,
  value: row => id === "kanri_no" ? row.kanri_no ?? row.kanri_no_raw ?? "" : row[id] ?? "",
}));
columns.unshift({
  id: "urgent_sw", label: "至急", type: "text", value: row => row.urgent_sw ? "至急SW" : "",
  render: row => row.urgent_sw ? <UrgentBadge month={row.sw_month} /> : null,
});
columns.push({
  id: "photo_count", label: "写メ", type: "number", value: row => row.photo_count,
  render: row => <span className={row.photo_count ? detailStyles.count : detailStyles.zero}>{row.photo_count}</span>,
});

const formatCount = new Intl.NumberFormat("ja-JP");

export default function KandenCases({ list: initialList, years, currentYear, tab, search, settingsAllowed, passwordConfigured, entryAllowed, linkedOrder, linkedOrderId }: {
  list: CaseList | null; years: number[]; currentYear: number; tab: KandenTab; search: string;
  settingsAllowed?: boolean; passwordConfigured?: boolean; entryAllowed?: boolean; linkedOrderId?: string;
  linkedOrder?: ReturnType<typeof loadCaseDetail> | null;
}) {
  const router = useRouter();
  const [selected, setSelected] = useState<{ row: CaseRow; read: ReturnType<typeof loadCaseDetail> } | null>(null);
  const [settings, setSettings] = useState(false);
  const [saved, setSaved] = useState(false);
  const [passwordSet, setPasswordSet] = useState(false);
  const [view, setView] = useState<{ initial: CaseList | null; list: CaseList } | null>(null);
  const list = view && view.initial === initialList ? view.list : initialList;
  const yearOptions = sortCaseYears([currentYear, ...years, ...(list?.years ?? [])]);
  const [query, setQuery] = useState(() => caseQuery(search));
  const [showReason, setShowReason] = useState(tab === "キャンセル" || tab === "差し戻し");
  const [loading, setLoading] = useState(false);
  const [listError, setListError] = useState(false);
  const request = useRef(0);
  const remote = { query, total: list?.total ?? 0, onChange: (next: TableQuery) => { void readList(next); } };
  async function readList(next: TableQuery, counts = false) {
    const current = ++request.current;
    setLoading(true);
    setListError(false);
    try {
      const incoming = await loadCaseList(years, tab, next, counts);
      if (current !== request.current) return;
      if (!incoming) { setListError(true); return; }
      setView({ initial: initialList, list: { ...incoming,
        counts: counts ? incoming.counts : list?.counts ?? incoming.counts,
        options: incoming.options ?? list?.options ?? null,
        years: counts ? incoming.years : list?.years ?? [],
        updatedAt: counts ? incoming.updatedAt : list?.updatedAt ?? null,
        urgentCounts: counts ? incoming.urgentCounts : list?.urgentCounts,
      } });
      setQuery({ ...next, page: incoming.page });
    } catch {
      if (current === request.current) setListError(true);
    } finally {
      if (current === request.current) setLoading(false);
    }
  }
  const reasonColumn: DataColumn<CaseRow> = {
    id: "cancel_reason", label: "理由", type: "text", wrap: true,
    value: row => row.cancel_reason ?? "",
    filterOptions: (list?.options?.cancel_reason ?? []).map(reason => ({ value: reason, label: reason || "（なし）" })),
  };
  // 年度の箱は表の上の 1 行（件数・写メあり・理由列）に並べる（2026-12-02 東海林さん「改行されて右ががら空き」）
  const yearSelect = <BoxSelect label="受注した年度" allowEmpty value={years.map(String)}
    options={yearOptions.map(option => ({ value: String(option), label: `${option}年度` }))}
    onChange={values => {
      const nextYears = values.length ? values.map(Number) : [currentYear];
      if (nextYears.join(",") !== years.join(",")) router.push(caseListHref(nextYears, tab, query.search));
    }} />;
  return (
    <section className={styles.pageShell}>
      <SystemBreadcrumb root={{ label: "Leaf", href: "/leaf" }} items={[{ label: "関電" }]} />
      <h1 data-page-search-heading>{LEAF_MENUS[0].title}</h1>
      <UpdatedStampRow>
        <UpdatedStamp label="案件一覧" date={list?.updatedAt} emptyText="記録なし" busy={loading}
          onRefresh={() => void readList(query, true)} refreshLabel="案件一覧を読み直す" />
      </UpdatedStampRow>
      <SystemTabs aria-label="関電の案件一覧" actions={settingsAllowed &&
        <TabActionButton icon="lock" label={`画像保存のパスワード（${passwordSet || passwordConfigured ? "設定済み" : "未設定"}）`}
          onClick={() => { setSaved(false); setSettings(true); }} />}>
        {KANDEN_TABS.map(item => (
          <Link key={item} href={caseListHref(years, item, query.search)} prefetch={false}
            aria-current={item === tab ? "page" : undefined}>
            {item} {list?.counts && <TabCounts total={list.counts[item] ?? 0} urgent={list.urgentCounts?.[item]} />}
          </Link>
        ))}
      </SystemTabs>
      {saved && <ResultMessage success>画像保存のパスワードを設定しました。</ResultMessage>}
      <ResultMessage>{(!list || listError) && CASE_LIST_ERROR}</ResultMessage>
      {list && (
        <>
          {!list.hasOrders && yearSelect}
          {!list.hasOrders ? <p>FileMaker の受注はまだ取り込まれていません。</p> : (
            <div className={detailStyles.caseList} {...CLARITY_MASK}>
              <DataTable rows={list.rows} columns={showReason ? [...columns, reasonColumn] : columns} rowKey={row => row.id} selectedKey={selected?.row.id}
                defaultSort={caseQuery().sort} pageSize={50} remote={remote} loading={loading}
                summary={() => (
                  <>
                    {yearSelect}
                    <div className={detailStyles.statBox}><small>件数</small><strong>{formatCount.format(list.total)} 件</strong></div>
                    <div className={detailStyles.statBox}><small>写メあり</small><strong>{formatCount.format(list.withPhotos)} 件</strong></div>
                  </>
                )}
                toolbar={<label className={detailStyles.reasonToggle}>
                  <input type="checkbox" checked={showReason} disabled={loading || !!query.filters.cancel_reason}
                    onChange={event => setShowReason(event.target.checked)} />
                  <span>理由列を表示</span>
                </label>}
                searchPlaceholder="管理番号・お客様名・カナ・住所・理由"
                emptyText="該当する案件はありません。"
                onRowClick={row => setSelected({
                  row, read: loadCaseDetail(row.id).catch(() => ({ error: CASE_DETAIL_ERROR })),
                })} />
            </div>
          )}
        </>
      )}
      {settings && <PhotoPasswordSettings onClose={() => setSettings(false)} onSaved={() => {
        setSettings(false);
        setSaved(true);
        setPasswordSet(true);
      }} />}
      {linkedOrder && <CaseDialog row={{ kanri_no: null, kanri_no_raw: null, customer_name: null }} read={linkedOrder} orderId={entryAllowed ? linkedOrderId : undefined}
        onClose={() => router.replace(caseListHref(years, tab, search))} />}
      {selected && <CaseDialog row={selected.row} read={selected.read} orderId={entryAllowed ? selected.row.id : undefined} onClose={() => setSelected(null)} />}
    </section>
  );
}
