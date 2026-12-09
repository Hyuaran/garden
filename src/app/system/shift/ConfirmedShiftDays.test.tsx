import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import ConfirmedShiftDays from "./ConfirmedShiftDays";
import ShiftChangeHistory from "./ShiftChangeHistory";
import { absenceRows, type NamedShiftChange } from "@/lib/shift/change";

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-09T04:00:00Z")); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it("今のシフトに合う勤務が無いときは別の時刻を選ばず、選ばずに押すと止める", () => {
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  render(<ConfirmedShiftDays confirmed endpoint="/x" mode="default" holidays={[]} onChange={() => {}}
    rows={[{ work_date: "2026-12-18", day_kind: "work", start_time: "12:00", end_time: "14:30", updated_at: "t" }]}
    defaults={[{ work_date: "2026-12-18", start_time: "10:30", end_time: "14:30" }]}
    options={[{ label: "在宅", start_time: "10:30", end_time: "14:30" }] as never} />);
  fireEvent.click(screen.getByRole("button", { name: /12\/18（.）のシフトを変更する/ }));
  expect(screen.getByRole("combobox", { name: "勤務時間" })).toHaveValue("");
  fireEvent.change(screen.getByRole("textbox", { name: "理由" }), { target: { value: "通院" } });
  fireEvent.click(screen.getByRole("button", { name: "変更する" }));
  expect(screen.getByText("勤務時間を選んでください。")).toBeInTheDocument();
  expect(fetcher).not.toHaveBeenCalled();
});

it("入力済みの欠勤を一覧に残す", () => {
  const row = {
    id: "a", employee_id: "E1", name: "山田 太郎", work_date: "2026-12-18",
    created_at: "2026-12-09T01:00:00Z", needs_absence: true,
    absence_checked_at: "2026-12-18T01:00:00Z", reason: "通院", status: "sent",
  } as NamedShiftChange;
  render(<ShiftChangeHistory rows={[row]} />);
  expect(screen.getByText(/山田 太郎.*12\/18（金）.*入力済み/)).toBeInTheDocument();
});

it("欠勤の入力が要る日は、同じ人・同じ日の最後の変更が休みのときだけ", () => {
  const row = (id: string, created_at: string, needs_absence: boolean, employee_id = "E1") =>
    ({ id, employee_id, name: "山田 太郎", work_date: "2026-12-18", created_at, needs_absence }) as NamedShiftChange;
  expect(absenceRows([row("a", "2026-12-09T01:00:00Z", true), row("b", "2026-12-09T02:00:00Z", false)])).toEqual([]);
  expect(absenceRows([row("a", "2026-12-09T01:00:00Z", false), row("b", "2026-12-09T02:00:00Z", true),
    row("c", "2026-12-09T01:00:00Z", true, "E2")]).map(r => r.id)).toEqual(["b", "c"]);
});
