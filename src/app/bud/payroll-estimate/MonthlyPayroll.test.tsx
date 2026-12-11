import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import MonthlyPayroll from "./MonthlyPayroll";
import PayrollEstimate from "./PayrollEstimate";
import { renderWithInitialUrl } from "@/lib/ui/initial-url.test-helper";

vi.mock("next/navigation", () => ({
  usePathname: () => "/bud/payroll-estimate",
  useSearchParams: () => new URLSearchParams(),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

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

const month = "2026-11-01";
const calculatedAt = "2026-12-11T08:40:00Z";
const result = { employee_id: "EMP-1", values: { name: "試験 太郎", wage: 1500, points: 12.3, marks: [] } };
const monthly = { month, months: [month], manager: true, results: [result] };

it("読み込み中は表示を1か所に置き、未計算の月は手順だけを出す", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json(monthly)));
  render(<MonthlyPayroll select={() => {}} />);
  expect(screen.getAllByRole("status")).toHaveLength(1);
  expect(screen.queryByRole("table")).toBeNull();
  await screen.findByRole("button", { name: "計算する" });
  expect(screen.queryByRole("table")).toBeNull();
  expect(screen.queryByText("給与計算の結果がありません。")).toBeNull();
  expect(screen.getByRole("button", { name: "管理表をアップロード" })).toBeVisible();
});

it.each([false, true])("計算済みの月に結果を出し、再計算の要否で手順を開閉する（再計算 %s）", async needs_calculation => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({
    ...monthly, current: { calculated_at: calculatedAt, needs_calculation },
  })));
  render(<MonthlyPayroll select={() => {}} />);
  expect(await screen.findByRole("cell", { name: result.values.name })).toBeVisible();
  if (needs_calculation) {
    expect(screen.getByText(/計算し直してください/)).toBeVisible();
    expect(screen.getByRole("button", { name: "計算する" })).toBeVisible();
  } else {
    expect(screen.queryByRole("button", { name: "計算する" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "開く" }));
    expect(screen.getByRole("button", { name: "計算する" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "たたむ" }));
    expect(screen.queryByRole("button", { name: "計算する" })).toBeNull();
    expect(screen.getByRole("table")).toBeVisible();
  }
});

it("過去の給与計算タブで年月を選ぶと、その月の結果を一覧の下に表示する", async () => {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (!url.includes("history=1")) return Response.json(monthly);
    const history = [{ month, headcount: 1, points: 12.3, wage: 1500, calculated_at: calculatedAt }];
    return Response.json(url.includes("month=")
      ? { history, month, manager: true, calculated_at: calculatedAt, results: [result] }
      : { history, month: null, manager: true, results: [] });
  }));
  window.history.replaceState(null, "", "/bud/payroll-estimate");
  renderWithInitialUrl(<PayrollEstimate />);
  await screen.findByRole("button", { name: "計算する" });
  expect(screen.getAllByRole("tab").map(tab => tab.textContent))
    .toEqual(["給与計算", "過去の給与計算", "管理表の試算", "人事制度"]);
  fireEvent.click(screen.getByRole("tab", { name: "過去の給与計算" }));
  const cell = await screen.findByRole("cell", { name: "2026年11月" });
  expect(screen.getAllByRole("table")).toHaveLength(1);
  expect(within(cell.closest("tr")!).getByRole("cell", { name: "1,500円" })).toBeVisible();
  fireEvent.click(cell);
  expect(await screen.findByRole("heading", { name: "2026年11月の給与計算結果" })).toBeVisible();
  const [, details] = screen.getAllByRole("table");
  expect(within(details).getByRole("columnheader", { name: /トス効率/ })).toBeVisible();
  expect(within(details).getByRole("cell", { name: result.values.name })).toBeVisible();
});
