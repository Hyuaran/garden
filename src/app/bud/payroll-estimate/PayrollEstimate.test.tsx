import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderWithInitialUrl } from "@/lib/ui/initial-url.test-helper";
import { afterEach, expect, it, vi } from "vitest";
import { calculatePayrollSheet } from "@/app/system/kanri/_lib/calc/payroll-sheet";
import type { PayrollSheetInput } from "@/app/system/kanri/_lib/calc/payroll-sheet";
import PayrollEstimate from "./PayrollEstimate";

vi.mock("next/navigation", () => ({
  usePathname: () => "/bud/payroll-estimate",
  useSearchParams: () => new URLSearchParams(),
}));

const person = "試算 花子";
const manualInputs = {
  hoursByTeamByDate: {}, openRateByTeamByProduct: {},
  payrollByPerson: { [person]: { nextStatus: "研修", hiringBonus: 4000 }, "別の人": { hiringBonus: 100 } },
};
const input = {
  yearMonth: "2026-11",
  aporanGrid: { ranking: [{ rank: 1, department: "営業", personName: person, status: "研修",
    wageLabel: 1400, totalPoints: 52, workHours: 100, displayEfficiency: 0.25 }] },
  jissekiGrid: { rows: [{ personName: person, workDays: 20, commuteDailyAllowance: 300 }] },
  manualInputs,
} as unknown as PayrollSheetInput;

function setup(canEdit: boolean) {
  const grid = calculatePayrollSheet(input);
  const fetcher = vi.fn(async (_url: string, options?: RequestInit) => Response.json(
    options?.method === "PATCH" ? { ok: true } : {
      month: input.yearMonth, months: [input.yearMonth], canEdit, canCalculate: canEdit, runId: "run-1", calculatedAt: null,
      grid, people: manualInputs.payrollByPerson, wages: {},
    },
  ));
  vi.stubGlobal("fetch", fetcher);
  window.history.replaceState(null, "", "/bud/payroll-estimate?tab=estimate");
  renderWithInitialUrl(<PayrollEstimate />);
  return fetcher;
}

afterEach(() => {
  window.history.replaceState(null, "", "/");
  vi.unstubAllGlobals();
});

it("shows all 27 stored values in the original order and sends only the edited person's changed field", async () => {
  const fetcher = setup(true);
  const row = (await screen.findByText(person)).closest("tr")!;
  expect(within(row).getAllByRole("cell").map(cell => cell.textContent)).toEqual([
    "1", "営業", person, "研修", "0.25", "1,400", "研修", "0", "1,400", "223", "52.0", "0.0", "52.0",
    "117,700", "22,300", "0.0", "0", "50,000", "50,000", "4,000", "0", "0", "244,000", "100.0", "20", "300", "6,000",
  ]);
  expect(within(row).queryByRole("spinbutton")).toBeNull();
  fireEvent.click(row);
  const dialog = screen.getByRole("dialog");
  expect(within(dialog).getAllByRole("spinbutton")).toHaveLength(6);
  fireEvent.change(within(dialog).getByLabelText("入社祝い金"), { target: { value: "4500" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "保存する" }));
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(3));
  expect(JSON.parse(fetcher.mock.calls[1][1]?.body as string)).toEqual({
    month: input.yearMonth, runId: "run-1", person, values: { hiringBonus: 4500 },
  });
  expect(fetcher.mock.calls[2][0]).toContain("?month=2026-11");
});

it("keeps rows read-only for users without write access", async () => {
  const fetcher = setup(false);
  const row = (await screen.findByText(person)).closest("tr")!;
  expect(row).not.toHaveAttribute("tabindex");
  fireEvent.click(row);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.queryByRole("button", { name: "計算する" })).toBeNull();
  expect(fetcher).toHaveBeenCalledTimes(1);
});
