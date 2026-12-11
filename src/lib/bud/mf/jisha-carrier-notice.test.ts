import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { matchJishaCarrier, runJishaCarrierNotice } from "./jisha-carrier-notice";

const beforeTen = new Date("2026-12-11T00:59:59Z");
const ten = new Date("2026-12-11T01:00:00Z");
const startedAt = "2026-12-10T15:00:00.000Z";
const gardenRoom = "987654";

function transaction(id: string, fields: Partial<ReturnType<typeof baseTransaction>> = {}) {
  return { ...baseTransaction(id), ...fields };
}

function baseTransaction(id: string) {
  return {
    mf_transaction_id: id, date: "2026-12-11", side: "INCOME", value: 342784,
    content: "DF.ﾍﾟｲｼﾞｴﾝﾄ", first_seen_at: "2026-12-11T00:15:00.000Z",
  };
}

function mockDb(rows = [transaction("income")]) {
  const sent = new Map<string, string>();
  const settings = { enabled: true, failure_notified: false };
  const rpc = vi.fn(() => ({
    abortSignal: async () => ({
      data: settings.enabled ? [{ failure_notified: settings.failure_notified }] : [],
    }),
  }));
  const from = (table: string) => {
    if (table === "bud_jisha_carrier_pending") {
      const order = vi.fn().mockReturnThis();
      return { select: () => ({
        lte: (_column: string, until: string) => ({
          order,
          range: (start: number, end: number) => ({
            abortSignal: async () => ({
              data: rows.filter(row => row.first_seen_at > startedAt && row.first_seen_at <= until && !sent.has(row.mf_transaction_id))
                .sort((a, b) => a.date.localeCompare(b.date) || b.side.localeCompare(a.side) || a.mf_transaction_id.localeCompare(b.mf_transaction_id))
                .slice(start, end + 1),
            }),
          }),
        }),
      }) };
    }
    if (table === "bud_jisha_carrier_notices") return {
      insert: (saved: { mf_transaction_id: string; message: string }[]) => ({
        abortSignal: async () => {
          saved.forEach(row => sent.set(row.mf_transaction_id, row.message));
          return { data: null };
        },
      }),
    };
    if (table !== "bud_jisha_carrier_notice_settings") throw new Error(table);
    return {
      update: (values: object) => ({
        eq: () => ({ eq: () => ({ abortSignal: async () => ({ data: Object.assign(settings, values) }) }) }),
      }),
    };
  };
  return { db: { rpc, from } as unknown as SupabaseClient, settings, sent, rpc, rows };
}

describe("自社キャリア事業の摘要", () => {
  it.each([
    ["振込 アルマリオ", "アルマリオ", "原価売上"],
    ["イミツシヨン", "イミッション", "原価売上"],
    ["DF.ﾍﾟｲｼﾞｴﾝﾄ", "ペイジェント", "売上（クレカ・コンビニ）"],
    ["ＵＦＪﾌｱｸﾀ", "UFJファクター", "売上（口座振替）"],
    ["ﾕ-ｴﾌｼﾞｴｲﾌｱｸﾀ", "UFJファクター", "売上（口座振替）"],
    ["ネオグリフ", "ネオグリフ", "売上/原価（月額Pay）"],
    ["ｻﾌﾞｽｸｾﾚｸｼﾖﾝ", "サブスクセレクション", "原価（ISP）"],
    ["ゼイキントウノウフキン", "税金等", "原価（NTT）"],
    ["ＮＴＴﾆｼﾆﾎﾝ", "NTT西日本", "入金（NTT）"],
  ])("%s を判定する", (content, name, detail) => {
    expect(matchJishaCarrier(content)).toMatchObject({ name, detail });
  });
  it("対象外の摘要を除外する", () => {
    expect(matchJishaCarrier("振込手数料")).toBeUndefined();
  });
});

