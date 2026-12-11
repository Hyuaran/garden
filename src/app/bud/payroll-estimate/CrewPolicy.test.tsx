import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { calc, poster } from "@/lib/bud/crew-policy/seed.test-fixture";
import { renderWithInitialUrl } from "@/lib/ui/initial-url.test-helper";
import PayrollEstimate from "./PayrollEstimate";

const now = "2026-12-11";
const current = { id: "initial", label: "R8.12月度", effective_month: "2026-12-01",
  revised_on: now, reviser: "金", poster, calc, created_at: now };
const future = { ...current, id: "future", label: "R9.1月度", effective_month: "2027-01-01", poster: { ...poster, edition: "R9.1" } };
const existing = { id: "initial-wage", amount: 1231, note: "初版", effective_from: "2026-12-01", created_at: now };

function setup(canAdd: boolean, duplicate = false, startOnPolicy = true) {
  window.history.replaceState(null, "", "/bud/payroll-estimate" + (startOnPolicy ? "?tab=policy" : ""));
  const fetcher = vi.fn(async (url: string, options?: RequestInit) => {
    if (url === "/api/bud/payroll-monthly") return Response.json({ month: "2026-12-01", months: [], results: [] });
    if (url !== "/api/bud/crew-policy") return Response.json({ month: "2026-12", months: [], wages: {}, grid: null });
    if (options?.method === "POST") {
      if (duplicate) return Response.json({ error: "同じ適用日の基本時給が既に登録されています。" }, { status: 409 });
      return Response.json({ ...JSON.parse(String(options.body)), id: "saved", created_at: now }, { status: 201 });
    }
    return Response.json({ versions: [future, current], wages: [existing], today: now, canAdd });
  });
  vi.stubGlobal("fetch", fetcher);
  renderWithInitialUrl(<PayrollEstimate />);
  return fetcher;
}

afterEach(() => {
  window.history.replaceState(null, "", "/");
  vi.unstubAllGlobals();
});

it("switches tabs, defaults to the effective edition, and renders all nine grades and six ranks", async () => {
  const fetcher = setup(false, false, false);
  await screen.findByRole("combobox", { name: "実績月" });
  expect(screen.queryByRole("table")).toBeNull();
  expect(screen.getByRole("tab", { name: "給与計算" })).toHaveAttribute("aria-selected", "true");
  fireEvent.click(screen.getByRole("tab", { name: "人事制度" }));
  expect(window.location.search).toBe("?tab=policy");
  expect(screen.getByRole("tab", { name: "人事制度" })).toHaveAttribute("aria-selected", "true");
  const select = await screen.findByRole("combobox", { name: "版" });
  expect(select).toHaveValue("initial");
  const table = screen.getByRole("table", { name: poster.reviewTitle });
  expect(within(table).getAllByRole("rowheader").map(cell => cell.textContent)).toEqual(["SSSS", "SSS", "SS", "S", "A", "B", "C", "D", "E"]);
  for (const rank of calc.ranks) expect(within(table).getByRole("columnheader", { name: rank.label })).toBeInTheDocument();
  expect(within(table).getAllByText("現状維持")).toHaveLength(6);
  expect(screen.getByText(/給与支払日に在籍していた場合支給する/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "追加する" })).toBeNull();
  fireEvent.change(select, { target: { value: "future" } });
  expect(screen.getByText("R9.1", { exact: true })).toBeInTheDocument();
  const refresh = screen.getByRole("button", { name: "人事制度を読み直す" });
  fireEvent.click(refresh);
  await waitFor(() => expect(refresh).toBeEnabled());
  expect(fetcher.mock.calls.filter(([url]) => url === "/api/bud/crew-policy")).toHaveLength(2);
  expect(select).toHaveValue("future");
  fireEvent.click(screen.getByRole("tab", { name: "管理表の試算" }));
  expect(await screen.findByText("まだ計算結果がありません。")).toBeInTheDocument();
});

async function enterWage(date: string) {
  fireEvent.click(await screen.findByRole("button", { name: "追加する" }));
  const dialog = screen.getByRole("dialog");
  fireEvent.change(within(dialog).getByLabelText("いつから"), { target: { value: date } });
  fireEvent.change(within(dialog).getByLabelText("基本時給"), { target: { value: "1250" } });
  fireEvent.change(within(dialog).getByLabelText("メモ"), { target: { value: "最低賃金改定" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "保存" }));
}

it("allows a manager to add a wage and updates the startup difference", async () => {
  const fetcher = setup(true);
  await enterWage(now);
  expect(await screen.findByText("最低賃金改定")).toBeInTheDocument();
  expect(screen.getByText(/差額は 250円/)).toBeInTheDocument();
  expect(JSON.parse(String(fetcher.mock.calls[1][1]?.body))).toEqual({
    effective_from: now, amount: 1250, note: "最低賃金改定",
  });
});

it("shows a duplicate date at the top and keeps the draft available for correction", async () => {
  setup(true, true);
  await enterWage(existing.effective_from);
  expect(await screen.findByRole("alert")).toHaveTextContent("同じ適用日の基本時給が既に登録されています。");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  fireEvent.click(screen.getByRole("button", { name: "追加する" }));
  expect(within(screen.getByRole("dialog")).getByLabelText("基本時給")).toHaveValue(1250);
});
