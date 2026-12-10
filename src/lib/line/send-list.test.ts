import { expect, it } from 'vitest';
import { TOMORROW_SHIFT_ACTOR } from "./tomorrow-shift";
import { buildSendList, type BroadcastLog, type StaffMessageLog } from './send-list';

it('自動・手動・予約を新しい順に並べ、分・対象月・本文・種類が合う行をまとめる', () => {
  const manual: BroadcastLog = {
    id: 'manual', title: '一斉連絡', body: '本文', tag_ids: ['tag'], created_by: 'A',
    sent_at: '2026-12-10T01:10:05Z', scheduled_at: null, recipient_count: 1,
    sent_count: 1, failed_count: 0, recipients: null,
  };
  const log: StaffMessageLog = {
    id: '1', shift: 'shift_open', work_date: '2027-01-01', message: '提出のお知らせ',
    sent_at: '2026-12-10T01:11:02Z', employee_id: 'A', employee_number: '001', status: 'sent',
  };
  const rows = buildSendList([
    manual,
    { ...manual, id: 'reserved', scheduled_at: '2026-12-10T00:00:00Z', sent_at: '2026-12-10T00:01:00Z' },
    { ...manual, id: 'contract', created_by: null, sent_at: '2026-12-09T01:00:00Z' },
  ], [
    log,
    { ...log, id: '2', employee_id: 'B', sent_at: '2026-12-10T01:11:59Z', status: 'failed' },
    { ...log, id: '3', sent_at: '2026-12-10T01:12:00Z' },
    { ...log, id: '4', work_date: '2027-02-01' },
    { ...log, id: '5', shift: 'shift_confirm' },
    { ...log, id: '6', message: '別の本文' },
    { ...log, id: '7', status: 'unlinked' },
  ], new Map([['A', '田中'], ['B', '佐藤']]), new Map([['tag', '営業']]));
  expect(rows.map(row => row.method)).toEqual(['自動', '自動', '自動', '手動', '自動', '手動', '予約', '自動']);
  expect(rows[1]).toMatchObject({
    sentAt: '2026-12-10T01:11:59Z', count: 2, sent: 1, failed: 1,
    recipients: [{ name: '田中', ok: true }, { name: '佐藤', ok: false }],
  });
  expect(rows[5]).toMatchObject({ kind: '一斉送信', target: '営業' });
  expect(rows[7]).toMatchObject({ kind: '雇用契約書のお知らせ' });
});

it("明日のシフト連絡を自動として表示し、手動と混在させない", () => {
  const manual: StaffMessageLog = {
    id: "1", shift: "14-21", work_date: "2026-12-11", message: "シフト連絡",
    sent_at: "2026-12-10T01:00:00Z", employee_id: "A", employee_number: "0101", status: "sent",
    sent_by_employee_id: "staff",
  };
  const auto = { ...manual, id: "2", sent_by_employee_id: TOMORROW_SHIFT_ACTOR };
  expect(buildSendList([], [manual, auto], new Map(), new Map())).toMatchObject([
    { method: "手動", kind: "出勤表のシフト連絡", count: 1 },
    { method: "自動", kind: "明日のシフト連絡", count: 1 },
  ]);
});
