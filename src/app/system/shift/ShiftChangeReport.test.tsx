import { afterEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { InitialUrlView } from "@/lib/ui/InitialUrlView";
import { SystemViewProvider } from "@/app/system/_components/ViewPermissionButton/SystemViewContext";
import ShiftManager from "./ShiftManager";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

it("変更の集計タブで週、月、前月を切り替え、更新できる", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-11T00:00:00Z"));
  const total = { changes: 2, absences: 1, additions: 0, timeChanges: 1 };
  const fetch = vi.fn(async () => Response.json({
    rows: [{ employeeId: "1", name: "山田 太郎", team: "宮永チーム", ...total }], total,
  }));
  vi.stubGlobal("fetch", fetch);
  window.history.replaceState(null, "", "/system/shift?tab=change-report");
  render(
    <InitialUrlView search="?tab=change-report">
      <SystemViewProvider value={{ pageKey: "system-shift", admin: false, canAdd: false,
        tabs: ["mine", "confirmed", "team", "change-report"].map(key => ({
          key, label: key, allowed: true, canAdd: false,
        })),
      }}>
        <ShiftManager />
      </SystemViewProvider>
    </InitialUrlView>,
  );
  expect(screen.getByRole("tab", { name: "変更の集計" })).toHaveAttribute("aria-selected", "true");
  expect(screen.getByRole("radio", { name: "週" })).toBeChecked();
  expect(screen.getByText("2026/12/7〜12/13")).toBeInTheDocument();
  expect(await screen.findByRole("cell", { name: "山田 太郎" })).toBeInTheDocument();
  expect(screen.getByRole("rowheader", { name: "合計" })).toBeInTheDocument();
  expect(fetch).toHaveBeenLastCalledWith(expect.stringContaining("kind=weekly&date=2026-12-07"), expect.anything());

  fireEvent.click(screen.getByRole("radio", { name: "月" }));
  expect(screen.getByText("2026年12月")).toBeInTheDocument();
  expect(fetch).toHaveBeenLastCalledWith(expect.stringContaining("kind=monthly&date=2026-12-01"), expect.anything());
  fireEvent.click(screen.getByRole("button", { name: "前の期間" }));
  expect(screen.getByText("2026年11月")).toBeInTheDocument();
  expect(fetch).toHaveBeenLastCalledWith(expect.stringContaining("kind=monthly&date=2026-11-01"), expect.anything());
  await screen.findByRole("cell", { name: "山田 太郎" });
  fireEvent.click(screen.getByRole("button", { name: "変更の集計を更新する" }));
  expect(fetch).toHaveBeenCalledTimes(4);
  await screen.findByRole("cell", { name: "山田 太郎" });
});
