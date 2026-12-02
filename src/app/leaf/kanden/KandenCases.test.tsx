import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { loadCaseList } from "./case-list-actions";
import { loadCaseDetail } from "./actions";
import { caseYearsFromQuery, type CaseDetail, type CaseList } from "./cases";
import KandenCases from "./KandenCases";
import styles from "./case-dialog.module.css";

const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("./actions", () => ({ loadCaseDetail: vi.fn() }));

vi.mock("./case-list-actions", () => ({ loadCaseList: vi.fn() }));

const list: CaseList = {
  hasOrders: true, updatedAt: "2026-11-20T12:30:00Z", years: [2026, 2025],
  counts: { "エントリー待ち": 1, 完了: 2, キャンセル: 3 },
  urgentCounts: { "エントリー待ち": 1 },
  page: 1, total: 1, withPhotos: 1, options: null,
  rows: [{
    id: "order", ordered_on: "2026-11-05", kanri_no: "1527681", kanri_no_raw: "PD1527681",
    customer_name: "山田 太郎", cancel_reason: null,
    progress: "確認中", acquisition: "奪還", contract_type: "従量電灯B", sales_name: null, clerk_name: null,
    entered_on: null, mailed_on: null, invoice_sent_on: null, photo_count: 1, urgent_sw: true, sw_month: 1,
  }],
};

it("データが未取り込みの場合と読み込み失敗を区別する", () => {
  const props = { years: [2026], currentYear: 2026, tab: "エントリー待ち" as const, search: "" };
  const { rerender } = render(<KandenCases {...props} list={{ ...list, hasOrders: false }} />);
  expect(screen.getByText("FileMaker の受注はまだ取り込まれていません。")).toBeInTheDocument();
  rerender(<KandenCases {...props} list={null} />);
  expect(screen.getByRole("status")).toHaveTextContent("関電の案件一覧を読み込めませんでした。");
});

it("住所で検索し、案件を開いたときだけ詳細と写メを読み込む", async () => {
  vi.spyOn(HTMLDialogElement.prototype, "showModal").mockImplementation(function (this: HTMLDialogElement) {
    this.open = true;
  });
  vi.spyOn(HTMLDialogElement.prototype, "close").mockImplementation(function (this: HTMLDialogElement) {
    this.open = false;
  });
  vi.mocked(loadCaseDetail).mockResolvedValue({
    detail: { customer_name: "山田 太郎", note: "確認済み" } as CaseDetail,
    payments: [{ pd_row_no: "26064-0001", statement_month: "2026-11", amount: -12000, source_file: null }],
    photos: [{ url: "https://example.test/signed", filename: "1527681_1.jpg", jpeg: true }],
  });
  const props = { list, years: [2026], currentYear: 2026, tab: "エントリー待ち" as const, search: "" };
  const { rerender } = render(<KandenCases {...props} entryAllowed />);
  expect(screen.getByRole("link", { name: "エントリー待ち 1 至急 1" })).toHaveAttribute("aria-current", "page");
  expect(screen.getByRole("link", { name: "キャンセル 3" })).toHaveAttribute("href", `/leaf/kanden?years=2026&tab=${encodeURIComponent("キャンセル")}`);
  expect(screen.getByRole("link", { name: "完了 2" })).toHaveAttribute("href", `/leaf/kanden?years=2026&tab=${encodeURIComponent("完了")}`);
  expect(screen.getByRole("cell", { name: "至急SW 1月" })).toBeInTheDocument();
  const search = screen.getByPlaceholderText("管理番号・お客様名・カナ・住所・理由");
  vi.mocked(loadCaseList).mockResolvedValueOnce({ ...list, rows: [], total: 0, withPhotos: 0 }).mockResolvedValueOnce(list);
  fireEvent.change(search, { target: { value: "京都" } });
  expect(screen.getByRole("cell", { name: "山田 太郎" })).toBeInTheDocument();
  expect(await screen.findByText("該当する案件はありません。")).toBeInTheDocument();
  expect(loadCaseList).toHaveBeenLastCalledWith([2026], "エントリー待ち", expect.objectContaining({ search: "京都", page: 1 }), false);
  fireEvent.change(search, { target: { value: "大阪市" } });
  expect(loadCaseDetail).not.toHaveBeenCalled();

  fireEvent.click(await screen.findByRole("cell", { name: "山田 太郎" }));
  const dialog = await screen.findByRole("dialog", { name: "1527681 山田 太郎" });
  expect(loadCaseDetail).toHaveBeenCalledExactlyOnceWith("order");
  expect(await within(dialog).findByText("確認済み")).toBeInTheDocument();
  expect(within(dialog).getByRole("link", { name: "入力画面へ" })).toHaveAttribute("href", "/leaf/kanden/entry?order=order");
  expect(within(dialog).getByText(/2026-11.*戻入.*-12,000 円/)).toBeInTheDocument();
  fireEvent.click(within(dialog).getByRole("button", { name: "写メ 1 を拡大" }));
  expect(within(dialog).getByRole("img", { name: "写メ 1" })).toHaveAttribute("loading", "lazy");
  expect(within(dialog).getByRole("button", { name: "画像を保存" })).toBeEnabled();
  rerender(<KandenCases {...props} />);
  expect(within(dialog).queryByRole("link", { name: "入力画面へ" })).not.toBeInTheDocument();
});

