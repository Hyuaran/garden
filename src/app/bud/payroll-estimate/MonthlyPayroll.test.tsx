import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import MonthlyPayroll from "./MonthlyPayroll";

vi.mock("next/navigation", () => ({
  usePathname: () => "/bud/payroll-estimate",
  useSearchParams: () => new URLSearchParams(),
}));

afterEach(() => vi.unstubAllGlobals());

it("確認事項の表と画面上部の警告を出し、取り込み直すと出発点と計算を押せる", async () => {
  const month = "2026-11-01";
  const data = {
    month, months: [month], manager: true, results: [], startingPointsReady: true,
    latest: { file_name: "管理表.xlsm", imported_at: month, attempt: 1, importer_name: "試験", warnings: [] },
    current: {
      attendance_at: month, attendance_warnings: [],
      attendance_issues: [{
        employee_id: "1", name: "試験 花子", date: "2026-11-19",
        shift: "13:30-", clockIn: "13:30", clockOut: "21:00", reason: "シフトの終わりが空欄",
      }],
      attendance_notices: [{ employee_id: "2", name: "試験 太郎", date: "2026-11-20", hours: 1.5 }],
    },
  };
  const fetcher = vi.fn(async (_url: string, options?: RequestInit) => {
    if (options?.method === "POST") {
      data.current.attendance_issues = [];
      return Response.json({ ok: true });
    }
    return Response.json(data);
  });
  vi.stubGlobal("fetch", fetcher);
  render(<MonthlyPayroll select={() => {}} />);

  const row = (await screen.findByText("シフトの終わりが空欄")).closest("tr")!;
  expect(within(row).getAllByRole("cell").map(cell => cell.textContent))
    .toEqual(["試験 花子", "11/19", "13:30-", "13:30", "21:00", "シフトの終わりが空欄"]);
  expect(within(row).getAllByRole("cell")[1]).toHaveClass("garden-cell-fixed");
  expect(screen.getByRole("alert")).toHaveTextContent("勤怠に確認が必要なところが 1 件あります。");
  expect(screen.getByText(/有休手当は給与に手で足してください/)).toHaveTextContent("11/20（1.5時間）");
  expect(screen.getByRole("button", { name: "出発点を見る" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "計算する" })).toBeDisabled();

  fireEvent.click(screen.getByRole("button", { name: "勤怠を取り込む" }));
  await screen.findByText("勤怠の照らし合わせ：確認が必要なところはありません");
  expect(fetcher).toHaveBeenCalledTimes(3);
  expect(screen.getByRole("button", { name: "出発点を見る" })).toBeEnabled();
  expect(screen.getByRole("button", { name: "計算する" })).toBeEnabled();
});
