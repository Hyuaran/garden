import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import CallMetricsClient from "./CallMetricsClient";
import styles from "./call-metrics.module.css";

const response = { ok: true, from: "2026-08-01", to: "2026-08-12", listName: null, employeeName: null, lastImportedAt: "2026-08-12T03:34:00Z", metrics: [{ listName: "リストA", callCount: 10, effectiveCount: 7, effectiveRate: .7, tossCount: 3, orderCount: 2, acquiredCount: 1, callOrderRate: .2, callAcquiredRate: .1 }], employeeMetrics: [{ employeeName: "社員A", callCount: 10, effectiveCount: 7, effectiveRate: .7, tossCount: 3, orderCount: 2, acquiredCount: 1, callOrderRate: .2, callAcquiredRate: .1, prospectCount: 4, absentCount: 5, awayCount: 6, invalidCount: 7, workSeconds: 3600 }] };

const longResponse = {
  ...response,
  metrics: Array.from({ length: 16 }, (_, index) => ({
    ...response.metrics[0],
    listName: `リスト${index + 1}`,
  })),
  employeeMetrics: Array.from({ length: 16 }, (_, index) => ({
    ...response.employeeMetrics[0],
    employeeName: `社員${index + 1}`,
  })),
};

describe("CallMetricsClient", () => {
  it("waits while busy, prevents another request, and reloads after completion", async () => {
    let status = "running";
    const fetchMock = vi.fn(async (url: string) => ({ ok: true, json: async () =>
      url.includes("sync-request?") ? { status } : url.endsWith("sync-request") ? { id: "request-1" } : response }));
    vi.stubGlobal("fetch", fetchMock);
    render(<CallMetricsClient />);
    const button = await screen.findByRole("button", { name: "最新のコール履歴を取り直す" });
    vi.useFakeTimers();
    try {
      await act(async () => { fireEvent.click(button); });
      expect(button).toBeDisabled();
      fireEvent.click(button);
      await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
      expect(button).toBeDisabled();
      status = "done";
      await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
      expect(button).not.toBeDisabled();
      expect(fetchMock.mock.calls.filter(([url]) => url.endsWith("sync-request"))).toHaveLength(1);
      expect(fetchMock.mock.calls.filter(([url]) => url.startsWith("/api/system/call-metrics?"))).toHaveLength(2);
      const count = fetchMock.mock.calls.length;
      await act(async () => { await vi.advanceTimersByTimeAsync(9000); });
      expect(fetchMock).toHaveBeenCalledTimes(count);
    } finally { vi.useRealTimers(); }
  });

  it.each(["failed", "timeout", "503"])("shows %s above the controls and releases busy", async outcome => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => ({
      ok: !(outcome === "503" && url.endsWith("sync-request")),
      json: async () => url.includes("sync-request?") ? { status: outcome === "failed" ? "failed" : "running" }
        : url.endsWith("sync-request") ? { id: "request-1", error: "ホスト PC の係が止まっています。" } : response,
    })));
    render(<CallMetricsClient />);
    const button = await screen.findByRole("button", { name: "最新のコール履歴を取り直す" });
    vi.useFakeTimers();
    try {
      await act(async () => { fireEvent.click(button); });
      await act(async () => { await vi.advanceTimersByTimeAsync(outcome === "timeout" ? 180_000 : 3000); });
      const alert = screen.getByRole("alert");
      expect(alert.textContent).toContain(outcome === "timeout" ? "時間切れ" : outcome === "failed" ? "更新に失敗" : "係が止まっています");
      expect(alert.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(button).not.toBeDisabled();
    } finally { vi.useRealTimers(); }
  });

  beforeEach(() => {
    window.history.replaceState(null, "", "/system/call-metrics");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => response }));
  });
  it("renders the portal and switches across all four tabs", async () => {
    render(<CallMetricsClient />);
    expect(await screen.findByText("社員A")).toBeInTheDocument();
    const breadcrumb = screen.getByRole("navigation", { name: "現在地" });
    expect(within(breadcrumb).getByRole("link", { name: "System" })).toHaveAttribute("href", "/system");
    expect(within(breadcrumb).getByText("テレマ コール集計")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "テレマ コール集計" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "ログアウト" })).not.toBeInTheDocument();
    expect(screen.getAllByRole("tab")).toHaveLength(4); // 2026-10-15 WEBインバウンド（対応と結果）を追加
    expect(screen.getByTestId("call-metrics-page-shell")).toHaveClass(styles.pageShell);
    expect(screen.getByText(/^対象期間:/)).toHaveClass(styles.period);
    expect(screen.getByLabelText("対象期間の集計サマリー")).toHaveClass(styles.summaryBand);
    expect(screen.getByLabelText("対象期間の集計サマリー")).toHaveTextContent("平均コール数: 10.0");
    expect(screen.getByLabelText("対象期間の集計サマリー")).toHaveTextContent("有効率: 70.0%");
    expect(screen.getByLabelText("対象期間の集計サマリー")).toHaveTextContent("受注率: 14.3%（受注数 1件）／前確OK率: 200.0%（前確OK数 2件）"); // 受注率＝受注÷有効（1/7）・前確OK率＝前確OK÷受注（2/1）
    expect(screen.getByRole("columnheader", { name: "トス数" })).toBeInTheDocument();
    expect(screen.getByText("社員A").closest("table")?.parentElement).toHaveClass(styles.tableWrap);
    expect(screen.queryByRole("columnheader", { name: "シフト" })).not.toBeInTheDocument();
    const employeeCells = within(screen.getByText("社員A").closest("tr")!).getAllByRole("cell");
    const employeeHeaders = within(screen.getByText("社員A").closest("table")!).getAllByRole("columnheader");
    expect(employeeHeaders.map((cell) => cell.textContent)).toEqual(["テレマ", "WEBインバウンド（ランディングページ）", "社員名", "稼働時間", "通話時間", "コール数", "コール数/h", "有効数", "有効率", "トス数", "トス率", "受注数", "前確OK数", "見込", "担不", "留守", "無効", "WEB応答", "WEB発信", "WEB通話時間", "WEB申込み"]);
    expect(employeeCells.map((cell) => cell.textContent)).toEqual(["社員A", "1:00:00", "-", "10", "10", "7", "70.0%", "3", "30.0%", "1", "2", "4", "5", "6", "7", "-", "-", "-", "-"]);
    expect(screen.queryByText("時間ごとコール")).not.toBeInTheDocument();
    expect(screen.getByText("コール履歴最終更新：2026/08/12(水) 12:34")).toBeInTheDocument();
    expect(screen.queryByText(/現在は直近取込分のみ/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "リストごと" }));
    expect(screen.getByText("リストA")).toBeInTheDocument();
    expect(screen.getAllByText("未取得")).toHaveLength(3);
    expect(screen.queryByRole("columnheader", { name: "シフト" })).not.toBeInTheDocument();
    expect(within(screen.getByText("リストA").closest("table")!).getAllByRole("columnheader").map((cell) => cell.textContent)).toEqual(["リスト名", "コール数", "有効数", "有効率", "トス数", "トス率", "受注数", "受注率", "前確OK数", "前確OK率", "リスト数", "回転数", "リスト受注率"]);
    fireEvent.click(screen.getByRole("tab", { name: "定義方法" }));
    expect(screen.getByText("架電回数")).toBeInTheDocument();
    expect(screen.getByText("コール数/h")).toBeInTheDocument();
    expect(screen.getByText("会話できたコール。留守・無効・空白（無効扱い）を除きます。")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "結果フラグの扱い（分類ルール）" })).toBeInTheDocument();
    // 集計の定義／休憩時間／フラグ名の対応／結果フラグの扱い／通話時間とWEBインバウンド／WEBインバウンドの対応と結果 の6表
    expect(screen.getAllByRole("table")).toHaveLength(6);
    expect(screen.getByRole("heading", { name: "休憩時間割" })).toBeInTheDocument();
    expect(screen.getByText(/^※ 休憩の時間帯が変わったときは/)).toBeInTheDocument();
    expect(screen.queryByText(/^★/)).not.toBeInTheDocument();
    expect(screen.getAllByRole("table")[0].parentElement).toHaveClass(styles.definitionTable, styles.definitionFit);
    expect(screen.queryByText(/result_flag 診断/)).not.toBeInTheDocument();
    expect(screen.queryByText("件数")).not.toBeInTheDocument();
    expect(screen.queryByText("想定内")).not.toBeInTheDocument();
    expect(screen.queryByText("空")).not.toBeInTheDocument();
    expect(screen.getByText("リストで絞り込んだ場合、稼働時間はそのリストを架電していた時間の幅になります。")).toBeInTheDocument();
    expect(screen.getByText("※ 従来のExcel集計表は休憩を引いていないため、こちらの方が短く出ます。")).toBeInTheDocument();
  });
  it("uses the complete column span for empty employee and list tables", async () => {
    vi.mocked(fetch).mockResolvedValueOnce({ ok: true, json: async () => ({ ...response, metrics: [], employeeMetrics: [] }) } as Response);
    render(<CallMetricsClient />);
    const employeeEmpty = await screen.findByText("対象データがありません");
    expect(employeeEmpty).toHaveAttribute("colspan", "19");
    fireEvent.click(screen.getByRole("tab", { name: "リストごと" }));
    expect(screen.getByText("対象データがありません")).toHaveAttribute("colspan", "13");
  });
  it("shows safe zero-work values and dims only the three selected zero counts", async () => {
    const zero = { ...response.employeeMetrics[0], callCount: 0, tossCount: 0, acquiredCount: 0, orderCount: 0, prospectCount: 0, absentCount: 0, awayCount: 0, invalidCount: 0, workSeconds: 0, employeeName: "社員ゼロ" };
    vi.mocked(fetch).mockResolvedValueOnce({ ok: true, json: async () => ({ ...response, metrics: [], employeeMetrics: [zero] }) } as Response);
    render(<CallMetricsClient />);
    const cells = within((await screen.findByText("社員ゼロ")).closest("tr")!).getAllByRole("cell");
    expect(cells[1]).toHaveTextContent("0:00:00");
    expect(cells[4]).toHaveTextContent("-");
    expect(cells[8]).toHaveTextContent("0.0%");
    expect(cells[7]).toHaveClass(styles.zeroValue);
    expect(cells[9]).toHaveClass(styles.zeroValue);
    expect(cells[10]).toHaveClass(styles.zeroValue);
    expect(cells[11]).not.toHaveClass(styles.zeroValue);
  });
  it("rounds calls per work hour to an integer", async () => {
    const rows = [
      { ...response.employeeMetrics[0], employeeName: "切上", callCount: 21, workSeconds: 7200 },
      { ...response.employeeMetrics[0], employeeName: "切下", callCount: 52, workSeconds: 18000 },
    ];
    vi.mocked(fetch).mockResolvedValueOnce({ ok: true, json: async () => ({ ...response, employeeMetrics: rows }) } as Response);
    render(<CallMetricsClient />);
    expect(within((await screen.findByText("切上")).closest("tr")!).getAllByRole("cell")[4]).toHaveTextContent("11");
    expect(within(screen.getByText("切下").closest("tr")!).getAllByRole("cell")[4]).toHaveTextContent("10");
  });
  it("keeps long content inside the page background shell on every tab", async () => {
    vi.mocked(fetch).mockResolvedValueOnce({ ok: true, json: async () => longResponse } as Response);
    render(<CallMetricsClient />);
    const shell = screen.getByTestId("call-metrics-page-shell");
    expect(shell).toContainElement(await screen.findByText("社員16"));
    fireEvent.click(screen.getByRole("tab", { name: "リストごと" }));
    expect(shell).toContainElement(screen.getByText("リスト16"));
    fireEvent.click(screen.getByRole("tab", { name: "定義方法" }));
    expect(shell).toContainElement(screen.getByRole("heading", { name: "結果フラグの扱い（分類ルール）" }));
  });
  it("requests selected dates with list and employee cross-filters", async () => {
    render(<CallMetricsClient />); await screen.findByText("社員A");
    fireEvent.change(screen.getByLabelText("開始日"), { target: { value: "2026-08-01" } });
    fireEvent.change(screen.getByLabelText("終了日"), { target: { value: "2026-08-12" } });
    fireEvent.change(screen.getByLabelText("リスト名"), { target: { value: "リストA" } });
    fireEvent.change(screen.getByLabelText("従業員名"), { target: { value: "社員A" } });
    fireEvent.click(screen.getByRole("button", { name: "再集計" }));
    await waitFor(() => expect(fetch).toHaveBeenLastCalledWith(expect.stringContaining("listName=%E3%83%AA%E3%82%B9%E3%83%88A"), { cache: "no-store" }));
    expect(fetch).toHaveBeenLastCalledWith(expect.stringContaining("employeeName=%E7%A4%BE%E5%93%A1A"), { cache: "no-store" });
  });
});

