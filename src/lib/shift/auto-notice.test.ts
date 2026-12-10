import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  readMonth: vi.fn(),
  shiftPeople: vi.fn(),
  push: vi.fn(),
  upsert: vi.fn(),
  insert: vi.fn(),
  chatwork: vi.fn(),
}));
vi.mock("./service.server", async importOriginal => ({
  ...await importOriginal<typeof import("./service.server")>(),
  readMonth: m.readMonth,
  shiftPeople: m.shiftPeople,
}));
vi.mock("@/lib/line/staff-client", () => ({ pushLineStaff: m.push }));
vi.mock("@/lib/chatwork", () => ({ ChatworkClient: class { sendMessage = m.chatwork; } }));
vi.mock("@/lib/supabase/admin", () => ({
  getSupabaseAdmin: () => ({ from: () => ({ upsert: m.upsert, insert: m.insert }) }),
}));

import { runShiftAutoNotice } from "./auto-notice.server";

const first = { employment_type: "アルバイト", current_team: "宮永チーム", employee_id: "1", name: "佐藤", line_user_id: "U1" };
const second = { employment_type: "アルバイト", current_team: "石原チーム", employee_id: "2", name: "鈴木", line_user_id: "U2" };
const run = (day: string, dryRun = false) =>
  runShiftAutoNotice({ now: new Date(`2026-12-${day}T00:00:00+09:00`), dryRun });

beforeEach(() => {
  vi.resetAllMocks();
  m.readMonth.mockResolvedValue({ confirmation: null, submissions: [{ employee_id: "1" }] });
  m.shiftPeople.mockResolvedValue([first, second]);
  m.insert.mockResolvedValue({ error: null });
  const claims = new Set<string>();
  m.upsert.mockImplementation(({ id }) => ({
    select: async () => {
      if (claims.has(id)) return { data: [], error: null };
      claims.add(id);
      return { data: [{ id }], error: null };
    },
  }));
});

it("日本時間の1日は年をまたいだ翌月分を提出済みの人にも案内する", async () => {
  expect(await run("01")).toEqual({
    kind: "shift_open", month: "2027-01", sent: 2, failed: 0, unlinked: 0, skipped: false, chatwork: null,
  });
  expect(m.push).toHaveBeenCalledWith(["U1", "U2"],
    "1月のシフトの提出ができるようになりました。締切は12月15日(火) 23:59 です。\nシフトの希望を紙に書いてリーダーへ提出し、承認を受けたら、公式LINEのメニューの［シフト］から入力してください。");
  expect(m.insert).toHaveBeenCalledWith(expect.arrayContaining([
    expect.objectContaining({ work_date: "2027-01-01", shift: "shift_open", sent_by_employee_id: "自動", status: "sent" }),
  ]));
});

it.each(["13", "14", "15"])("%s日は未提出の人だけにリマインドする", async day => {
  expect(await run(day)).toMatchObject({ kind: "shift_auto_remind", sent: 1 });
  const due = day === "15" ? "本日23:59が締切です。" : "締切は12月15日(火) 23:59 です。";
  expect(m.push).toHaveBeenCalledWith(["U2"],
    `1月のシフトがまだ提出されていません。${due}\nリーダーの承認を受けたら、公式LINEのメニューの［シフト］から提出してください。`);
});

it.each(["02", "12"])("%s日は対象外", async day => {
  expect(await run(day)).toMatchObject({ kind: null, skipped: true });
  expect(m.readMonth).not.toHaveBeenCalled();
  expect(m.push).not.toHaveBeenCalled();
});

it("確定済みの月は送らない", async () => {
  m.readMonth.mockResolvedValue({ confirmation: { confirmed_at: "2026-12-10" } });
  expect(await run("13")).toMatchObject({ skipped: true });
  expect(m.upsert).not.toHaveBeenCalled();
  expect(m.push).not.toHaveBeenCalled();
});

it("同じ日の同時実行は一方だけ送り、翌日は再び送る", async () => {
  const results = await Promise.all([run("13"), run("13")]);
  expect(results.map(result => result.skipped)).toEqual([false, true]);
  expect(await run("13")).toMatchObject({ skipped: true });
  expect(m.push).toHaveBeenCalledTimes(1);
  expect(await run("14")).toMatchObject({ skipped: false });
  expect(m.push).toHaveBeenCalledTimes(2);
});

it("dry runは対象の人数と名前を返し、記録も送信もしない", async () => {
  expect(await run("13", true)).toMatchObject({ targetCount: 1, names: ["鈴木"], sent: 0 });
  expect(m.upsert).not.toHaveBeenCalled();
  expect(m.insert).not.toHaveBeenCalled();
  expect(m.push).not.toHaveBeenCalled();
});

