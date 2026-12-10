import { LEAF_VIEW_SCOPES } from "./leaf-view-scopes";
import { SOIL_VIEW_SCOPES } from "./soil-view-scopes";
import { SPROUT_RILL_VIEW_SCOPES } from "./sprout-rill-view-scopes";
import { BUD_VIEW_SCOPES } from "./bud-view-scopes";
import { ROOT_VIEW_SCOPES } from "./root-view-scopes";
import {
  GARDEN_ROLE_LABELS,
  GARDEN_ROLE_ORDER,
  ROOT_VIEW_ROLES,
  ROOT_WRITE_ROLES,
  TREE_CONFIRM_VIEW_ROLES,
  isRoleAtLeast,
  type GardenRole,
} from "@/app/root/_constants/types";
import {
  SIDEBAR_HIDDEN_ROLES,
  SYSTEM_MENU_ITEMS,
} from "@/app/system/_components/ShachoShell/shacho-shell-config";
import { MANUAL_DOCS } from "@/app/system/manuals/_lib/manuals-registry";
import { SYSTEM_FORMS } from "@/app/system/forms/_lib/forms-registry";
import { SYSTEM_DELIVERIES } from "@/app/system/deliveries/_lib/deliveries-registry";
import { MANAGER_VIEW_ROLES, STAFF_VIEW_ROLES } from "@/lib/auth/view-roles";
import { MANAGER_ROLES } from "@/app/system/_lib/attendance";
import {
  canPlayAllRecordings,
  canSeeAllCalls,
  canUseCallScreen,
  defaultCallRecordingAccess,
} from "@/lib/innovera/call-access";
import { SYSTEM_VIEW_SCOPES } from "./system-view-scopes";

// 各入口（page.tsx／layout.tsx／route.ts）は Next の制約で定数を export できないため、
// 入口と同じ集合を src/lib/auth/view-roles.ts から参照する
const CALL_METRICS_PAGE_VIEW_ROLES = STAFF_VIEW_ROLES;
const CONTRACTS_VIEW_ROLES = MANAGER_VIEW_ROLES;
const CALL_METRICS_API_VIEW_ROLES = STAFF_VIEW_ROLES;
const CALL_REPORT_API_VIEW_ROLES = MANAGER_VIEW_ROLES;

export type PermissionEntry = {
  pageKey?: string;
  tabKey?: string;
  key: string;
  label: string;
  group: "System" | "Root" | "Bud" | "Soil" | "Leaf" | "API";
  kind: "画面" | "タブ" | "操作" | "API";
  allows: (role: GardenRole) => boolean;
  source: string;
};

function allowsSet(roles: Iterable<GardenRole>) {
  const allowedRoles = new Set(roles);
  return (role: GardenRole) => allowedRoles.has(role);
}

function allowsMinRole(minRole: GardenRole) {
  return (role: GardenRole) => isRoleAtLeast(role, minRole);
}

function slugifyLabel(label: string) {
  return label.toLowerCase().replace(/\s+/g, "-");
}

// サイドバーが出ない役職（トス・クローザー・業務委託）がマイページ用サイドバーで使える 5 画面
// （マイページ／勤怠打刻／シフト／前確依頼／通話・録音）
// ＋入社手続き（新しく入った人はログイン直後に案内される。役職の制限なし）
const SIDEBARLESS_TAB_HREFS = new Set(["/system/mypage", "/system/attendance", "/system/shift", "/system/zenkaku", "/system/innovera-calls", "/system/onboarding"]);

// System のメニュー項目：サイドバーが出ない役職は限定サイドバーの 5 画面だけを使う。
// minRole の無い項目でも、サイドバーが隠れる役職には ×。まだ画面の無い項目（準備中）は全員 ×
const systemMenuEntries: PermissionEntry[] = SYSTEM_MENU_ITEMS.map((item) => ({
  key: `system-menu-${item.href ?? item.label}`,
  label: item.upcoming ? `${item.label}（準備中・画面はまだ無い）` : item.label,
  group: "System",
  kind: "画面",
  allows: (role) => {
    if (item.href === "/system/dev-board") return false; // 役職による許可なし。EMP-0008 のみ。
    if (item.upcoming) return false;
    if (SIDEBAR_HIDDEN_ROLES.has(role)) return Boolean(item.href && SIDEBARLESS_TAB_HREFS.has(item.href));
    return !item.minRole || isRoleAtLeast(role, item.minRole);
  },
  source: "src/app/system/_components/ShachoShell/shacho-shell-config.ts:SYSTEM_MENU_ITEMS＋SIDEBAR_HIDDEN_ROLES（限定サイドバー 5 画面は LIMITED_MENU_ITEMS）",
}));