it("WEB実績が全部0なら4つとも省き、申込みだけあれば0も表示する。小計は変えない", async () => {
  const rows = [
    { ...response.employeeMetrics[0], employeeName: "実績なし", talkSecondsOther: 6727, lpAnswered: 0, lpOutbound: 0, lpTalkSeconds: 0, lpApplications: 0 },
    { ...response.employeeMetrics[0], employeeName: "申込みあり", callCount: 0, talkSecondsOther: 6727, lpAnswered: 0, lpOutbound: 0, lpTalkSeconds: 0, lpApplications: 1 },
  ];
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ...response, employeeMetrics: rows, lp: { notes: [], businesses: [{ bizCode: "b", bizName: "小計確認", applications: 0 }] } }) }));
  render(<CallMetricsClient/>);
  const empty = (await screen.findByText("実績なし")).closest("tr")!;
  const active = screen.getByText("申込みあり").closest("tr")!;
  expect(within(empty).getAllByRole("cell").slice(-4).map(cell => cell.textContent)).toEqual(["-", "-", "-", "-"]);
  const activeCells = within(active).getAllByRole("cell");
  expect(activeCells[2].textContent).toBe("-");
  expect(activeCells.slice(-4).map(cell => cell.textContent)).toEqual(["0", "0", "0:00:00", "1"]);
  expect(activeCells.at(-1)).toHaveStyle({ fontWeight: "700" });
  const subtotal = screen.getByText("小計確認").closest("tr")!;
  expect(within(subtotal).getAllByRole("cell").at(-1)).toHaveTextContent("0");
  expect(within(subtotal).getAllByRole("cell").at(-1)).toHaveStyle({ fontWeight: "700" });
});
