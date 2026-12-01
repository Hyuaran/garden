
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { InitialUrlView } from "@/lib/ui/InitialUrlView";
import type { MonthlyBalances } from "@/lib/bud/mf/monthly";
import BankAccounts from "./BankAccounts";
import BalanceTrend from "./BalanceTrend";

vi.mock("react-chartjs-2", () => ({ Chart: () => <canvas /> }));
const balances: MonthlyBalances = {
  accounts: [{ mf_account_id: "a", name: "京都銀行｜HR" }, { mf_account_id: "b", name: "みずほ銀行｜CR" }],
  axes: [
    { axis: "corp", key: "HR", sort_order: 0 }, { axis: "corp", key: "CR", sort_order: 1 },
    { axis: "bank", key: "京都銀行", sort_order: 0 }, { axis: "bank", key: "みずほ銀行", sort_order: 1 },
  ],
  rows: [
    { closing_date: "2026-07-15", mf_account_id: "a", balance: null },
    { closing_date: "2026-07-15", mf_account_id: "b", balance: 150 },
    { closing_date: "2026-08-15", mf_account_id: "a", balance: 120 },
    { closing_date: "2026-08-15", mf_account_id: "b", balance: 100 },
  ],
};

it("shows missing records, partial totals and previous-month differences in newest-first order", () => {
  render(<BalanceTrend data={balances} />);
  const [, august, july] = screen.getAllByRole("row");
  expect(august).toHaveTextContent("2026年8月15日");
  expect(august).toHaveTextContent("↑ +70 円※");
  expect(july).toHaveTextContent("150 円※");
  expect(within(july).getAllByText("—")).toHaveLength(2);
  expect(screen.getByText("京都銀行（ヒュアラン）は 2026年8月からの記録です。")).toBeInTheDocument();

  fireEvent.click(within(july).getAllByRole("cell")[0]);
  const detail = screen.getByRole("region", { name: "2026年7月15日の法人別・銀行別口座残高" });
  expect(within(detail).getByRole("columnheader", { name: "京都銀行" })).toBeInTheDocument();
  expect(within(detail).getByRole("rowheader", { name: "ヒュアラン" })).toBeInTheDocument();
  fireEvent.click(within(july).getByRole("button"));
  expect(detail).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole("radio", { name: "銀行別" }));
  expect(screen.getByRole("columnheader", { name: "京都銀行" })).toBeInTheDocument();
  expect(screen.queryByRole("columnheader", { name: "ヒュアラン" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("radio", { name: "法人別" }));
  expect(screen.getByRole("columnheader", { name: "ヒュアラン" })).toBeInTheDocument();
});

it("shows a loading table before data and the scheduled recording message for an empty history", () => {
  const { rerender } = render(<BalanceTrend data={null} />);
  expect(screen.getByRole("table")).toBeInTheDocument();
  expect(screen.queryByText(/まだ記録がありません/)).not.toBeInTheDocument();
  rerender(<BalanceTrend data={{ ...balances, rows: [] }} />);
  expect(screen.getByText("まだ記録がありません。毎月 16 日に前月 16 日〜15 日の分を記録します")).toBeInTheDocument();
});

it("keeps the bank tab as default and fetches the trend once on first open", async () => {
  const fetcher = vi.fn(async (url: string) => Response.json(url.endsWith("/monthly")
    ? balances : { accounts: [], transactions: [], employees: [], admin: true }));
  vi.stubGlobal("fetch", fetcher);
  try {
    render(<BankAccounts />);
    const [trend, bank, card] = screen.getAllByRole("tab");
    expect([trend.textContent, bank.textContent, card.textContent]).toEqual(["残高の推移", "口座残高", "カード利用"]);
    expect(bank).toHaveAttribute("aria-selected", "true");
    expect(fetcher.mock.calls.some(([url]) => url.endsWith("/monthly"))).toBe(false);
    fireEvent.click(trend);
    await screen.findByRole("columnheader", { name: "ヒュアラン" });
    expect(screen.queryByRole("button", { name: /並び替え|並べ替え|設定/ })).not.toBeInTheDocument();
    fireEvent.click(bank);
    fireEvent.click(trend);
    expect(fetcher.mock.calls.filter(([url]) => url.endsWith("/monthly"))).toHaveLength(1);
    const refresh = screen.getByRole("button", { name: "読み直す" });
    fireEvent.click(refresh);
    expect(fetcher.mock.calls.filter(([url]) => url.endsWith("/monthly"))).toHaveLength(2);
    expect(screen.getByRole("columnheader", { name: "ヒュアラン" })).toBeInTheDocument();
    await waitFor(() => expect(refresh).not.toBeDisabled());
  } finally {
    history.replaceState(null, "", "/");
    vi.unstubAllGlobals();
  }
});

it("opens the trend directly from its URL without fetching the bank or card data", async () => {
  const fetcher = vi.fn(async () => Response.json(balances));
  vi.stubGlobal("fetch", fetcher);
  try {
    render(<InitialUrlView search="?tab=trend"><BankAccounts /></InitialUrlView>);
    expect(screen.getByRole("tab", { name: "残高の推移" })).toHaveAttribute("aria-selected", "true");
    await screen.findByRole("columnheader", { name: "ヒュアラン" });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledWith("/api/bud/mf-accounts/monthly", expect.anything());
  } finally { vi.unstubAllGlobals(); }
});