const manualDocEntries: PermissionEntry[] = MANUAL_DOCS.map((doc) => ({
  key: `system-manual-doc-${doc.key}`,
  label: `マニュアル：${doc.label}`,
  group: "System",
  kind: "タブ",
  allows: allowsMinRole(doc.minRole),
  source: "src/app/system/manuals/_lib/manuals-registry.ts:MANUAL_DOCS",
}));

const formEntries: PermissionEntry[] = SYSTEM_FORMS.map((form) => ({
  key: `system-form-${form.slug}`,
  label: `フォーム：${form.name}`,
  group: "System",
  kind: "画面",
  allows: allowsMinRole(form.minRole),
  source: "src/app/system/forms/_lib/forms-registry.ts:SYSTEM_FORMS",
}));

const deliveryEntries: PermissionEntry[] = SYSTEM_DELIVERIES.map((delivery) => ({
  key: `system-delivery-${delivery.slug}`,
  label: `自動配信：${delivery.name}`,
  group: "System",
  kind: "操作",
  allows: allowsMinRole(delivery.minRole),
  source: "src/app/system/deliveries/_lib/deliveries-registry.ts:SYSTEM_DELIVERIES",
}));

export const PERMISSION_ENTRIES: PermissionEntry[] = [
  { key: "system-product-points-write", label: "付与ポイント表（変更）", group: "System", kind: "操作", allows: role => role === "super_admin", source: "src/app/soil/product-points/server.ts:productPointsContext" },
  { key: "system-haken-write", label: "派遣管理（編集・書類発行）", group: "System", kind: "操作", allows: allowsMinRole("manager"), source: "src/lib/haken/server.ts:hakenContext" },
  { key: "root-mail-forwarding-write", label: "郵便の転送（編集）", group: "Root", kind: "操作", allows: role => role === "super_admin", source: "src/app/root/mail-forwarding/page.tsx（RLS でも全権管理者のみ）" },

  { key: "system-onboarding-proxy", label: "入社手続き：代行入力", group: "System", kind: "操作", allows: role => MANAGER_ROLES.has(role), source: "src/app/system/onboarding/_lib/onboarding-proxy.server.ts（みんなの入社手続きの閲覧設定に従う。マイナンバー・口座はsuper_adminのみ）" },
  { key: "system-onboarding", pageKey: "system-onboarding", tabKey: "", label: "入社手続き", group: "System", kind: "画面", allows: () => true, source: "src/app/system/onboarding/page.tsx" },
  ...([['self', '自分の入社手続き'], ['candidates', '入社予定者'], ['confirmations', '入社後の確認'], ['all', 'みんなの入社手続き']] as const).map(([tabKey, label]): PermissionEntry => ({
    key: `system-onboarding-${tabKey}`, pageKey: "system-onboarding", tabKey, label: `入社手続き：${label}`, group: "System", kind: "タブ",
    allows: role => tabKey === "self" || (tabKey === "all" ? MANAGER_ROLES.has(role) : role === "super_admin"), source: "src/app/system/onboarding/page.tsx",
  })),
  { key: "notices", label: "お知らせ", group: "System", kind: "画面", allows: () => true, source: "src/app/system/notices/page.tsx" },
  {
    key: "system-sidebar",
    label: "System のサイドバー",
    group: "System",
    kind: "画面",
    allows: () => true,
    source: "src/app/system/_components/ShachoShell/shacho-shell-config.ts:SIDEBAR_HIDDEN_ROLES＋LIMITED_MENU_ITEMS",
  },
  ...LEAF_VIEW_SCOPES.map((scope): PermissionEntry => ({
    key: scope.pageKey, label: scope.label, group: "Leaf", kind: "画面",
    pageKey: scope.pageKey, tabKey: scope.tabKey,
    allows: role => scope.defaultRoles.includes(role), source: "src/lib/auth/leaf-view-scopes.ts",
  })),
  ...SOIL_VIEW_SCOPES.map((scope): PermissionEntry => ({
    key: scope.pageKey + "-view", pageKey: scope.pageKey, tabKey: scope.tabKey,
    label: scope.label, group: "Soil", kind: "画面",
    allows: role => scope.defaultRoles.includes(role), source: "src/lib/auth/soil-view-scopes.ts",
  })),
  ...systemMenuEntries,
  ...formEntries,
  ...deliveryEntries,
  {
    key: "system-call-metrics-page",
    label: "テレマ コール集計（閲覧）",
    group: "System",
    kind: "画面",
    allows: allowsSet(CALL_METRICS_PAGE_VIEW_ROLES),
    source: "src/app/system/call-metrics/page.tsx:VIEW_ROLES（=src/lib/auth/view-roles.ts:STAFF_VIEW_ROLES）",
  },
  {
    key: "system-contracts-page",
    label: "契約書管理（閲覧）",
    group: "System",
    kind: "画面",
    allows: allowsSet(CONTRACTS_VIEW_ROLES),
    source: "src/app/system/contracts/layout.tsx:VIEW_ROLES（=src/lib/auth/view-roles.ts:MANAGER_VIEW_ROLES）",
  },
  {
    key: "system-kanri-page",
    label: "管理表ポータル（利用）",
    group: "System",
    kind: "画面",
    allows: allowsMinRole("manager"),
    source: "src/app/system/_components/ShachoShell/shacho-shell-config.ts:SYSTEM_MENU_ITEMS",
  },
  {
    key: "system-list-page",
    label: "リストマスタ（利用）",
    group: "System",
    kind: "画面",
    allows: allowsMinRole("manager"),
    source: "src/app/system/list/page.tsx:isRoleAtLeast(role, \"manager\")",
  },
  ...manualDocEntries,
  {
    key: "system-attendance-sync-status",
    label: "勤怠打刻：同期状況（KING OF TIME 取込CSVの生成・確定・取消）",
    group: "System",
    kind: "画面",
    allows: (role) => MANAGER_ROLES.has(role),
    source: "src/app/system/attendance/sync-status/page.tsx（src/app/system/_lib/attendance.ts:MANAGER_ROLES）",
  },
  {
    key: "system-onboarding-admin",
    label: "入社手続き：みんなの入社手続き（/system/onboarding?tab=all・事務入力）",
    group: "System",
    kind: "画面",
    allows: (role) => MANAGER_ROLES.has(role),
    source: "src/app/system/onboarding/_lib/onboarding-admin.server.ts:onboardingAdminContext（MANAGER_ROLES）",
  },
  {
    key: "system-onboarding-hire",
    label: "入社手続き：入社予定者・入社後の確認（/system/onboarding?tab=candidates・confirmations）",
    group: "System",
    kind: "タブ",
    // 2026-11-02〜 そのタブを見られる人（歯車の閲覧権限）が登録・入社・確認まで書ける。既定は入社予定者＝責任者以上
    allows: (role) => MANAGER_ROLES.has(role),
    source: "src/app/system/onboarding/_lib/hire-candidates.server.ts:hireAdminContext（タブの閲覧権限＝canView で判定・歯車で変更可）",
  },
  {
    key: "calls.view_all",
    label: "INNOVERA履歴・録音：全員の履歴を見る",
    group: "System",
    kind: "操作",
    allows: (role) => canSeeAllCalls(defaultCallRecordingAccess(role)),
    source: "src/lib/innovera/call-access.ts",
  },
  {
    key: "calls.play_all",
    label: "INNOVERA履歴・録音：全員の録音を聞く",
    group: "System",
    kind: "操作",
    allows: (role) => canPlayAllRecordings(defaultCallRecordingAccess(role)),
    source: "src/lib/innovera/call-access.ts",
  },
  {
    key: "calls.own",
    label: "INNOVERA履歴・録音：自分の履歴と録音",
    group: "System",
    kind: "操作",
    allows: (role) => canUseCallScreen(defaultCallRecordingAccess(role)),
    source: "src/lib/innovera/call-access.ts",
  },
  {
    key: "root-permissions-view", pageKey: "root-permissions", tabKey: "",
    label: "Root 権限一覧（この画面）",
    group: "Root",
    kind: "画面",
    allows: allowsSet(ROOT_VIEW_ROLES),
    source: "src/app/root/_constants/types.ts:ROOT_VIEW_ROLES（RootGate）",
  },
  {
    key: "root-employees-view", pageKey: "root-employees", tabKey: "",
    label: "Root 従業員マスタ（閲覧）",
    group: "Root",
    kind: "画面",
    allows: allowsSet(ROOT_VIEW_ROLES),
    source: "src/app/root/_constants/types.ts:ROOT_VIEW_ROLES",
  },
  {
    key: "root-employees-write",
    label: "Root 従業員マスタ（編集）",
    group: "Root",
    kind: "操作",
    allows: allowsSet(ROOT_WRITE_ROLES),
    source: "src/app/root/_constants/types.ts:ROOT_WRITE_ROLES",
  },
  {
    key: "root-bank-check", pageKey: "root-bank-check", tabKey: "",
    label: "Root 口座の点検",
    group: "Root",
    kind: "画面",
    allows: allowsMinRole("admin"),
    source: "src/app/root/bank-check/page.tsx:hasRoleAtLeast(\"admin\")",
  },
  {
    key: "api-root-bank-check",
    label: "口座の点検 API",
    group: "API",
    kind: "API",
    allows: allowsMinRole("admin"),
    source: "src/app/api/root/bank-check/*/route.ts:requireAdmin",
  },
  {
    key: "root-tree-confirm-view",
    label: "前確・後確（閲覧）",
    group: "Root",
    kind: "画面",
    allows: allowsSet(TREE_CONFIRM_VIEW_ROLES),
    source: "src/app/root/_constants/types.ts:TREE_CONFIRM_VIEW_ROLES",
  },
  {
    key: "root-roster-sync",
    label: "名簿と同期",
    group: "Root",
    kind: "操作",
    allows: allowsMinRole("admin"),
    source: "src/app/api/root/roster-sync/route.ts:requireAdmin",
  },
  {
    key: "api-require-employee",
    label: "本人の情報の API（自分の情報・打刻・届出）",
    group: "API",
    kind: "API",
    allows: () => true,
    source: "src/app/system/mypage/_lib/submission-server.ts:requireEmployee",
  },
  {
    key: "api-require-staff",
    label: "社員以上の API",
    group: "API",
    kind: "API",
    allows: allowsMinRole("staff"),
    source: "src/app/system/mypage/_lib/submission-server.ts:requireStaff",
  },
  {
    key: "api-require-manager",
    label: "責任者以上の API",
    group: "API",
    kind: "API",
    allows: allowsMinRole("manager"),
    source: "src/app/system/mypage/_lib/submission-server.ts:requireManager",
  },
  {
    key: "api-require-admin",
    label: "管理者以上の API",
    group: "API",
    kind: "API",
    allows: allowsMinRole("admin"),
    source: "src/app/system/mypage/_lib/submission-server.ts:requireAdmin",
  },
  {
    key: "api-call-metrics",
    label: "コール集計 API",
    group: "API",
    kind: "API",
    allows: allowsSet(CALL_METRICS_API_VIEW_ROLES),
    source: "src/app/api/system/call-metrics/route.ts:VIEW_ROLES（=src/lib/auth/view-roles.ts:STAFF_VIEW_ROLES）",
  },
  {
    key: "api-call-report",
    label: "テレマ日報 API",
    group: "API",
    kind: "API",
    allows: allowsSet(CALL_REPORT_API_VIEW_ROLES),
    source: "src/app/api/system/call-report/route.ts:VIEW_ROLES（=src/lib/auth/view-roles.ts:MANAGER_VIEW_ROLES）",
  },
  {
    key: "api-roster-sync",
    label: "名簿同期 API",
    group: "API",
    kind: "API",
    allows: allowsMinRole("admin"),
    source: "src/app/api/root/roster-sync/route.ts:requireAdmin",
  },
  ...ROOT_VIEW_SCOPES.filter(scope => !["root-permissions", "root-employees", "root-bank-check"].includes(scope.pageKey)).map((scope): PermissionEntry => ({
    key: scope.pageKey + "-view", pageKey: scope.pageKey, tabKey: scope.tabKey,
    label: scope.label, group: "Root", kind: "画面",
    allows: role => scope.defaultRoles.includes(role), source: "src/lib/auth/root-view-scopes.ts",
  })),
  ...SPROUT_RILL_VIEW_SCOPES.map((scope): PermissionEntry => ({
    key: scope.pageKey + (scope.tabKey ? "-tab-" + scope.tabKey : "-view"), pageKey: scope.pageKey, tabKey: scope.tabKey,
    label: (scope.pageKey.startsWith("sprout-") ? "Sprout／" : "Rill／") + scope.label, group: "API", kind: scope.tabKey ? "タブ" : "画面",
    allows: role => scope.defaultRoles.includes(role), source: "src/lib/auth/sprout-rill-view-scopes.ts",
  })),
  ...BUD_VIEW_SCOPES.map((scope): PermissionEntry => ({
    key: scope.pageKey + (scope.tabKey ? "-tab-" + scope.tabKey : "-view"), pageKey: scope.pageKey, tabKey: scope.tabKey,
    label: scope.tabKey ? BUD_VIEW_SCOPES.find(page => page.pageKey === scope.pageKey && !page.tabKey)?.label + "：" + scope.label : scope.label,
    group: "Bud", kind: scope.tabKey ? "タブ" : "画面", allows: role => scope.defaultRoles.includes(role), source: scope.pageKey === "bud-payroll-estimate" ? "src/lib/auth/bud-view-scopes.ts" : "src/lib/auth/bud-view-scopes.ts（別途 bud_has_access 必須）",
  })),
  ...SYSTEM_VIEW_SCOPES.filter(scope => scope.pageKey !== "system-product-points").map((scope): PermissionEntry => ({
    key: `${scope.pageKey}${scope.tabKey ? `-tab-${scope.tabKey}` : "-view"}`,
    pageKey: scope.pageKey, tabKey: scope.tabKey,
    label: scope.tabKey ? `${SYSTEM_VIEW_SCOPES.find(page => page.pageKey === scope.pageKey && !page.tabKey)?.label}：${scope.label}` : scope.label,
    group: "System", kind: scope.tabKey ? "タブ" : "画面",
    allows: role => scope.defaultRoles.includes(role), source: "src/lib/auth/system-view-scopes.ts",
  })),
];

