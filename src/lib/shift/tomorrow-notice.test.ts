import { beforeEach, expect, it, vi } from "vitest";
import { buildLineShiftBlocks, tomorrowJst, type ShukkinMember } from "@/app/system/forms/shukkin/_lib/shukkin";
import { readShukkinKotSchedule } from "@/app/system/forms/shukkin/_lib/kot-schedule.server";
import { TOMORROW_SHIFT_ACTOR } from "@/lib/line/tomorrow-shift";
import { runTomorrowShiftNotice } from "./tomorrow-notice.server";

const mock = vi.hoisted(() => ({
  members: vi.fn(), employees: vi.fn(), schedules: vi.fn(), push: vi.fn(),
  notice: vi.fn(), claim: vi.fn(), insert: vi.fn(), from: vi.fn(),
}));
vi.mock("@/app/root/_lib/kot-api", () => ({
  assertKotAvailable: vi.fn(), kotFetchViaRelay: mock.employees, fetchKotDailySchedules: mock.schedules,
}));
vi.mock("@/app/system/forms/shukkin/_lib/members.server", () => ({ readShukkinMembers: mock.members }));
vi.mock("@/lib/line/staff-client", () => ({ pushLineStaff: mock.push }));
vi.mock("@/lib/relay/monitor.server", () => ({ sendGardenNotice: mock.notice }));
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdmin: () => ({ from: mock.from }) }));

const now = new Date("2026-12-10T10:00:00+09:00");
const date = "2026-12-11";
const members: ShukkinMember[] = ["0101", "0102", "0103", "0104"].map((employeeNumber, sortOrder) => ({
  employeeNumber, sortOrder, name: ["田中", "鈴木", "佐藤", "山田"][sortOrder], groupName: "宮永チーム",
}));
const schedule = (employeeKey: string, start: string, end: string) => ({
  employeeKey, clockInSchedule: date + start, clockOutSchedule: date + end,
});

beforeEach(() => {
  vi.resetAllMocks();
  const claimedIds = new Set<string>();
  mock.claim.mockImplementation(({ id }: { id: string }) => ({
    select: async () => {
      if (claimedIds.has(id)) return { data: [], error: null };
      claimedIds.add(id);
      return { data: [{ id }], error: null };
    },
  }));
  mock.insert.mockResolvedValue({ error: null });
  mock.members.mockResolvedValue(members);
  mock.employees.mockResolvedValue(members.map(({ employeeNumber }) => ({
    key: employeeNumber, code: employeeNumber, divisionCode: "1000",
  })));
  mock.schedules.mockResolvedValue([{ date, dailySchedules: [
    schedule("0101", "T05:00Z", "T12:00Z"),
    schedule("0102", "T17:30+09:00", "T21:00+09:00"),
    schedule("0103", "T14:00+09:00", "T21:00+09:00"),
    schedule("0104", "T14:00+09:00", "T21:00+09:00"),
  ] }]);
  const rootRows = [
    { employee_number: "0101", line_user_id: "U101" },
    { employee_number: "0102", line_user_id: "U102" },
    { employee_number: "0103", line_user_id: "U103", line_link_source: "unfollowed" },
    { employee_number: "0104", line_user_id: null },
  ];
  const root = {
    select: () => root, in: () => root, eq: () => root,
    is: async () => ({ data: rootRows, error: null }),
  };
  mock.from.mockImplementation((table) => table === "root_employees" ? root : { upsert: mock.claim, insert: mock.insert });
});

it.each([
  ["2026-01-31T00:00:00Z", "2026-02-01"],
  ["2026-12-30T15:00:00Z", "2027-01-01"],
])("日本時間で明日を求める %s", (instant, expected) => {
  expect(tomorrowJst(new Date(instant))).toBe(expected);
});

