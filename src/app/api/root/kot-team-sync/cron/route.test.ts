import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { syncTeamsFromKot } from "@/lib/root/kot-team-sync.server";
import { GET } from "./route";

const mocks = vi.hoisted(() => ({
  admin: vi.fn(), enqueue: vi.fn(), wait: vi.fn(), rpc: vi.fn(),
  insert: vi.fn(), roster: vi.fn(), line: vi.fn(), send: vi.fn(), list: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdmin: mocks.admin }));
vi.mock("@/lib/relay/queue.server", () => ({ enqueueRelayJob: mocks.enqueue, waitRelayJob: mocks.wait }));
vi.mock("@/app/root/_lib/roster-push.server", () => ({ queueRosterPush: mocks.roster }));
vi.mock("@/lib/line/richmenu.server", () => ({ syncRichMenus: mocks.line }));
vi.mock("@/lib/chatwork", () => ({
  ChatworkClient: class { sendMessage = mocks.send; },
}));

const today = "2026-12-10";
const employee = (id: string, key: string | null = id) => ({
  employee_id: id, kot_employee_id: key, employee_number: id,
  name: "萩原　 結那", termination_date: null,
});
const kot = (id: string, typeName = "パート・アルバイト_宮永チーム") => ({ key: id, code: id, typeName });
const run = (dryRun = false) => syncTeamsFromKot({ dryRun, today });
const request = (query = "", token = "test-cron-secret") => new Request(
  `http://localhost/api/root/kot-team-sync/cron${query}`, { headers: { Authorization: `Bearer ${token}` } },
);

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("CRON_SECRET", "test-cron-secret");
  vi.stubEnv("CHATWORK_API_TOKEN", "test-chatwork-token");
  vi.stubEnv("GARDEN_NOTICE_CHATWORK_ROOM_ID", "");
  mocks.enqueue.mockResolvedValue({ id: "relay-job" });
  mocks.wait.mockResolvedValue([kot("A")]);
  mocks.rpc.mockResolvedValue({ data: "石原チーム" });
  mocks.insert.mockResolvedValue({ error: null });
  mocks.roster.mockResolvedValue({ status: "done" });
  mocks.list.mockResolvedValue({ data: [employee("A")] });
  const query = {
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
    is: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(), range: mocks.list,
  };
  mocks.admin.mockReturnValue({
    from: (table: string) => {
      if (table === "root_employees") return query;
      expect(table).toBe("root_employee_team_history");
      return { insert: mocks.insert };
    },
    rpc: mocks.rpc,
  });
});
afterEach(() => vi.unstubAllEnvs());

it("reads KOT once and saves and announces only changed teams", async () => {
  mocks.wait.mockResolvedValue([
    kot("A"), kot("B"), kot("C", "正社員"), { ...kot("D"), resignationDate: today },
    { ...kot("E"), resignationDate: "2026-12-09" }, kot("F", "パート_所属なし"),
    kot("G", "宮永チーム"),
  ]);
  mocks.list.mockResolvedValue({ data: ["A", "B", "C", "D", "E", "F", "G"].map(id => employee(id)) });
  mocks.rpc.mockResolvedValueOnce({ data: "石原チーム" }).mockResolvedValueOnce({ data: "宮永チーム" });

  expect(await run()).toEqual({
    checked: 7,
    changed: [{ employeeId: "A", name: "萩原 結那", from: "石原チーム", to: "宮永チーム" }],
    warnings: [],
  });
  expect(mocks.enqueue).toHaveBeenCalledExactlyOnceWith("kot", { method: "GET", path: "/employees" }, "kot-team-sync");
  expect(mocks.wait).toHaveBeenCalledExactlyOnceWith("relay-job", { timeoutMs: 60_000 });
  expect(mocks.rpc).toHaveBeenCalledTimes(2);
  expect(mocks.rpc).toHaveBeenCalledWith("root_current_team", { p_employee_id: "A", on_date: today });
  expect(mocks.insert).toHaveBeenCalledExactlyOnceWith({
    employee_id: "A", effective_date: today, team: "宮永チーム",
    memo: "KOT の雇用区分から自動反映", entered_by: "KOT自動反映", source: "garden",
  });
  expect(mocks.roster).toHaveBeenCalledExactlyOnceWith("A", "team");
  expect(mocks.line).toHaveBeenCalledExactlyOnceWith("A");
  expect(mocks.send).toHaveBeenCalledExactlyOnceWith("450125458",
    "[info][title]KOT のチームを Garden に反映しました[/title]萩原 結那さん：石原チーム→宮永チーム\nKintone の従業員名簿と公式 LINE のメニューも合わせて直しました。[/info]");
});