it("キャンセルタブでは理由を既定で表示し、ページ外の理由と理由なしを複数選択できる", async () => {
  const reason = "郵送前キャンセル（入金なし）";
  const otherReason = "戻入あり";
  const cancelled: CaseList = {
    ...list, options: { cancel_reason: ["", reason, otherReason] },
    rows: [{ ...list.rows[0], cancel_reason: reason }],
  };
  vi.mocked(loadCaseList).mockResolvedValueOnce({ ...cancelled, total: 2, options: null });
  render(<KandenCases list={cancelled} years={[2026]} currentYear={2026} tab="キャンセル" search="" />);
  expect(screen.getByRole("cell", { name: reason })).toBeInTheDocument();
  const filter = screen.getByRole("button", { name: "理由" });
  fireEvent.click(filter);
  const dialog = within(screen.getByRole("dialog", { name: "理由" }));
  fireEvent.click(dialog.getByRole("checkbox", { name: otherReason }));
  fireEvent.click(dialog.getByRole("checkbox", { name: "（なし）" }));
  fireEvent.click(dialog.getByRole("button", { name: "OK" }));
  expect(await within(screen.getByText("件数").parentElement!).findByText("2 件")).toBeInTheDocument();
  expect(loadCaseList).toHaveBeenLastCalledWith([2026], "キャンセル",
    expect.objectContaining({ filters: { cancel_reason: ["", otherReason] }, page: 1 }), false);
  fireEvent.click(filter);
  expect(screen.getByRole("checkbox", { name: otherReason })).toBeChecked();
  expect(screen.getByRole("checkbox", { name: reason })).not.toBeChecked();
});

