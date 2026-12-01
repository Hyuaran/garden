import { render, screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import EntryPage from "./page";
import { loadEntryDetail } from "./actions";
import { readEntryPage } from "./queries.server";
import { entryQuery, type EntryDetail, type EntryDraft } from "./entry";

vi.mock("@/lib/auth/system-view-page.server", () => ({ withSystemView: (_scope: string, page: unknown) => page }));
vi.mock("@/lib/auth/view-permission.server", () => ({
  viewPermissionContext: async () => ({ viewer: { role: "super_admin" }, userId: "viewer" }),
}));
vi.mock("@/lib/notices", () => ({ japanDate: () => "2026-12-01" }));
vi.mock("./queries.server", () => ({ readEntryPage: vi.fn() }));
vi.mock("./actions", () => ({
  loadEntryDetail: vi.fn(), loadEntryList: vi.fn(), saveEntry: vi.fn(), checkEntryDuplicates: vi.fn(),
}));
vi.mock("./photo-actions", () => ({ saveEntryPhotoCategory: vi.fn() }));
vi.mock("./specs-actions", () => ({ commitEntrySpecs: vi.fn(), prepareEntrySpecs: vi.fn() }));

const id = "18c72d56-c2ff-4d2a-a1c1-c72cf9c28a1a";
const linkedDetail: EntryDetail = {
  draft: { customer_name: "指定の案件", urgent_sw: true, sw_month: 1 } as EntryDraft,
  status: "保留", version: null, reason: null, paidOn: null, refundedOn: null,
  photos: [], history: [], payments: [], duplicates: {}, listValues: null,
};
const list = { page: 2, total: 52, counts: { 差し戻し: 52 }, urgentCounts: { 差し戻し: 2 }, updatedAt: null, options: null };

beforeEach(() => vi.resetAllMocks());

it("?order= の案件が2ページ目にあっても直接開き、保留のタブと至急SWの札を表示する", async () => {
  vi.mocked(loadEntryDetail).mockResolvedValue({ detail: linkedDetail });
  vi.mocked(readEntryPage).mockResolvedValue({ calendar: [], list: { ...list, rows: [
    ["first", null, "別の案件", null, "差し戻し", null],
    [id, null, "指定の案件", null, "差し戻し", null],
  ] } });
  render(await EntryPage({ searchParams: Promise.resolve({ order: id, tab: "完了" }) }));
  expect(loadEntryDetail).toHaveBeenCalledExactlyOnceWith({ id, intake: false });
  expect(readEntryPage).toHaveBeenCalledExactlyOnceWith("差し戻し", entryQuery, id);
  expect(within(screen.getByLabelText("案件の状況")).getByRole("tab", { name: /差し戻し 52\s*至急 2/ }))
    .toHaveAttribute("aria-selected", "true");
  expect(screen.getByDisplayValue("指定の案件")).toBeInTheDocument();
  expect(screen.getByText("至急SW 1月")).toBeInTheDocument();
  expect(screen.getByText("レコード 52 / 52")).toBeInTheDocument();
});

it("存在しない案件では案内を表示し、URLで指定されたタブの先頭を開く", async () => {
  vi.mocked(loadEntryDetail).mockResolvedValueOnce({ error: "案件を読み込めませんでした。" })
    .mockResolvedValueOnce({ detail: { ...linkedDetail, status: "完了" } });
  vi.mocked(readEntryPage).mockResolvedValue({ calendar: [], list: { ...list, page: 1, rows: [
    ["fallback", null, "指定の案件", null, "完了", null],
  ] } });
  render(await EntryPage({ searchParams: Promise.resolve({ order: id, tab: "完了" }) }));
  expect(screen.getByText("案件が見つかりません")).toBeInTheDocument();
  expect(readEntryPage).toHaveBeenCalledExactlyOnceWith("完了", entryQuery, undefined);
  expect(loadEntryDetail).toHaveBeenLastCalledWith({ id: "fallback", intake: false });
});