describe("自社キャリア事業の送信", () => {
  const messages: { room: string; body: string }[] = [];
  let fail: boolean;
  beforeEach(() => {
    fail = false;
    messages.length = 0;
    vi.stubEnv("CHATWORK_API_TOKEN", "test");
    vi.stubEnv("BUD_JISHA_CARRIER_CHATWORK_ROOM_ID", "");
    vi.stubEnv("GARDEN_NOTICE_CHATWORK_ROOM_ID", gardenRoom);
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
      const room = url.split("/").at(-2)!;
      messages.push({ room, body: (init.body as URLSearchParams).get("body")! });
      return room !== gardenRoom && fail
        ? new Response("error", { status: 503 })
        : Response.json({ message_id: "test" });
    }));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("無効時と10時前は送信せず、10時に対象分を日付順、同日は入金順にまとめて一度送る", async () => {
    const store = mockDb([
      transaction("tax", { content: "ゼイキントウノウフキン", side: "EXPENSE", value: -375402 }),
      transaction("income"),
      transaction("earlier", { date: "2026-12-10", side: "EXPENSE", value: 1000 }),
      transaction("unmatched", { content: "振込手数料" }),
      transaction("same", { first_seen_at: startedAt }),
      transaction("old", { first_seen_at: "2026-12-10T14:59:59.000Z" }),
    ]);
    await runJishaCarrierNotice(store.db, beforeTen);
    expect(store.rpc).not.toHaveBeenCalled();
    store.settings.enabled = false;
    await runJishaCarrierNotice(store.db, ten);
    expect(messages).toEqual([]);
    store.settings.enabled = true;
    await runJishaCarrierNotice(store.db, ten);
    await runJishaCarrierNotice(store.db, ten);
    expect(messages).toEqual([{ room: "433894375", body: "[info][title]自社キャリア事業の入出金がありました[/title]" + [
      "【支払】2026/12/10　ペイジェント　売上（クレカ・コンビニ）　1,000円",
      "【入金】2026/12/11　ペイジェント　売上（クレカ・コンビニ）　342,784円",
      "【支払】2026/12/11　税金等　原価（NTT）　375,402円",
      "一覧：https://garden-os.net/bud/bank?tab=jisha",
    ].join("\n") + "[/info]" }]);
    expect([...store.sent.keys()]).toEqual(["earlier", "income", "tax"]);
    store.rows.push(transaction("later", { first_seen_at: "2026-12-11T01:15:00.000Z" }));
    await runJishaCarrierNotice(store.db, new Date("2026-12-11T01:30:00Z"));
    expect(messages).toHaveLength(2);
    expect(store.sent.has("later")).toBe(true);
  });

  it("送信失敗を記録せず再試行し、Garden に障害と回復を一度ずつ知らせる", async () => {
    const store = mockDb();
    vi.stubEnv("BUD_JISHA_CARRIER_CHATWORK_ROOM_ID", "234574616");
    fail = true;
    await expect(runJishaCarrierNotice(store.db, ten)).rejects.toThrow();
    await expect(runJishaCarrierNotice(store.db, ten)).rejects.toThrow();
    expect(store.sent.size).toBe(0);
    fail = false;
    await runJishaCarrierNotice(store.db, ten);
    await runJishaCarrierNotice(store.db, ten);
    expect(store.sent.size).toBe(1);
    expect(messages.filter(message => message.room === "234574616")).toHaveLength(3);
    expect(messages.filter(message => message.room === gardenRoom).map(message => message.body)).toEqual([
      "自社キャリア事業の入出金通知が失敗しました。次回の同期後に再試行します。",
      "自社キャリア事業の入出金通知が復旧しました。",
    ]);
  });

  it("50件ごとに分割する", async () => {
    const store = mockDb(Array.from({ length: 51 }, (_, i) => transaction(String(i))));
    await runJishaCarrierNotice(store.db, ten);
    expect(messages.map(message => message.body.split("\n").length - 1)).toEqual([50, 1]);
    expect(store.sent.size).toBe(51);
  });
});