it("LINE未連携とブロック中はunlinkedに数える", async () => {
  m.shiftPeople.mockResolvedValue([
    first, { employment_type: "アルバイト", current_team: "宮永チーム", employee_id: "3", name: "高橋" }, { ...second, line_link_source: "unfollowed" },
  ]);
  expect(await run("01")).toMatchObject({ sent: 1, unlinked: 2 });
  expect(m.push).toHaveBeenCalledExactlyOnceWith(["U1"], expect.any(String));
});

it("宮永チーム・石原チームのアルバイトだけに送る", async () => {
  m.shiftPeople.mockResolvedValue([
    first,
    { ...second, employee_id: "4", line_user_id: "U4", employment_type: "正社員" },
    { ...second, employee_id: "5", line_user_id: "U5", current_team: "所属なし" },
    { ...second, employee_id: "6", line_user_id: "U6", current_team: null },
  ]);
  expect(await run("01")).toMatchObject({ sent: 1 });
  expect(m.push).toHaveBeenCalledExactlyOnceWith(["U1"], expect.any(String));
});

it.each(["13", "14", "15"])("%s日は未提出の人の一覧を Chatwork にも送る", async day => {
  expect(await run(day)).toMatchObject({ chatwork: "sent" });
  expect(m.chatwork).toHaveBeenCalledOnce();
  const text = m.chatwork.mock.calls[0][1] as string;
  expect(text).toContain(`1月のシフト 未提出の人（12/${Number(day)} 10:00 時点）`);
  expect(text).toContain("＜石原チーム＞\n鈴木");
  expect(text).not.toContain("佐藤");
  expect(text).toContain("公式 LINE でリマインドを送りました");
});

it("16日は LINE を送らず、締切までに出さなかった人の一覧だけ Chatwork に送る", async () => {
  expect(await run("16")).toMatchObject({ kind: null, chatwork: "sent" });
  expect(m.push).not.toHaveBeenCalled();
  const text = m.chatwork.mock.calls[0][1] as string;
  expect(text).toContain("締切までに提出がなかった人");
  expect(text).not.toContain("リマインドを送りました");
});

it("全員出していれば Chatwork には「全員提出済み」だけ", async () => {
  m.readMonth.mockResolvedValue({ confirmation: null, submissions: [{ employee_id: "1" }, { employee_id: "2" }] });
  expect(await run("14")).toMatchObject({ chatwork: "sent", sent: 0 });
  expect(m.push).not.toHaveBeenCalled();
  expect(m.chatwork.mock.calls[0][1]).toContain("全員提出済みです。");
});

it("Chatwork も同じ日に2回は送らない", async () => {
  await run("13");
  await run("13");
  expect(m.chatwork).toHaveBeenCalledOnce();
});

it("13日に全員そろっていれば、14・15・16日は Chatwork を送らない", async () => {
  m.readMonth.mockResolvedValue({ confirmation: null, submissions: [{ employee_id: "1" }, { employee_id: "2" }] });
  await run("13");
  await run("14");
  await run("15");
  await run("16");
  expect(m.chatwork).toHaveBeenCalledOnce();
  expect(m.chatwork.mock.calls[0][1]).toContain("12/13 10:00 時点");
});

it("14日に全員そろったら、その日に1回だけ「全員提出済み」を送る", async () => {
  await run("13");
  m.readMonth.mockResolvedValue({ confirmation: null, submissions: [{ employee_id: "1" }, { employee_id: "2" }] });
  await run("14");
  await run("15");
  expect(m.chatwork).toHaveBeenCalledTimes(2);
  expect(m.chatwork.mock.calls[1][1]).toContain("全員提出済みです。");
});

const runAt = (day: string, time: string) =>
  runShiftAutoNotice({ now: new Date(`2026-12-${day}T${time}:00+09:00`), dryRun: false });

it("15日21:00は、まだ出していない人がいれば Chatwork だけもう一度送る", async () => {
  await runAt("15", "10:00");
  await runAt("15", "21:00");
  expect(m.chatwork).toHaveBeenCalledTimes(2);
  const text = m.chatwork.mock.calls[1][1] as string;
  expect(text).toContain("1月のシフト 未提出の人（12/15 21:00 時点）");
  expect(text).toContain("鈴木");
  expect(text).not.toContain("リマインドを送りました");
  expect(m.push).toHaveBeenCalledOnce();
});

it("15日21:00に全員出していれば何も送らない", async () => {
  await runAt("15", "10:00");
  m.readMonth.mockResolvedValue({ confirmation: null, submissions: [{ employee_id: "1" }, { employee_id: "2" }] });
  await runAt("15", "21:00");
  expect(m.chatwork).toHaveBeenCalledOnce();
});

it("15日21:00は2回呼ばれても1回だけ", async () => {
  await runAt("15", "21:00");
  await runAt("15", "21:00");
  expect(m.chatwork).toHaveBeenCalledOnce();
  expect(m.push).not.toHaveBeenCalled();
});
