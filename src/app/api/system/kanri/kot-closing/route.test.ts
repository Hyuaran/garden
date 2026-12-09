import { beforeEach, expect, it, vi } from "vitest";
import { GET } from "./route";

const { from, relay } = vi.hoisted(() => ({ from: vi.fn(), relay: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdmin: () => ({ from }) }));
vi.mock("@/lib/auth/view-permission.server", () => ({ systemViewResponse: async () => null }));
vi.mock("@/app/system/mypage/_lib/submission-server", () => ({
  requireManager: async () => ({ employee_id: "manager" }),
}));
vi.mock("@/lib/attendance/kot-punch-push.server", () => ({
  punchRelay: relay,
  checked: ({ data }: { data: unknown }) => data,
}));

const date = "2026-12-18";
const earlier = "2026-12-01";
const people = ["A", "B", "C"].map((id) => ({
  employee_id: id, kot_employee_id: "code-" + id, name: id,
}));
const change = (id: string, employee_id: string, work_date: string) => ({
  id, employee_id, work_date, needs_absence: true, absence_checked_at: null as string | null,
  created_at: "2026-11-25T00:00:00Z", reason: "通院", root_employees: { name: employee_id },
});
const run = () => GET(new Request("http://localhost/api/system/kanri/kot-closing?date=" + date));
const working = (id: string, name?: string) => ({
  employeeKey: "key-" + id, isClosing: true,
  holidaysObtained: { fulltimeHoliday: name ? { code: "3", name } : null, halfdayHolidays: [], hourHolidays: [] },
});
const update = vi.fn();
const eq = vi.fn();
const is = vi.fn();
const lower = vi.fn();
const upper = vi.fn();

function mockChanges(changes: ReturnType<typeof change>[]) {
  from.mockImplementation((table: string) => {
    if (table === "root_employees") return { select: async () => ({ data: people, error: null }) };
    expect(table).toBe("system_shift_change");
    const query = {
      gte: lower.mockReturnThis(),
      lte: upper.mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      range: async () => ({
        data: changes.filter(({ work_date }) => work_date >= lower.mock.lastCall![1] && work_date <= upper.mock.lastCall![1]),
        error: null,
      }),
    };
    return { select: () => query, update };
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  update.mockReturnValue({ eq });
  eq.mockReturnValue({ is });
  is.mockResolvedValue({ error: null });
  relay.mockImplementation(async ({ path }: { path: string }) => {
    switch (path) {
      case "/employees?includeResigner=true":
        return people.map(({ employee_id, kot_employee_id }) => ({ key: "key-" + employee_id, code: kot_employee_id }));
      case "/daily-workings/" + date:
        return { date, dailyWorkings: [working("A", "全日有休"), working("B"), working("C", "特別休暇")] };
      case "/daily-workings/" + earlier:
        return [{ date: earlier, dailyWorkings: [working("B", "欠勤"), working("C")] }];
      default:
        throw new Error("予期しない取得先 " + path);
    }
  });
});

it("月初から対象日までの最終変更を照合し、欠勤・有休だけを記録して未入力があれば止める", async () => {
  const reverted = change("reverted", "A", earlier);
  mockChanges([
    reverted,
    { ...reverted, id: "back-to-work", needs_absence: false, created_at: "2026-11-26T00:00:00Z" },
    change("paid", "A", date),
    change("absence", "B", earlier),
    change("missing", "C", earlier),
    change("other-holiday", "C", date),
    change("previous-month", "A", "2026-11-30"),
    change("future", "A", "2026-12-19"),
    change("superseded", "B", date),
    { ...change("checked", "B", date), created_at: "2026-11-26T00:00:00Z", absence_checked_at: "2026-12-18T01:00:00Z" },
  ]);
  const response = await run();
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    confirmed: false,
    absences: [
      { name: "B", work_date: earlier, reason: "通院", entered: true },
      { name: "C", work_date: earlier, reason: "通院", entered: false },
      { name: "A", work_date: date, reason: "通院", entered: true },
      { name: "C", work_date: date, reason: "通院", entered: false },
    ],
  });
  expect(lower).toHaveBeenCalledExactlyOnceWith("work_date", earlier);
  expect(upper).toHaveBeenCalledExactlyOnceWith("work_date", date);
  expect(relay.mock.calls.map(([request]) => request.path)).toEqual([
    "/employees?includeResigner=true", "/daily-workings/" + date, "/daily-workings/" + earlier,
  ]);
  expect(update.mock.calls).toEqual([
    [{ absence_checked_at: expect.any(String) }], [{ absence_checked_at: expect.any(String) }],
  ]);
  expect(eq.mock.calls).toEqual([["id", "absence"], ["id", "paid"]]);
  expect(is.mock.calls).toEqual([["absence_checked_at", null], ["absence_checked_at", null]]);
});

it("対象がなければ従来と同じ2回の読み取りで取り込みを許可する", async () => {
  mockChanges([]);
  const response = await run();
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ confirmed: true, absences: [] });
  expect(relay).toHaveBeenCalledTimes(2);
  expect(update).not.toHaveBeenCalled();
});

it("全員が締めずみで対象の欠勤が入力済みなら取り込みを許可する", async () => {
  mockChanges([change("absence", "B", earlier)]);
  const response = await run();
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ confirmed: true, absences: [{ entered: true }] });
});

it("過去日の勤怠取得に失敗したら残りの日を読まない", async () => {
  mockChanges([change("first", "A", earlier), change("next", "A", "2026-12-02")]);
  const read = relay.getMockImplementation()!;
  relay.mockImplementation((request) =>
    request.path === "/daily-workings/" + earlier ? Promise.reject(new Error("relay_timeout")) : read(request),
  );
  const response = await run();
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({ error: "KING OF TIME で欠勤の入力を確かめられませんでした。" });
  expect(relay).toHaveBeenCalledTimes(3);
  expect(update).not.toHaveBeenCalled();
});
