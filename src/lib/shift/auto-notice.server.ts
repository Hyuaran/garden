import { createHash } from "node:crypto";
import { ChatworkClient } from "@/lib/chatwork";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { offsetMonth } from "./rules";
import { deadlineText, notifyShift, readMonth, shiftPeople, unsubmittedShiftPeople } from "./service.server";
import type { ShiftEmployee } from "./eligibility";

const actor = "自動";
/** 自動のお知らせは、紙で出して公式 LINE で入力する宮永チーム・石原チームのアルバイトだけに送る */
export const AUTO_NOTICE_TEAMS = ["宮永チーム", "石原チーム"];
export function autoNoticeTarget(p: { employment_type?: string; current_team?: string | null }) {
  return p.employment_type === "アルバイト" && AUTO_NOTICE_TEAMS.includes(p.current_team ?? "");
}
const tokyo = { timeZone: "Asia/Tokyo" };

export async function claimNotice(date: string, month: string, shift:
  "shift_open" | "shift_auto_remind" | "shift_unsubmitted_chatwork" |
  "shift_change_report_weekly" | "shift_change_report_monthly") {
  // 全インスタンスで同じ主キーを使い、送信前にその日の実行枠を確保する。
  const hash = createHash("sha256").update(`shift-auto-notice/${date}/${shift}`).digest("hex");
  const id = `${hash.slice(0, 8)}-${hash.slice(8, 12)}-${hash.slice(12, 16)}-${hash.slice(16, 20)}-${hash.slice(20, 32)}`;
  const result = await getSupabaseAdmin()
    .from("system_line_staff_message")
    .upsert({
      id,
      work_date: month + "-01",
      shift,
      employee_number: "",
      message: "自動通知の実行枠",
      status: "unlinked",
      sent_by_employee_id: actor,
    }, { onConflict: "id", ignoreDuplicates: true })
    .select("id");
  if (result.error) throw result.error;
  return Boolean(result.data?.length);
}

/** Chatwork（HRグループ【共有】）へ送る未提出の一覧。チームごとに名前を並べる。0人なら「全員提出済み」 */
export function unsubmittedChatworkText(month: string, people: ShiftEmployee[], date: string, afterDeadline: boolean, time = "10:00") {
  const label = `${Number(month.slice(5))}月`;
  const at = `${Number(date.slice(5, 7))}/${Number(date.slice(8))} ${time} 時点`;
  const title = afterDeadline ? `${label}のシフト 締切までに提出がなかった人（${at}）` : `${label}のシフト 未提出の人（${at}）`;
  if (!people.length) return `[info][title]${title}[/title]全員提出済みです。[/info]`;
  const lines = AUTO_NOTICE_TEAMS.flatMap(team => {
    const names = people.filter(p => p.current_team === team).map(p => p.name.trim().split(/[\s　]+/).join(" "));
    return names.length ? [`＜${team}＞`, names.join("、")] : [];
  });
  const tail = afterDeadline || time !== "10:00" ? "" : "\n未提出の人には公式 LINE でリマインドを送りました。";
  return `[info][title]${title}[/title]締切：${deadlineText(month)}\n${lines.join("\n")}${tail}[/info]`;
}

export async function sendShiftChatwork(text: string, room = process.env.SHIFT_CHANGE_CHATWORK_ROOM_ID || process.env.CHATWORK_DEV_ROOM_ID || "433894375") {
  await new ChatworkClient(process.env.CHATWORK_API_TOKEN ?? "", {
    fetchImpl: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(15_000) }),
  }).sendMessage(room, text);
}

export async function runShiftAutoNotice({ now, dryRun }: { now: Date; dryRun: boolean }) {
  const date = now.toLocaleDateString("sv-SE", tokyo);
  const day = Number(date.slice(8));
  const month = offsetMonth(date.slice(0, 7), 1);
  // 15日の21:00（締切の3時間前）は、まだ出していない人がいるときだけ Chatwork へもう一度送る（LINE は送らない）
  const evening = day === 15 && Number(now.toLocaleString("en-US", { ...tokyo, hour: "numeric", hour12: false })) >= 20;
  const kind = evening ? null : day === 1 ? "shift_open" : [13, 14, 15].includes(day) ? "shift_auto_remind" : null;
  const listDay = [13, 14, 15, 16].includes(day);
  const result = { kind, month, sent: 0, failed: 0, unlinked: 0, skipped: true, chatwork: null as null | "sent" | "failed" };
  const preview = { targetCount: 0, names: [] as string[], chatworkText: null as string | null };
  if (!kind && !listDay) return dryRun ? { ...result, ...preview } : result;

  const data = await readMonth(month);
  if (data.confirmation?.confirmed_at) return dryRun ? { ...result, ...preview } : result;

  const eligible = (await shiftPeople(month)).filter(autoNoticeTarget);
  const unsubmitted = unsubmittedShiftPeople(eligible, data.submissions);
  const people = kind === "shift_open" ? eligible : kind ? unsubmitted : [];
  const chatworkText = listDay && !(evening && !unsubmitted.length)
    ? unsubmittedChatworkText(month, unsubmitted, date, day === 16, evening ? "21:00" : "10:00") : null;
  if (dryRun) {
    return { ...result, targetCount: people.length, names: people.map(person => person.name), chatworkText };
  }

  let out = { ...result };
  if (kind && people.length && await claimNotice(date, month, kind)) {
    const label = `${Number(month.slice(5))}月`;
    const due = day === 15 ? "本日23:59が締切です。" : `締切は${deadlineText(month)} です。`;
    const text = kind === "shift_open"
      ? `${label}のシフトの提出ができるようになりました。${due}\nシフトの希望を紙に書いてリーダーへ提出し、承認を受けたら、公式LINEのメニューの［シフト］から入力してください。`
      : `${label}のシフトがまだ提出されていません。${due}\nリーダーの承認を受けたら、公式LINEのメニューの［シフト］から提出してください。`;
    out = { ...out, ...(await notifyShift(month, people, actor, { shift: kind, text })), skipped: false };
  }
  // 全員提出済みの知らせはその月に1回だけ（13日に全員そろったら、14・15・16日は Chatwork も送らない）
  const chatworkKey = unsubmitted.length ? (evening ? `${date}/21:00` : date) : `${month}/全員提出済み`;
  if (chatworkText && await claimNotice(chatworkKey, month, "shift_unsubmitted_chatwork")) {
    try {
      await sendShiftChatwork(chatworkText);
      out.chatwork = "sent";
    } catch {
      out.chatwork = "failed";
    }
  }
  return out;
}
