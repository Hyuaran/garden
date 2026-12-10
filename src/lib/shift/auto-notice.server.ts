import { createHash } from "node:crypto";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { offsetMonth } from "./rules";
import { deadlineText, notifyShift, readMonth, shiftPeople, unsubmittedShiftPeople } from "./service.server";

const actor = "自動";
/** 自動のお知らせは、紙で出して公式 LINE で入力する宮永チーム・石原チームのアルバイトだけに送る */
export const AUTO_NOTICE_TEAMS = ["宮永チーム", "石原チーム"];
export function autoNoticeTarget(p: { employment_type?: string; current_team?: string | null }) {
  return p.employment_type === "アルバイト" && AUTO_NOTICE_TEAMS.includes(p.current_team ?? "");
}
const tokyo = { timeZone: "Asia/Tokyo" };

async function claimNotice(date: string, month: string, shift: "shift_open" | "shift_auto_remind") {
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

export async function runShiftAutoNotice({ now, dryRun }: { now: Date; dryRun: boolean }) {
  const date = now.toLocaleDateString("sv-SE", tokyo);
  const day = Number(date.slice(8));
  const month = offsetMonth(date.slice(0, 7), 1);
  const kind = day === 1 ? "shift_open" : [13, 14, 15].includes(day) ? "shift_auto_remind" : null;
  const result = { kind, month, sent: 0, failed: 0, unlinked: 0, skipped: true };
  const preview = { targetCount: 0, names: [] as string[] };
  if (!kind) return dryRun ? { ...result, ...preview } : result;

  const data = await readMonth(month);
  if (data.confirmation?.confirmed_at) return dryRun ? { ...result, ...preview } : result;

  const eligible = (await shiftPeople(month)).filter(autoNoticeTarget);
  const people = kind === "shift_open" ? eligible : unsubmittedShiftPeople(eligible, data.submissions);
  if (dryRun) {
    return { ...result, targetCount: people.length, names: people.map(person => person.name) };
  }
  if (!people.length || !(await claimNotice(date, month, kind))) return result;

  const label = `${Number(month.slice(5))}月`;
  const due = day === 15 ? "本日23:59が締切です。" : `締切は${deadlineText(month)} です。`;
  const text = kind === "shift_open"
    ? `${label}のシフトの提出ができるようになりました。${due}\nシフトの希望を紙に書いてリーダーへ提出し、承認を受けたら、公式LINEのメニューの［シフト］から入力してください。`
    : `${label}のシフトがまだ提出されていません。${due}\nリーダーの承認を受けたら、公式LINEのメニューの［シフト］から提出してください。`;
  return { ...result, ...(await notifyShift(month, people, actor, { shift: kind, text })), skipped: false };
}
