import { TOMORROW_SHIFT_ACTOR } from "./tomorrow-shift";
import { storedBroadcastMessages, type BroadcastContentRow, type BroadcastMessage } from './broadcast-messages';
import type { BroadcastRecipient } from './tags';

export type SendListRow = {
  id: string;
  sentAt: string;
  title: string;
  method: '手動' | '予約' | '自動';
  kind: string;
  target: string;
  count: number;
  sent: number;
  failed: number;
  recipients: BroadcastRecipient[] | null;
  messages: BroadcastMessage[];
};

export type BroadcastLog = BroadcastContentRow & {
  id: string;
  sent_at: string;
  scheduled_at: string | null;
  created_by: string | null;
  title: string | null;
  tag_ids: string[] | null;
  recipient_count: number;
  sent_count: number;
  failed_count: number;
  recipients: BroadcastRecipient[] | null;
};

export type StaffMessageLog = {
  id: string;
  sent_at: string;
  work_date: string;
  shift: string;
  employee_id: string | null;
  employee_number: string;
  message: string;
  sent_by_employee_id?: string | null;
  status: 'sent' | 'failed' | 'unlinked';
};

const shiftKinds: Record<string, { kind: string; method: SendListRow['method'] }> = {
  shift_open: { kind: 'シフト提出のお知らせ', method: '自動' },
  shift_auto_remind: { kind: 'シフト提出のリマインド', method: '自動' },
  shift_remind: { kind: 'シフト提出のお願い', method: '手動' },
  shift_confirm: { kind: 'シフト確定のお知らせ', method: '手動' },
};

function excerpt(body: string) {
  const chars = Array.from(body.trim().replace(/\s+/g, ' '));
  return chars.length ? chars.slice(0, 30).join('') + (chars.length > 30 ? '…' : '') : '画像';
}

export function buildSendList(
  broadcasts: BroadcastLog[],
  staffMessages: StaffMessageLog[],
  names: ReadonlyMap<string, string>,
  tags: ReadonlyMap<string, string>,
): SendListRow[] {
  const rows = broadcasts.map((row): SendListRow => ({
    id: `broadcast:${row.id}`,
    sentAt: row.sent_at,
    title: row.title?.trim() || excerpt(row.body),
    method: row.created_by === null ? '自動' : row.scheduled_at ? '予約' : '手動',
    kind: row.created_by === null ? '雇用契約書のお知らせ' : '一斉送信',
    target: row.tag_ids?.length ? row.tag_ids.map(id => tags.get(id) ?? '削除済みのタグ').join('、') : '全員',
    count: row.recipient_count,
    sent: row.sent_count,
    failed: row.failed_count,
    recipients: row.recipients,
    messages: storedBroadcastMessages(row),
  }));

  const groups = new Map<string, SendListRow>();
  for (const log of staffMessages) {
    if (log.status === 'unlinked') continue;
    const minute = Math.floor(Date.parse(log.sent_at) / 60_000);
    const tomorrowShift = log.sent_by_employee_id === TOMORROW_SHIFT_ACTOR;
    const key = JSON.stringify([log.shift, log.work_date, log.message, minute, tomorrowShift]);
    let row = groups.get(key);
    if (!row) {
      const source = tomorrowShift ? { kind: "明日のシフト連絡", method: "自動" as const } : Object.hasOwn(shiftKinds, log.shift) ? shiftKinds[log.shift] : {
        kind: log.shift === '試し送り' ? '出勤表の試し送り' : '出勤表のシフト連絡',
        method: '手動' as const,
      };
      row = {
        ...source, id: `staff:${log.id}`, sentAt: log.sent_at,
        title: excerpt(log.message), target: '', count: 0, sent: 0, failed: 0,
        recipients: [], messages: [{ type: 'text', text: log.message }],
      };
      groups.set(key, row);
    }
    if (Date.parse(log.sent_at) > Date.parse(row.sentAt)) row.sentAt = log.sent_at;
    const ok = log.status === 'sent';
    row.count++;
    if (ok) row.sent++;
    else row.failed++;
    row.recipients?.push({
      employee_id: log.id,
      name: (log.employee_id && names.get(log.employee_id)) || log.employee_number || '氏名不明',
      ok,
    });
  }
  return [...rows, ...groups.values()].sort((a, b) => Date.parse(b.sentAt) - Date.parse(a.sentAt));
}