it("matches by key, then code, then employee number in dry run", async () => {
  mocks.wait.mockResolvedValue([
    kot("A", "パート_小泉チーム"),
    { ...kot("B", "パート_新人チーム"), key: "other", resignationDate: "2026-12-11" },
    kot("C"), kot("D"),
  ]);
  mocks.list.mockResolvedValue({ data: [
    employee("Z", "A"), employee("B", null), employee("C", "unmatched"),
    { ...employee("D"), termination_date: today },
  ] });
  expect((await run(true)).changed.map(({ employeeId, to }) => [employeeId, to]))
    .toEqual([["Z", "小泉チーム"], ["B", "新人チーム"], ["C", "宮永チーム"]]);
  expect(mocks.insert).not.toHaveBeenCalled();
  expect(mocks.roster).not.toHaveBeenCalled();
  expect(mocks.line).not.toHaveBeenCalled();
  expect(mocks.send).not.toHaveBeenCalled();
});

it("does not send a notice when there are no changes", async () => {
  mocks.rpc.mockResolvedValue({ data: "宮永チーム" });
  expect((await run()).changed).toEqual([]);
  expect(mocks.insert).not.toHaveBeenCalled();
  expect(mocks.send).not.toHaveBeenCalled();
});

it("continues after downstream failures and adds warnings to the single notice", async () => {
  vi.stubEnv("GARDEN_NOTICE_CHATWORK_ROOM_ID", "123");
  mocks.wait.mockResolvedValue([kot("A"), kot("B", "パート_バックヤード")]);
  mocks.list.mockResolvedValue({ data: [employee("A"), employee("B")] });
  mocks.roster.mockRejectedValueOnce(new Error("Kintone"));
  mocks.line.mockRejectedValueOnce(new Error("LINE"));
  const result = await run();
  expect(result.changed).toHaveLength(2);
  expect(result.warnings).toHaveLength(2);
  expect(mocks.roster).toHaveBeenCalledTimes(2);
  expect(mocks.line).toHaveBeenCalledTimes(2);
  expect(mocks.send).toHaveBeenCalledExactlyOnceWith("123", expect.stringContaining(
    "石原チーム→宮永チーム\n萩原 結那さん：石原チーム→バックヤード\nKintone の従業員名簿と公式 LINE のメニューも合わせて直しました。\n警告：",
  ));
});

it("handles an authorized dry-run request", async () => {
  const response = await GET(request("?dry=1"));
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ checked: 1, changed: [{ employeeId: "A" }] });
  expect(mocks.insert).not.toHaveBeenCalled();
  expect(mocks.send).not.toHaveBeenCalled();
});

it("rejects unauthorized cron requests before starting the relay", async () => {
  expect((await GET(request("", "wrong-secret"))).status).toBe(401);
  expect(mocks.enqueue).not.toHaveBeenCalled();
});

it.each(["timeout", "invalid response"])("returns 500 without sending on relay %s", async failure => {
  if (failure === "timeout") mocks.wait.mockRejectedValue(new Error("relay_timeout"));
  else mocks.wait.mockResolvedValue({ error: "KOT unavailable" });
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    expect((await GET(request())).status).toBe(500);
    expect(mocks.admin).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();
  } finally {
    log.mockRestore();
  }
});

it("Garden の kot_employee_id が KOT のコード（社員番号）でも引ける", async () => {
  mocks.wait.mockResolvedValue([{ key: "uuid-like-key", code: "1510", typeName: "パート・アルバイト_宮永チーム" }]);
  mocks.list.mockResolvedValue({ data: [{ ...employee("EMP-1510", "1510"), employee_number: "1510" }] });
  const result = await run(true);
  expect(result.changed).toEqual([expect.objectContaining({ employeeId: "EMP-1510", from: "石原チーム", to: "宮永チーム" })]);
  expect(mocks.insert).not.toHaveBeenCalled();
});
