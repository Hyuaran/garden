import { createHash } from 'node:crypto';
import { fillTemplate, templateTagIds } from '@/app/system/line/broadcast-templates';
import { sendGardenNotice } from '@/lib/relay/monitor.server';
import { monthDays, offsetMonth, weekend } from '@/lib/shift/rules';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { sendBroadcastRecipients } from './broadcast-recipients.server';
import { broadcastMessages } from './staff-client';
import { recipients } from './tags';
import { checked, loadLineData } from './tags.server';

const label = '雇用契約書のお知らせ';

export function firstContractNoticeBusinessDay(month: string) {
  return monthDays(month).find(date => {
    const day = date.slice(5);
    const yearEndClosure = day <= '01-03' || day >= '12-29';
    return !yearEndClosure && !weekend(date);
  });
}

async function templateError(message: string, dryRun: boolean): Promise<never> {
  if (!dryRun) {
    await sendGardenNotice(
      `[info][title]${label}を自動で送れませんでした[/title]${message}公式 LINE の一斉送信で定型文を直してください。[/info]`,
      AbortSignal.timeout(15_000),
    );
  }
  throw new Error(message);
}

export async function runContractNotice({ now, dryRun }: { now: Date; dryRun: boolean }) {
  const today = now.toLocaleDateString('sv-SE', { timeZone: 'Asia/Tokyo' });
  const month = today.slice(0, 7);
  const businessDay = today === firstContractNoticeBusinessDay(month);
  if (!businessDay && !dryRun) return { skipped: true };

  const { templates, tags, employees, members } = await loadLineData(!dryRun);
  const template = templates.find(row => row.label === label);
  if (!template) return templateError(`定型文「${label}」が見つかりません。`, dryRun);

  const title = fillTemplate(template.title, now);
  const body = fillTemplate(template.body, now);
  const db = getSupabaseAdmin();
  if (!dryRun) {
    const start = new Date(`${month}-01T00:00:00+09:00`).toISOString();
    const end = new Date(`${offsetMonth(month, 1)}-01T00:00:00+09:00`).toISOString();
    const { data } = checked(await db.from('system_line_broadcast').select('id')
      .eq('title', title).gte('sent_at', start).lt('sent_at', end).limit(1));
    if (data?.length) return { skipped: true };
  }

  const { ids: tagIds, missing } = templateTagIds(template, tags);
  if (missing.length) return templateError(`定型文のタグ「${missing.join('」「')}」が見つかりません。`, dryRun);

  const people = recipients(employees, tagIds, tags, members);
  const ids = [...new Set(people.map(person => person.line_user_id!))].sort();
  if (dryRun) return { businessDay, title, body, targetCount: ids.length, names: people.map(person => person.name) };
  if (!ids.length) return { skipped: true };

  // 同じ月・題名の自動実行は、履歴の主キーで送信権を確保する。
  // 手動送信と同じく先に sent_at を記録し、中断後の再実行で二重送信を防ぐ。
  const id = createHash('sha256').update(JSON.stringify(['line-contract-notice', month, title]))
    .digest('hex').slice(0, 32).replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
  const claim = await db.from('system_line_broadcast').insert({
    id, title, body, tag_ids: tagIds, recipient_count: ids.length,
    created_by: null, images: [], sent_at: now.toISOString(),
  });
  if (claim.error?.code === '23505') return { skipped: true };
  checked(claim);

  const result = await sendBroadcastRecipients(people, ids, broadcastMessages(body));
  checked(await db.from('system_line_broadcast').update(result).eq('id', id));
  return { skipped: false, sent: result.sent_count, failed: result.failed_count };
}
