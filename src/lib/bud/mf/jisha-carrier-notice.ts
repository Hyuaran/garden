import type { SupabaseClient } from "@supabase/supabase-js";
import { ChatworkClient } from "@/lib/chatwork/client";

const RULES = [
  { keywords: ["アルマリオ"], name: "アルマリオ", detail: "原価売上" },
  { keywords: ["イミツシヨン"], name: "イミッション", detail: "原価売上" },
  { keywords: ["ペイジエント"], name: "ペイジェント", detail: "売上（クレカ・コンビニ）" },
  { keywords: ["UFJフアクタ", "ユ-エフジエイフアクタ"], name: "UFJファクター", detail: "売上（口座振替）" },
  { keywords: ["ネオグリフ"], name: "ネオグリフ", detail: "売上/原価（月額Pay）" },
  { keywords: ["サブスクセレクシヨン"], name: "サブスクセレクション", detail: "原価（ISP）" },
  { keywords: ["ゼイキントウ"], name: "税金等", detail: "原価（NTT）" },
  { keywords: ["NTTニシニホン"], name: "NTT西日本", detail: "入金（NTT）" },
];
const SETTINGS = "bud_jisha_carrier_notice_settings";
const PAGE_SIZE = 1000;
const MESSAGE_SIZE = 50;
const tokyoHour = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tokyo", hour: "numeric", hourCycle: "h23" });
const yen = new Intl.NumberFormat("ja-JP");

export function matchJishaCarrier(content: string) {
  const normalized = content.normalize("NFKC").toUpperCase();
  return RULES.find(rule => rule.keywords.some(keyword => normalized.includes(keyword)));
}

type Transaction = {
  mf_transaction_id: string;
  date: string;
  content: string;
  value: number;
  side: "INCOME" | "EXPENSE";
};

function noticeLines(rows: Transaction[]) {
  return rows.flatMap(row => {
    const rule = matchJishaCarrier(row.content);
    if (!rule) return [];
    const label = row.side === "INCOME" ? "入金" : "支払";
    return [{
      id: row.mf_transaction_id,
      line: `【${label}】${row.date.replaceAll("-", "/")}　${rule.name}　${rule.detail}　${yen.format(Math.abs(row.value))}円`,
    }];
  });
}

function checked<T>(result: { data: T; error: unknown }): T {
  if (result.error) throw result.error;
  return result.data;
}

async function sendMessage(room: string, message: string, deadline: AbortSignal) {
  const token = process.env.CHATWORK_API_TOKEN;
  if (!token) throw new Error("Chatwork の通知設定がありません");
  const signal = AbortSignal.any([deadline, AbortSignal.timeout(15_000)]);
  await new ChatworkClient(token, {
    fetchImpl: (input, init) => fetch(input, { ...init, signal }),
  }).sendMessage(room, message);
}

export async function runJishaCarrierNotice(db: SupabaseClient, now = new Date()) {
  if (Number(tokyoHour.format(now)) < 10) return;

  const token = crypto.randomUUID();
  const deadline = AbortSignal.timeout(60_000);
  const [claim] = checked(await db.rpc("bud_jisha_carrier_claim", { p_token: token })
    .abortSignal(AbortSignal.timeout(15_000))) as { failure_notified: boolean }[];
  if (!claim) return;

  const updateSettings = async (values: Record<string, unknown>) => {
    checked(await db.from(SETTINGS).update(values).eq("id", 1).eq("lease_token", token)
      .abortSignal(AbortSignal.timeout(15_000)));
  };
  const notifyGarden = async (failed: boolean) => {
    const room = process.env.GARDEN_NOTICE_CHATWORK_ROOM_ID;
    if (!room) throw new Error("Garden の通知先が設定されていません");
    const status = failed ? "失敗しました。次回の同期後に再試行します。" : "復旧しました。";
    await sendMessage(room, `自社キャリア事業の入出金通知が${status}`, AbortSignal.timeout(15_000));
    await updateSettings({ failure_notified: failed });
  };

  try {
    try {
      const lines: ReturnType<typeof noticeLines> = [];
      for (let offset = 0; ; offset += PAGE_SIZE) {
        const rows = checked(await db.from("bud_jisha_carrier_pending")
          .select("mf_transaction_id,date,content,value,side")
          .lte("first_seen_at", now.toISOString())
          .order("date").order("side", { ascending: false }).order("mf_transaction_id")
          .range(offset, offset + PAGE_SIZE - 1).abortSignal(deadline)) as Transaction[];
        lines.push(...noticeLines(rows));
        if (rows.length < PAGE_SIZE) break;
      }
      const room = process.env.BUD_JISHA_CARRIER_CHATWORK_ROOM_ID?.trim() || "433894375";
      for (let offset = 0; offset < lines.length; offset += MESSAGE_SIZE) {
        const batch = lines.slice(offset, offset + MESSAGE_SIZE);
        // Chatwork の枠（タイトルつき）で送る（12/11 東海林さん）。
        const message = "[info][title]自社キャリア事業の入出金がありました[/title]" + [
          ...batch.map(row => row.line),
          "一覧：https://garden-os.net/bud/bank?tab=jisha",
        ].join("\n") + "[/info]";
        await sendMessage(room, message, deadline);
        checked(await db.from("bud_jisha_carrier_notices").insert(
          batch.map(row => ({ mf_transaction_id: row.id, message })),
        ).abortSignal(AbortSignal.timeout(15_000)));
      }
    } catch (error) {
      if (!claim.failure_notified) await notifyGarden(true);
      throw error;
    }
    if (claim.failure_notified) await notifyGarden(false);
  } finally {
    await updateSettings({ lease_token: null, lease_until: null });
  }
}
