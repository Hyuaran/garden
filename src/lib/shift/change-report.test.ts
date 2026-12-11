import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { GET } from "@/app/api/cron/shift-change-report/route";
import { GET as readScreenReport } from "@/app/api/system/shift/change-report/route";
import { readChangeReport } from "./change-report.server";
import { reportPeriod } from "./change-report";

const mocks = vi.hoisted(() => ({
  from: vi.fn(), send: vi.fn(), view: vi.fn(),
}));
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdmin: () => ({ from: mocks.from }) }));
vi.mock("@/lib/chatwork", () => ({ ChatworkClient: class { sendMessage = mocks.send; } }));
vi.mock("@/lib/auth/system-view-api.server", () => ({ requireViewEmployee: mocks.view }));

function change(employee_id: string, name: string, current_team: string | null,
  before_kind: string, after_kind: string, created_at = "2026-12-10T00:00:00Z", status = "sent",
  is_team_holiday = false) {
  return { employee_id, before_kind, after_kind, created_at, status, is_team_holiday,
    name, current_team };
}

let changes: ReturnType<typeof change>[];
const claims = new Set<string>();
const claim = vi.fn();
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.stubEnv("CRON_SECRET", "report-test");
  vi.stubEnv("SHIFT_CHANGE_CHATWORK_ROOM_ID", "production-room");
  vi.clearAllMocks();
  claims.clear();
  changes = [];
  mocks.view.mockResolvedValue({ employee_id: "manager" });
  claim.mockImplementation((row: { id: string }) => ({
    select: async () => {
      if (claims.has(row.id)) return { data: [] };
      claims.add(row.id);
      return { data: [{ id: row.id }] };
    },
  }));
  mocks.from.mockImplementation((table: string) => {
    if (table === "system_line_staff_message") return { upsert: claim };
    if (table === "root_employees_with_team") return {
      select: () => ({
        in: async (_key: string, ids: string[]) => ({
          data: ids.map(id => changes.find(row => row.employee_id === id)),
        }),
      }),
    };
    expect(table).toBe("system_shift_change");
    let rows = changes;
    function filter(predicate: (row: (typeof changes)[number]) => boolean) {
      rows = rows.filter(predicate);
      return query;
    }
    const query = {
      select: () => query,
      eq: (key: "is_team_holiday", value: boolean) => filter(row => row[key] === value),
      neq: (key: "status", value: string) => filter(row => row[key] !== value),
      gte: (key: "created_at", value: string) => filter(row => Date.parse(row[key]) >= Date.parse(value)),
      lt: (key: "created_at", value: string) => filter(row => Date.parse(row[key]) < Date.parse(value)),
      lte: (key: "created_at", value: string) => filter(row => Date.parse(row[key]) <= Date.parse(value)),
      order: () => query,
      range: async (from: number, to: number) => ({ data: rows.slice(from, to + 1) }),
    };
    return query;
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

function cron(query = "", secret = "report-test") {
  return GET(new Request("http://local/api/cron/shift-change-report" + query, {
    headers: { Authorization: "Bearer " + secret },
  }));
}

it("手続きの日本時間で、期間境界・定休日・状態・内訳・順序を判定する", async () => {
  changes = [
    change("none", "無所属", null, "paid", "work"),
    change("other", "小野", "青木チーム", "work", "rest"),
    change("ish", "石原", "石原チーム", "work", "rest", "2026-12-13T14:59:59Z"),
    change("b", "かとう", "宮永チーム", "rest", "work"),
    change("c", "あおき", "宮永チーム", "rest", "work", undefined, "pending"),
    change("a", " 山田　 太郎 ", "宮永チーム", "work", "rest", "2026-12-06T15:00:00Z"),
    change("a", "山田 太郎", "宮永チーム", "work", "work", undefined, "garden_only"),
    change("skip", "期間外", null, "work", "rest", "2026-12-06T14:59:59Z"),
    change("skip", "期間外", null, "work", "rest", "2026-12-13T15:00:00Z"),
    change("skip", "定休日", null, "work", "rest", undefined, "sent", true),
    change("skip", "失敗", null, "work", "rest", undefined, "failed"),
  ];
  const report = await readChangeReport(reportPeriod("2026-12-13", "weekly"));
  expect(report.rows.map(row => row.employeeId)).toEqual(["a", "c", "b", "ish", "other", "none"]);
  expect(report.rows[0]).toEqual({
    employeeId: "a", name: "山田 太郎", team: "宮永チーム", changes: 2, absences: 1, additions: 0, timeChanges: 1,
  });
  expect(report.total).toEqual({ changes: 7, absences: 3, additions: 2, timeChanges: 1 });
});

it("月曜の10時台に前週の文を作り、試算では実行枠を使わない", async () => {
  vi.setSystemTime(new Date("2026-12-14T01:10:00Z"));
  changes = [change("a", " 山田　太郎", "宮永チーム", "work", "rest")];
  expect(await (await cron("?dryRun=1")).json()).toEqual({
    kind: "weekly", dryRun: true,
    chatworkText: "[info][title]シフト変更・欠勤の集計（12/7〜12/13）[/title]＜宮永チーム＞\n山田 太郎　変更 1回（欠勤 1）\n合計：変更 1回・欠勤 1回[/info]",
  });
  expect(claim).not.toHaveBeenCalled();
  expect(mocks.send).not.toHaveBeenCalled();
});

it.each(["2026-12-28T12:00:00Z", "2026-12-31T11:59:59Z", "2026-12-15T01:00:00Z"])(
  "送信時刻外は処理しない（%s）", async time => {
    vi.setSystemTime(new Date(time));
    expect(await (await cron()).json()).toEqual({ skipped: true });
    expect(mocks.from).not.toHaveBeenCalled();
  },
);

it("月末21時で締め、前月との差を出し、画面の月は月末まで数える", async () => {
  vi.setSystemTime(new Date("2026-12-31T12:24:00Z"));
  changes = [
    change("a", "山田", null, "work", "rest", "2026-11-30T12:00:00Z"),
    change("a", "山田", null, "work", "rest", "2026-11-30T12:00:01Z"),
    change("a", "山田", null, "rest", "work", "2026-11-30T15:00:00Z"),
    change("a", "山田", null, "work", "work", "2026-12-31T12:00:00Z"),
    change("a", "山田", null, "work", "rest", "2026-12-31T12:00:01Z"),
  ];
  expect(await (await cron("?dryRun=1")).json()).toEqual({
    kind: "monthly", dryRun: true,
    chatworkText: "[info][title]シフト変更・欠勤の集計（2026年12月）[/title]＜その他＞\n山田　変更 2回（出勤を追加 1・時間の変更 1）\n合計：変更 2回・欠勤 0回\n前の月と比べて：変更 +1回・欠勤 −1回[/info]",
  });
  const response = await readScreenReport(new Request("http://local/?kind=monthly&date=2026-12-01"));
  expect((await response.json()).total).toEqual({ changes: 3, absences: 1, additions: 1, timeChanges: 1 });
  expect(mocks.view).toHaveBeenCalledWith("system-shift", "change-report", "manager");
});

it("並行実行でも同じ週には一度だけ送信し、試し送信の宛先と枠を分ける", async () => {
  vi.setSystemTime(new Date("2026-12-14T01:00:00Z"));
  const [a, b] = await Promise.all([cron(), cron()]);
  expect([await a.json(), await b.json()]).toEqual(expect.arrayContaining([
    { kind: "weekly", sent: true }, { kind: "weekly", skipped: true },
  ]));
  expect(mocks.send).toHaveBeenCalledExactlyOnceWith("production-room",
    "[info][title]シフト変更・欠勤の集計（12/7〜12/13）[/title]この期間のシフト変更はありませんでした。[/info]");
  expect((await cron("?kind=weekly&date=2026-12-15&test=1")).status).toBe(200);
  expect(mocks.send).toHaveBeenCalledTimes(2);
  expect(mocks.send).toHaveBeenLastCalledWith("433894375", expect.any(String));
});

it("月次の0件でも前月との差を表示する", async () => {
  const result = await (await cron("?kind=monthly&date=2026-02-28&dryRun=1")).json();
  expect(result.chatworkText).toContain("この期間のシフト変更はありませんでした。\n前の月と比べて：変更 0回・欠勤 0回[/info]");
});

it("認証のない実行、存在しない日付、宛先を指定しない手動送信を拒む", async () => {
  expect((await cron("", "invalid")).status).toBe(401);
  expect((await cron("?kind=monthly&date=2026-02-30&dryRun=1")).status).toBe(400);
  expect((await cron("?kind=monthly&date=2026-02-28")).status).toBe(400);
  expect(mocks.from).not.toHaveBeenCalled();
});

it("閲覧権限がない人には画面の集計を返さない", async () => {
  mocks.view.mockResolvedValueOnce(null);
  const response = await readScreenReport(new Request("http://local/?kind=weekly&date=2026-12-07"));
  expect(response.status).toBe(403);
  expect(mocks.from).not.toHaveBeenCalled();
});