it("手動と同じ文面を時間帯ごとに送り、未連携とブロックを区別して記録する", async () => {
  const rows = await readShukkinKotSchedule(date, members);
  const [afternoon, evening] = buildLineShiftBlocks({ rows, members, date });
  expect(afternoon.message).toBe("お疲れ様です！！\n明日【12/11(金)】は\n【14-21】の勤務シフトです。\n本日までに出勤確認の返信を必ず下さい。");
  expect(await runTomorrowShiftNotice({ now, dryRun: false })).toMatchObject({ date, sent: 2, unlinked: 2, failed: 0 });
  expect(mock.push.mock.calls).toEqual([[["U101"], afternoon.message], [["U102"], evening.message]]);
  expect(mock.claim.mock.invocationCallOrder[0]).toBeLessThan(mock.push.mock.invocationCallOrder[0]);
  expect(mock.insert).toHaveBeenCalledTimes(4);
  expect(mock.insert).toHaveBeenCalledWith(expect.objectContaining({
    employee_number: "0101", sent_by_employee_id: TOMORROW_SHIFT_ACTOR, status: "sent", work_date: date,
  }));
  expect(mock.insert).toHaveBeenCalledWith(expect.objectContaining({ employee_number: "0103", status: "unlinked", error: "ブロック中" }));
  expect(mock.insert).toHaveBeenCalledWith(expect.objectContaining({ employee_number: "0104", status: "unlinked", error: "未紐づけ" }));
});

it("同時に呼ばれても対象日につき一度だけ送る", async () => {
  const results = await Promise.all([
    runTomorrowShiftNotice({ now, dryRun: false }), runTomorrowShiftNotice({ now, dryRun: false }),
  ]);
  expect(results.filter((result) => "skipped" in result && result.skipped)).toHaveLength(1);
  expect(mock.push).toHaveBeenCalledTimes(2);
});

it("予定のない日は claim も送信も通知もしない", async () => {
  mock.schedules.mockResolvedValue([{ date, dailySchedules: [{ employeeKey: "0101" }] }]);
  expect(await runTomorrowShiftNotice({ now, dryRun: false })).toMatchObject({ date, skipped: true });
  expect(mock.claim).not.toHaveBeenCalled();
  expect(mock.insert).not.toHaveBeenCalled();
  expect(mock.push).not.toHaveBeenCalled();
  expect(mock.notice).not.toHaveBeenCalled();
});

it("中継の失敗で送信を止め、対象日の Garden 通知を一通だけ出す", async () => {
  mock.schedules.mockRejectedValue(new Error("relay_timeout"));
  await expect(runTomorrowShiftNotice({ now, dryRun: false })).rejects.toThrow("relay_timeout");
  await expect(runTomorrowShiftNotice({ now, dryRun: false })).rejects.toThrow("relay_timeout");
  expect(mock.notice).toHaveBeenCalledExactlyOnceWith(
    "[info][title]明日のシフト連絡を自動で送れませんでした[/title]2026-12-11の分。System の出勤表から手で送ってください。[/info]",
    expect.anything(),
  );
  expect(mock.push).not.toHaveBeenCalled();
});

it("dry run は送信可能な人と文面を返し、記録も通知も行わない", async () => {
  const rows = await readShukkinKotSchedule(date, members);
  const [afternoon, evening] = buildLineShiftBlocks({ rows, members, date });
  expect(await runTomorrowShiftNotice({ now, dryRun: true })).toEqual({
    date, targetCount: 2, blocks: [
      { shift: "14-21", names: ["田中"], message: afternoon.message },
      { shift: "17:30-21", names: ["鈴木"], message: evening.message },
    ],
  });
  mock.schedules.mockRejectedValue(new Error("relay_timeout"));
  await expect(runTomorrowShiftNotice({ now, dryRun: true })).rejects.toThrow("relay_timeout");
  expect(mock.claim).not.toHaveBeenCalled();
  expect(mock.insert).not.toHaveBeenCalled();
  expect(mock.push).not.toHaveBeenCalled();
  expect(mock.notice).not.toHaveBeenCalled();
});
