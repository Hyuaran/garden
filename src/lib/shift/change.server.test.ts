import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ShiftChange } from "./change";

const mock = vi.hoisted(() => ({
  rpc: vi.fn(), from: vi.fn(), send: vi.fn(), enqueue: vi.fn(), wait: vi.fn(),
  employee: vi.fn(), heartbeat: vi.fn(), update: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdmin: () => ({ from: mock.from, rpc: mock.rpc }) }));
vi.mock("@/lib/chatwork", () => ({ ChatworkClient: class { sendMessage = mock.send; } }));
vi.mock("@/lib/relay/queue.server", () => ({
  enqueueRelayJob: mock.enqueue, waitRelayJob: mock.wait, getRelayHeartbeat: mock.heartbeat,
  isRelayAlive: () => true,
}));
vi.mock("@/app/root/_lib/kot-api", () => ({ fetchKotEmployeeByCode: mock.employee }));
vi.mock("./service.server", () => ({
  employees: async () => [{ employee_id: "E1", shift_mode: "telema", name: "姓 名" }],
}));
import { sendPendingShiftChanges, submitShiftChange } from "./change.server";

const date = "2026-12-19";
const revision = "2026-12-08T00:00:00+00:00";
const created = "2026-12-09T00:00:00+00:00";
const person = { name: "姓 名", kot_employee_id: "001" };
const input = { work_date: date, expected: revision, kind: "work", start: "10:00", end: "21:00", reason: "通院" };
let row: ShiftChange;
let prior = { work_date: date, day_kind: "work", start_time: "14:00:00", end_time: "21:00:00", updated_at: revision };
let isConfirmed: boolean;
let isUnsent: boolean;
let pending: ShiftChange[];

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-09T10:01:00+09:00"));
  vi.stubEnv("SHIFT_CHANGE_CHATWORK_ROOM_ID", "");
  vi.stubEnv("CHATWORK_DEV_ROOM_ID", "");
  prior = { ...prior, updated_at: revision };
  isConfirmed = true;
  isUnsent = false;
  pending = [];
  mock.employee.mockResolvedValue({ key: "abc", divisionCode: "1000" });
  mock.heartbeat.mockResolvedValue({ agent_version: "1.5.0" });
  mock.enqueue.mockResolvedValue({ id: "job" });
  mock.wait.mockResolvedValue({ successRequest: [{ employeeKey: "abc" }] });
  mock.rpc.mockImplementation(async (name, params) => {
    if (name === "save_shift_change") {
      row = {
        id: "change", employee_id: "E1", work_date: date, created_at: created,
        before_kind: "work", before_start: prior.start_time, before_end: prior.end_time,
        after_kind: params.p_kind, after_start: params.p_start, after_end: params.p_end,
        reason: params.p_reason, status: isUnsent ? "garden_only" : "pending",
        kot_error: null, is_team_holiday: false, needs_absence: params.p_kind === "rest",
        delayed: false, claim_until: null, absence_checked_at: null,
      };
      prior = { ...prior, updated_at: created };
      return { data: row };
    }
    if (name === "claim_shift_change") return { data: { ...row, claim_until: "lease" } };
    if (name === "finish_shift_change") {
      row = { ...row, kot_error: params.p_error, status: params.p_error ? "failed" : "sent",
        delayed: params.p_delayed && !params.p_error };
      return { data: row };
    }
    throw new Error(name);
  });
  mock.from.mockImplementation((table: string) => {
    const query = {
      select: () => query, eq: () => query, order: () => query, limit: () => query,
      single: async () => ({ data: person }),
      maybeSingle: async () => ({ data: table === "system_shift_month" ? (isConfirmed ? {} : null) :
        table === "system_shift_confirmed" ? prior : { created_at: created } }),
      update: (patch: unknown) => { mock.update(patch); return query; },
      then: (resolve: (result: unknown) => void) => resolve({ data: pending }),
    };
    return query;
  });
});

afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });

it("出勤は1人1日のPUTに備考と既存の休憩を付ける", async () => {
  expect(await submitShiftChange("E1", input)).toMatchObject({ status: "sent" });
  expect(mock.enqueue).toHaveBeenCalledWith("kot", {
    method: "PUT", path: "/daily-schedules", body: {
      employeeScheduleRequests: [{ employeeKey: "abc", dailySchedules: [{
        workingDate: date, workPlaceDivisionCode: "1000", note: "通院",
        clockInSchedule: date + "T10:00+09:00", clockOutSchedule: date + "T21:00+09:00",
        startEndBreakSchedule: [{ start: date + "T13:00+09:00", end: date + "T14:00+09:00" }],
      }] }],
    },
  }, "E1");
  expect(mock.send).toHaveBeenCalledWith("433894375", expect.stringContaining("反映済み"));
});

it("休みは備考なしのDELETEを送り、欠勤入力を記録する", async () => {
  await submitShiftChange("E1", { ...input, kind: "rest" });
  expect(mock.enqueue).toHaveBeenCalledWith("kot", { method: "DELETE", path: "/daily-schedules/abc/" + date }, "E1");
  expect(row.needs_absence).toBe(true);
});

it("停止中に外部送信せず、cronでは後送の通知を1回送る", async () => {
  vi.setSystemTime(new Date("2026-12-09T09:00:00+09:00"));
  expect(await submitShiftChange("E1", input)).toMatchObject({ status: "pending", resume: "10:00" });
  expect(mock.enqueue).not.toHaveBeenCalled();
  expect(mock.send).not.toHaveBeenCalled();
  pending = [row];
  vi.setSystemTime(new Date("2026-12-09T10:01:00+09:00"));
  expect(await sendPendingShiftChanges()).toEqual({ sent: 1, failed: 0 });
  expect(row.delayed).toBe(true);
  expect(mock.send).toHaveBeenCalledExactlyOnceWith("433894375", expect.stringContaining("遅れてお知らせ"));
});

it("pendingがなければDBの読み取り1回で終わる", async () => {
  expect(await sendPendingShiftChanges()).toEqual({ sent: 0, failed: 0 });
  expect(mock.from).toHaveBeenCalledExactlyOnceWith("system_shift_change");
  expect(mock.rpc).not.toHaveBeenCalled();
});

it("未送信月はGardenだけ更新する", async () => {
  isUnsent = true;
  expect(await submitShiftChange("E1", input)).toMatchObject({ status: "garden_only" });
  expect(mock.enqueue).not.toHaveBeenCalled();
  expect(mock.send).toHaveBeenCalledWith("433894375", expect.stringContaining("まとめて送ります"));
});

it("未確定月は保存しない", async () => {
  isConfirmed = false;
  await expect(submitShiftChange("E1", input)).rejects.toThrow("この日は変更できません。");
  expect(mock.rpc).not.toHaveBeenCalled();
});

it("打刻済みの失敗を日本語で保存して知らせる", async () => {
  mock.wait.mockResolvedValue({ errorRequest: [{ employeeKey: "abc", errors: [{ message: "すでに打刻済み" }] }] });
  expect(await submitShiftChange("E1", input)).toMatchObject({ status: "failed", kot_error: "打刻があるため変更できません" });
  expect(mock.rpc).toHaveBeenLastCalledWith("finish_shift_change", expect.objectContaining({ p_error: "打刻があるため変更できません" }));
  expect(mock.send).toHaveBeenCalledWith("433894375", expect.stringContaining("反映できませんでした"));
});

it("1.4.0の係では送信せず失敗を記録する", async () => {
  mock.heartbeat.mockResolvedValue({ agent_version: "1.4.0" });
  expect(await submitShiftChange("E1", input)).toMatchObject({ status: "failed", kot_error: "会社のパソコンの中継の係が古いため送れません。" });
  expect(mock.enqueue).not.toHaveBeenCalled();
});

it("Chatworkだけ失敗した場合も変更を保持する", async () => {
  vi.stubEnv("SHIFT_CHANGE_CHATWORK_ROOM_ID", "123");
  mock.send.mockRejectedValue(new Error("投稿失敗"));
  expect(await submitShiftChange("E1", input)).toMatchObject({ status: "sent" });
  expect(mock.send).toHaveBeenCalledWith("123", expect.any(String));
  expect(mock.update).toHaveBeenCalledWith({ chatwork_sent_at: null, chatwork_error: "Chatwork に知らせを送信できませんでした。" });
});