it("エントリー待ちタブでは表示を切り替えて要確認の理由を選べる", () => {
  const reason = "要確認（明細が PDF の月）";
  render(<KandenCases list={{ ...list, options: { cancel_reason: [reason] } }}
    years={[2026]} currentYear={2026} tab="エントリー待ち" search="" />);
  expect(screen.queryByRole("button", { name: "理由" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("checkbox", { name: "理由列を表示" }));
  fireEvent.click(screen.getByRole("button", { name: "理由" }));
  expect(screen.getByRole("checkbox", { name: reason })).toBeInTheDocument();
});

it("共通の順に8つのタブを表示し、全権管理者に鍵のボタンを出す", () => {
  const props = { list, years: [2026], currentYear: 2026, tab: "差し戻し" as const, search: "" };
  const { rerender } = render(<KandenCases {...props} />);
  const tabs = within(screen.getByLabelText("関電の案件一覧")).getAllByRole("link");
  expect(tabs.map(tab => tab.textContent?.trim().replace(/\s.*$/, ""))).toEqual([
    "諸元待ち", "エントリー待ち", "申込書待ち", "郵送待ち", "入金待ち", "完了", "キャンセル", "差し戻し",
  ]);
  expect(screen.queryByRole("link", { name: /フォーム受付/ })).not.toBeInTheDocument();
  expect(screen.getByRole("checkbox", { name: "理由列を表示" })).toBeChecked();
  expect(screen.queryByRole("button", { name: /画像保存のパスワード/ })).not.toBeInTheDocument();
  rerender(<KandenCases {...props} settingsAllowed />);
  const lock = screen.getByRole("button", { name: "画像保存のパスワード（未設定）" });
  expect(lock).toHaveAttribute("title", "画像保存のパスワード（未設定）");
  expect(lock.querySelector("svg")).toBeInTheDocument();
  fireEvent.click(lock);
  expect(screen.getByRole("dialog", { name: "画像保存のパスワードを設定" })).toBeInTheDocument();
  rerender(<KandenCases {...props} settingsAllowed passwordConfigured />);
  expect(screen.getByRole("button", { name: "画像保存のパスワード（設定済み）" })).toBeInTheDocument();
});

it("年度を複数選ぶと新しい年度順のURLへ進み、すべて解除すると今年度に戻る", () => {
  const props = { list, currentYear: 2026, tab: "エントリー待ち", search: "京都" } as const;
  const { rerender } = render(<KandenCases {...props} years={[2026]} />);
  const picker = screen.getByRole("button", { name: "受注した年度" });
  fireEvent.click(picker);
  const dialog = within(screen.getByRole("dialog", { name: "受注した年度" }));
  expect(dialog.getByRole("checkbox", { name: "2026年度" })).toBeChecked();
  fireEvent.click(dialog.getByRole("checkbox", { name: "2025年度" }));
  fireEvent.click(dialog.getByRole("button", { name: "OK" }));
  const suffix = "&tab=" + encodeURIComponent(props.tab) + "&q=" + encodeURIComponent(props.search);
  expect(push).toHaveBeenLastCalledWith("/leaf/kanden?years=2026,2025" + suffix);

  rerender(<KandenCases {...props} years={[2026, 2025]} />);
  fireEvent.click(picker);
  const reopened = within(screen.getByRole("dialog", { name: "受注した年度" }));
  fireEvent.click(reopened.getByRole("button", { name: "すべて解除" }));
  expect(reopened.getByRole("button", { name: "すべて選択" })).toBeInTheDocument();
  fireEvent.click(reopened.getByRole("button", { name: "OK" }));
  expect(push).toHaveBeenLastCalledWith("/leaf/kanden?years=2026" + suffix);
});

it("古い年度URLの選択を表示し、2つの数字の箱と横並びの理由スイッチを出す", () => {
  const query = new URLSearchParams("year=2025");
  const years = caseYearsFromQuery(query.get("years"), query.get("year"), 2026);
  render(<KandenCases list={{ ...list, total: 146, withPhotos: 113 }} years={years}
    currentYear={2026} tab="エントリー待ち" search="" />);
  expect(screen.getByRole("button", { name: "受注した年度" })).toHaveTextContent("2025年度");
  const totalBox = screen.getByText("件数").parentElement!;
  const photoBox = screen.getByText("写メあり").parentElement!;
  expect(totalBox).toHaveClass(styles.statBox);
  expect(photoBox).toHaveClass(styles.statBox);
  expect(within(totalBox).getByText("146 件")).toBeInTheDocument();
  expect(within(photoBox).getByText("113 件")).toBeInTheDocument();
  const checkbox = screen.getByRole("checkbox", { name: "理由列を表示" });
  expect(checkbox.closest("label")).toHaveClass(styles.reasonToggle);
  expect(checkbox.nextElementSibling).toHaveTextContent("理由列を表示");
});
