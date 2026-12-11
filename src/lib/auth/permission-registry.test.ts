import { describe, expect, it } from "vitest";

import {
  GARDEN_ROLE_ORDER,
  type GardenRole,
} from "@/app/root/_constants/types";
import { SYSTEM_MENU_ITEMS } from "@/app/system/_components/ShachoShell/shacho-shell-config";
import { PERMISSION_ENTRIES, buildRoleSummary } from "./permission-registry";
import { SYSTEM_VIEW_SCOPES } from "./system-view-scopes";

it("シフトは4タブで、変更の集計はみんなのシフトと同じ役職が既定", () => {
  const tabs = SYSTEM_VIEW_SCOPES.filter(scope => scope.pageKey === "system-shift" && scope.tabKey);
  expect(tabs.map(scope => [scope.tabKey, scope.label])).toEqual([
    ["mine", "自分のシフトを提出"],
    ["confirmed", "確定した自分のシフト"],
    ["team", "みんなのシフト"],
    ["change-report", "変更の集計"],
  ]);
  for (const scope of tabs.filter(scope => ["mine", "confirmed"].includes(scope.tabKey)))
    expect(scope.defaultRoles).toEqual(GARDEN_ROLE_ORDER);
  expect(tabs[3].defaultRoles).toEqual(tabs[2].defaultRoles);
});

function allows(label: string, role: GardenRole) {
  const entry = PERMISSION_ENTRIES.find((item) => item.label === label);
  if (!entry) throw new Error(`missing permission entry: ${label}`);
  return entry.allows(role);
}

function allowsKey(key: string, role: GardenRole) {
  const entry = PERMISSION_ENTRIES.find((item) => item.key === key);
  if (!entry) throw new Error(`missing permission entry: ${key}`);
  return entry.allows(role);
}

describe("PERMISSION_ENTRIES", () => {
  it("お知らせは全役職が利用できる", () => {
    for (const role of GARDEN_ROLE_ORDER) expect(allowsKey("notices", role)).toBe(true);
  });
  it("代表的な役職ごとの利用可否を既存定義から判定する", () => {
    expect(allows("マニュアル", "toss")).toBe(false);
    expect(allows("マニュアル", "staff")).toBe(true);
    expect(allows("管理表ポータル", "outsource")).toBe(false);
    expect(allows("管理表ポータル", "manager")).toBe(true);
    expect(allows("マニュアル：仕組み", "admin")).toBe(false);
    expect(allows("マニュアル：仕組み", "super_admin")).toBe(true);
    expect(allows("名簿と同期", "manager")).toBe(false);
    expect(allows("名簿と同期", "admin")).toBe(true);
  });

  it("限定役職（トス・クローザー・業務委託）はマイページのサイドバー 5 画面だけ使える", () => {
    expect(allows("テレマ コール集計", "toss")).toBe(false);
    expect(allows("関電トスポータル", "closer")).toBe(false);
    expect(allows("資料", "outsource")).toBe(false);
    expect(allows("ホーム", "toss")).toBe(false);
    expect(allows("自分の情報", "toss")).toBe(true);
    expect(allows("勤怠打刻", "closer")).toBe(true);
    expect(allows("シフト", "outsource")).toBe(true);
    expect(allows("前確依頼", "toss")).toBe(true);
    expect(allows("INNOVERA履歴・録音", "closer")).toBe(true);
    expect(allows("テレマ コール集計", "staff")).toBe(true);
    expect(allows("勤怠打刻", "cs")).toBe(true);
  });

  it("役職の一覧は 8 役職を順位つきで返し、上の役職ほど使える行が多い", () => {
    const summary = buildRoleSummary();
    expect(summary.map((row) => row.label)).toEqual(["トス", "クローザー", "CS", "正社員", "業務委託", "マネージャー", "管理者", "全権管理者"]);
    expect(summary.map((row) => row.rank)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    for (const row of summary) {
      expect(row.note.length).toBeGreaterThan(0);
      expect(row.totalCount).toBe(PERMISSION_ENTRIES.length);
    }
    const byRole = Object.fromEntries(summary.map((row) => [row.role, row.allowedCount]));
    // 開発ボードは全権管理者の例外で、EMP-0008 の個人権限だけ。
    expect(byRole.super_admin).toBe(PERMISSION_ENTRIES.filter((entry) => !entry.label.includes("準備中") && entry.label !== "開発ボード").length);
    expect(byRole.manager).toBeGreaterThan(byRole.staff);
    expect(byRole.staff).toBeGreaterThan(byRole.toss);
  });

  it("準備中（画面の無い）メニューは全員 ×", () => {
    expect(allows("テレマ日報（準備中・画面はまだ無い）", "super_admin")).toBe(false);
    expect(allows("給与試算（準備中・画面はまだ無い）", "super_admin")).toBe(false);
  });

  it("System メニューの全項目を表に含める", () => {
    const labels = new Set(PERMISSION_ENTRIES.map((entry) => entry.label));
    for (const item of SYSTEM_MENU_ITEMS) {
      const label = item.upcoming ? `${item.label}（準備中・画面はまだ無い）` : item.label;
      expect(labels.has(label)).toBe(true);
    }
  });

  it("INNOVERA履歴・録音の既定権限を権限一覧に含める", () => {
    expect(allowsKey("calls.view_all", "staff")).toBe(true);
    expect(allowsKey("calls.view_all", "cs")).toBe(false);
    expect(allowsKey("calls.play_all", "manager")).toBe(true);
    expect(allowsKey("calls.play_all", "staff")).toBe(false);
    expect(allowsKey("calls.own", "cs")).toBe(true);
    expect(allowsKey("calls.own", "closer")).toBe(true);

    const callEntries = PERMISSION_ENTRIES.filter((entry) =>
      entry.key.startsWith("calls."),
    );
    expect(callEntries).toHaveLength(3);
    for (const entry of callEntries) {
      expect(entry.group).toBe("System");
      expect(entry.kind).toBe("操作");
      expect(entry.source).toBe("src/lib/innovera/call-access.ts");
    }
  });

  it("すべての行が全 Garden 役職に対して判定できる", () => {
    for (const entry of PERMISSION_ENTRIES) {
      expect(entry.source).toMatch(/^src\//);
      expect(GARDEN_ROLE_ORDER.map((role) => entry.allows(role))).toHaveLength(GARDEN_ROLE_ORDER.length);
    }
  });
});
