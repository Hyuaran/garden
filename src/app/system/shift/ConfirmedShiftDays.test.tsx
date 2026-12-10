import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import ConfirmedShiftDays from "./ConfirmedShiftDays";
import ShiftChangeHistory from "./ShiftChangeHistory";
import { absenceRows, type NamedShiftChange } from "@/lib/shift/change";
import styles from "./shift-change.module.css";

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-09T04:00:00Z")); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it("今のシフトに合う勤務が無いときは別の時刻を選ばず、選ばずに押すと止める", () => {
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  render(<ConfirmedShiftDays confirmed endpoint="/x" mode="default" holidays={[]} onChange={() => {}}
    rows={[{ work_date: "2026-12-18", day_kind: "work", start_time: "12:00", end_time: "14:30", updated_at: "t" }]}
    defaults={[{ work_date: "2026-12-18", start_time: "10:30", end_time: "14:30" }]}
    options={[{ label: "在宅", start_time: "10:30", end_time: "14:30" }] as never} />);
  const day = screen.getByRole("button", { name: /12\/18（.）のシフトを変更する/ });
  expect(day).toHaveClass(styles.dayLeft);
  fireEvent.click(day);
  const dialog = within(screen.getByRole("dialog", { name: "12/18（金）のシフト変更" }));
  expect(dialog.getByText("現状のシフト：12:00〜14:30")).toBeInTheDocument();
  expect(screen.getByRole("combobox", { name: "勤務時間" })).toHaveValue("");
  fireEvent.change(screen.getByRole("textbox", { name: "理由" }), { target: { value: "通院" } });
  fireEvent.click(dialog.getByRole("button", { name: "変更を送信する" }));
  expect(screen.getByText("勤務時間を選んでください。")).toBeInTheDocument();
  expect(dialog.queryByText("リーダーへ事前に連絡しましたか？")).toBeNull();
  expect(fetcher).not.toHaveBeenCalled();
});

it.each([
  ["2026-12-01", true, "過ぎた日と、開始時刻を過ぎた当日は変更できません。"],
  ["2026-12-09", true, "過ぎた日と、開始時刻を過ぎた当日は変更できません。"],
  ["2026-12-20", false, "シフトが確定していない月は変更できません。"],
] as const)("変更できない日 %s の案内は小窓にだけ表示する", (date, confirmed, reason) => {
  const { container } = render(<ConfirmedShiftDays confirmed={confirmed} endpoint="/x" holidays={[]} onChange={() => {}}
    rows={[{ work_date: date, start_time: "12:00", end_time: "14:30", updated_at: "t" }]} />);
  const day = screen.getByRole("button", { name: /のシフトを変更する/ });
  expect(day.parentElement).toHaveClass(styles.unavailable);
  fireEvent.click(day);
  const dialog = screen.getByRole("dialog", { name: /のシフト変更$/ });
  expect(within(dialog).getByText("この日は変更できません。")).toBeInTheDocument();
  expect(within(dialog).getByText(reason)).toBeInTheDocument();
  expect(container.querySelector('[role="status"]')).toBeNull();
  expect(screen.getAllByText("この日は変更できません。")).toHaveLength(1);
  fireEvent.click(within(dialog).getByText("閉じる"));
  expect(screen.queryByText("この日は変更できません。")).toBeNull();
});

