import { createHash } from "node:crypto";
import { readShukkinMembers } from "@/app/system/forms/shukkin/_lib/members.server";
import { readShukkinKotSchedule } from "@/app/system/forms/shukkin/_lib/kot-schedule.server";
import { buildLineShiftBlocks, tomorrowJst } from "@/app/system/forms/shukkin/_lib/shukkin";
import { isShukkinLineLinked, loadEmployees, sendShukkinLineBlocks } from "@/lib/line/shukkin-send.server";
import { TOMORROW_SHIFT_ACTOR } from "@/lib/line/tomorrow-shift";
import { sendGardenNotice } from "@/lib/relay/monitor.server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

async function claimNotice(date: string) {
  const hash = createHash("sha256").update(`line-tomorrow-shift/${date}`).digest("hex");
  const id = `${hash.slice(0, 8)}-${hash.slice(8, 12)}-${hash.slice(12, 16)}-${hash.slice(16, 20)}-${hash.slice(20, 32)}`;
  const { data, error } = await getSupabaseAdmin().from("system_line_staff_message")
    .upsert({
      id, work_date: date, shift: TOMORROW_SHIFT_ACTOR, employee_number: "",
      message: "自動通知の実行枠", status: "unlinked", sent_by_employee_id: TOMORROW_SHIFT_ACTOR,
    }, { onConflict: "id", ignoreDuplicates: true }).select("id");
  if (error) throw error;
  return Boolean(data?.length);
}

async function prepareNotice(date: string) {
  const members = await readShukkinMembers();
  const rows = await readShukkinKotSchedule(date, members);
  const lineBlocks = buildLineShiftBlocks({ rows, members, date });
  const blocks = lineBlocks.map(({ shift, people, message }) => ({
    shift, employeeNumbers: people.map((person) => person.employeeNumber), message,
  }));
  const employees = await loadEmployees(blocks.flatMap((block) => block.employeeNumbers));
  const preview = lineBlocks.map(({ shift, people, recipients, message }) => ({
    shift,
    names: people.flatMap((person, index) =>
      isShukkinLineLinked(employees.get(person.employeeNumber)) ? [recipients[index].slice(person.employeeNumber.length + 1)] : []),
    message,
  }));
  return { blocks, employees, preview };
}

export async function runTomorrowShiftNotice({ now, dryRun, date = tomorrowJst(now) }: {
  now: Date;
  dryRun: boolean;
  date?: string;
}) {
  const prepared = await prepareNotice(date).catch(async (error: unknown) => {
    if (!dryRun && await claimNotice(date)) {
      await sendGardenNotice(
        `[info][title]明日のシフト連絡を自動で送れませんでした[/title]${date}の分。System の出勤表から手で送ってください。[/info]`,
        AbortSignal.timeout(15_000),
      );
    }
    throw error;
  });
  const { blocks, employees, preview } = prepared;
  if (dryRun) return { date, blocks: preview, targetCount: preview.reduce((total, block) => total + block.names.length, 0) };
  if (!blocks.length || !await claimNotice(date)) return { date, ok: true, skipped: true };

  const result = await sendShukkinLineBlocks({ workDate: date, blocks, employeeMap: employees, actor: TOMORROW_SHIFT_ACTOR });
  return { date, ok: result.ok, skipped: false, sent: result.sent.length, failed: result.failed.length, unlinked: result.unlinked.length };
}