/** 役職ごとの説明（画面の「役職の一覧」に出す。誰がこの役職か・どこまで使えるか） */
export const GARDEN_ROLE_NOTES: Record<GardenRole, string> = {
  toss: "アルバイト（トス）。マイページのメニュー（マイページ・勤怠打刻・シフト・前確依頼・通話・録音）と入社手続きだけ",
  closer: "アルバイト（クローザー。テレマにもいる）。マイページのメニュー（マイページ・勤怠打刻・シフト・前確依頼・通話・録音）と入社手続きだけ",
  cs: "CS。サイドバーが出て、社員向け以外の画面（資料・前確依頼・前確／後確の閲覧など）を使える",
  staff: "正社員。社員向けの画面（使い方・フォーム・自動配信）まで",
  outsource: "業務委託（外注）。マイページのメニュー（マイページ・勤怠打刻・シフト・前確依頼・通話・録音）と入社手続きだけ。社員以上の API は使える",
  manager: "責任者（チームリーダー・責任者）。管理表ポータル・リストマスタ・契約書管理・コール集計・勤怠の同期状況・Root の閲覧",
  admin: "管理者。責任者の範囲に加えて Root 従業員マスタの編集と名簿との同期",
  super_admin: "全権管理者。すべての画面と、マニュアルの仕組み・仕様・Claude 用の資料",
};

export type RoleSummaryRow = {
  role: GardenRole;
  rank: number;
  label: string;
  note: string;
  allowedCount: number;
  totalCount: number;
};

/** 役職の一覧：順位・名前・説明・使える行の数（上の表から自動で数える） */
export function buildRoleSummary(): RoleSummaryRow[] {
  return GARDEN_ROLE_ORDER.map((role, index) => ({
    role,
    rank: index + 1,
    label: GARDEN_ROLE_LABELS[role],
    note: GARDEN_ROLE_NOTES[role],
    allowedCount: PERMISSION_ENTRIES.filter((entry) => entry.allows(role)).length,
    totalCount: PERMISSION_ENTRIES.length,
  }));
}

export function buildPermissionMatrix() {
  return PERMISSION_ENTRIES.map((entry) => ({
    key: entry.key,
    label: entry.label,
    group: entry.group,
    kind: entry.kind,
    source: entry.source,
    roles: Object.fromEntries(
      GARDEN_ROLE_ORDER.map((role) => [role, entry.allows(role)]),
    ) as Record<GardenRole, boolean>,
  }));
}

export function findPermissionEntry(label: string) {
  return PERMISSION_ENTRIES.find((entry) => entry.label === label || entry.key === slugifyLabel(label));
}