it.each([
  { status: "sent", message: "KING OF TIME に反映しました。" },
  { status: "failed", kot_error: "接続エラー", message: "送信しましたが、KING OF TIME に反映できませんでした。理由：接続エラー　リーダーに連絡してください。" },
  { status: "pending", resume: "18:30", message: "18時30分以降に KING OF TIME に反映します。" },
])("送信後は小窓に $status の結果を表示し、マスを更新する", async ({ status, kot_error, resume, message }) => {
  const before = { work_date: "2026-12-10", start_time: "12:00", end_time: "14:30", updated_at: "t" };
  const row = { ...before, day_kind: "rest", start_time: null, end_time: null, updated_at: "next" };
  const fetcher = vi.fn().mockResolvedValue({
    ok: true, json: async () => ({ row, status, kot_error, resume }),
  });
  vi.stubGlobal("fetch", fetcher);
  function Calendar() {
    const [days, setDays] = useState<React.ComponentProps<typeof ConfirmedShiftDays>["rows"]>([before]);
    return <ConfirmedShiftDays confirmed endpoint="/x" holidays={[]} rows={days} onChange={day => setDays([day])} />;
  }
  render(<Calendar />);
  const day = screen.getByRole("button", { name: /のシフトを変更する/ });
  fireEvent.click(day);
  const dialog = within(screen.getByRole("dialog", { name: "12/10（木）のシフト変更" }));
  fireEvent.click(dialog.getByRole("radio", { name: "休み" }));
  fireEvent.change(dialog.getByRole("textbox", { name: "理由" }), { target: { value: "通院" } });
  fireEvent.click(dialog.getByRole("button", { name: "変更を送信する" }));
  expect(dialog.getByText("リーダーへ事前に連絡しましたか？")).toBeInTheDocument();
  expect(fetcher).not.toHaveBeenCalled();
  fireEvent.click(dialog.getByRole("button", { name: "はい、連絡しました" }));
  expect(dialog.getByRole("button", { name: "送信中..." })).toBeDisabled();
  const result = await dialog.findByRole("status");
  expect(result.textContent).toBe(message);
  expect(screen.getAllByRole("status")).toEqual([result]);
  if (status !== "failed") expect(dialog.getByText("送信しました。")).toBeInTheDocument();
  expect(dialog.getByText("12:00〜14:30 → 休み")).toBeInTheDocument();
  expect(dialog.getByText("管理表のときに KING OF TIME で欠勤の入力が必要です。")).toBeInTheDocument();
  expect(within(day).getByText("休み")).toBeInTheDocument();
  expect(dialog.queryByRole("button", { name: "変更を送信する" })).toBeNull();
  fireEvent.click(dialog.getByText("閉じる"));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it.each([{ name: "小泉 花子", url: "https://line.me/R/ti/p/leader" }, null])(
  "未連絡の場合は連絡先 %j に応じた案内を出し、入力を保持する",
  leader => {
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    render(<ConfirmedShiftDays confirmed endpoint="/x" holidays={[]} onChange={() => {}} leader={leader}
      rows={[{ work_date: "2026-12-10", start_time: "12:00", end_time: "21:00", updated_at: "t" }]} />);
    fireEvent.click(screen.getByRole("button", { name: /のシフトを変更する/ }));
    const dialog = within(screen.getByRole("dialog"));
    fireEvent.click(dialog.getByRole("radio", { name: "休み" }));
    fireEvent.click(dialog.getByRole("button", { name: "変更を送信する" }));
    expect(dialog.getByText("理由を入力してください。")).toBeInTheDocument();
    expect(dialog.queryByText("リーダーへ事前に連絡しましたか？")).toBeNull();
    fireEvent.change(dialog.getByRole("textbox", { name: "理由" }), { target: { value: "通院" } });
    fireEvent.click(dialog.getByRole("button", { name: "変更を送信する" }));
    fireEvent.click(dialog.getByRole("button", { name: "いいえ、連絡していません" }));
    if (leader) {
      expect(dialog.getByText("先に小泉 花子さんへ連絡してください。連絡したら、もう一度送信してください。")).toBeInTheDocument();
      const link = dialog.getByRole("link", { name: "小泉 花子さんに LINE で連絡する" });
      expect(link).toHaveAttribute("href", leader.url);
      expect(link).toHaveAttribute("target", "_blank");
    } else {
      expect(dialog.getByText("リーダーの連絡先が登録されていません。直接リーダーへ連絡してから、もう一度送信してください。")).toBeInTheDocument();
      expect(dialog.queryByRole("link")).toBeNull();
    }
    fireEvent.click(dialog.getByRole("button", { name: "戻る" }));
    expect(dialog.getByRole("radio", { name: "休み" })).toBeChecked();
    expect(dialog.getByRole("textbox", { name: "理由" })).toHaveValue("通院");
    expect(fetcher).not.toHaveBeenCalled();
  },
);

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
