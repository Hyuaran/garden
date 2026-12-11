import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { InitialUrlView } from "@/lib/ui/InitialUrlView";
import BankAccounts from "./BankAccounts";

const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", async importOriginal => ({
  ...await importOriginal<typeof import("next/navigation")>(),
  useRouter: () => ({ push }),
}));

const accounts = [{ id: "paypay", name: "PayPay銀行" }, { id: "mizuho", name: "みずほ銀行" }];
const rows = [
  { id: "m", accountId: "mizuho", date: "2026-12-11", bank: "みずほ銀行", direction: "入金", name: "ペイジェント", detail: "売上（クレカ・コンビニ）", amount: 342784, sentAt: "2026-12-11T08:49:12Z" },
  { id: "p", accountId: "paypay", date: "2026-12-10", bank: "PayPay銀行", direction: "支払", name: "税金等", detail: "原価（NTT）", amount: 375402, sentAt: null },
];

function openJisha(visible: boolean) {
  return render(<InitialUrlView search="tab=jisha"><BankAccounts initialJishaVisible={visible} /></InitialUrlView>);
}

afterEach(() => {
  vi.unstubAllGlobals();
  push.mockClear();
});

describe("自社キャリアの入出金タブ", () => {
  it("直リンクで読み込み表示を出し、通知時刻・未通知・口座明細リンクを表示する", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ accounts, rows })));
    openJisha(true);
    const panel = screen.getByRole("tabpanel");
    expect(screen.getByRole("tab", { name: "自社キャリアの入出金" })).toHaveAttribute("aria-selected", "true");
    expect(within(panel).getByRole("status")).toHaveTextContent("読み込んでいます");
    expect(within(panel).queryByRole("table")).not.toBeInTheDocument();
    const table = await within(panel).findByRole("table");
    const [, newest, older] = within(table).getAllByRole("row");
    expect(newest).toHaveTextContent("342,784");
    expect(newest).toHaveTextContent("2026-12-11 17:49:12");
    expect(older).toHaveTextContent("─");
    expect(within(newest).getByRole("link")).toHaveAttribute("href", "/bud/bank/accounts/mizuho");
    fireEvent.click(older);
    expect(push).toHaveBeenCalledWith("/bud/bank/accounts/paypay");
    fireEvent.click(within(table).getByRole("button", { name: /日付を昇順に並べ替える/ }));
    expect(within(table).getAllByRole("row")[1]).toHaveTextContent("2026/12/10");
  });

  it("期間・銀行を選ぶと条件付きで読み直し、該当なしの文を出す", async () => {
    const fetcher = vi.fn(async (url: string) => Response.json({ accounts, rows: url.includes("account=paypay") ? [] : rows }));
    vi.stubGlobal("fetch", fetcher);
    openJisha(true);
    fireEvent.click(await screen.findByRole("button", { name: "期間" }));
    fireEvent.click(screen.getByRole("radio", { name: "先月" }));
    fireEvent.click(screen.getByRole("button", { name: "OK" }));
    fireEvent.click(await screen.findByRole("button", { name: "銀行" }));
    fireEvent.click(screen.getByRole("radio", { name: "PayPay銀行" }));
    fireEvent.click(screen.getByRole("button", { name: "OK" }));
    expect(await screen.findByText("この期間の自社キャリア事業の入出金はありません。")).toBeInTheDocument();
    expect(screen.getByText("件数 0 件")).toBeInTheDocument();
    expect(fetcher).toHaveBeenLastCalledWith("/api/bud/mf-accounts/jisha?period=last&account=paypay", expect.anything());
  });

  it("CR の銀行が見えない人には直リンクでもタブを表示しない", () => {
    const fetcher = vi.fn(() => new Promise(() => {}));
    vi.stubGlobal("fetch", fetcher);
    openJisha(false);
    expect(screen.queryByRole("tab", { name: "自社キャリアの入出金" })).not.toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "口座残高" })).toHaveAttribute("aria-selected", "true");
    expect(fetcher.mock.calls).not.toContainEqual([expect.stringContaining("/jisha"), expect.anything()]);
  });
});
