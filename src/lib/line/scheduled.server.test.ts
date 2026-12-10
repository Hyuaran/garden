import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Employee } from './tags';

const mocks = vi.hoisted(() => ({ db: vi.fn(), load: vi.fn(), quota: vi.fn(), push: vi.fn(), notice: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ getSupabaseAdmin: mocks.db }));
vi.mock('./tags.server', () => ({ loadLineData: mocks.load, checked: (result: { error: unknown }) => {
  if (result.error) throw result.error;
  return result;
} }));
vi.mock('./staff-client', async importOriginal => ({ ...await importOriginal<typeof import('./staff-client')>(), getLineStaffQuota: mocks.quota, pushLineStaffMessages: mocks.push }));
vi.mock('@/lib/relay/monitor.server', () => ({ sendGardenNotice: mocks.notice }));
import { manageSchedule, runScheduledBroadcasts } from './scheduled.server';

type Row = Record<string, unknown>;
let rows: Row[];
let loseClaim = false;
function database() {
  return { from: () => {
    const filters: ((row: Row) => boolean)[] = [];
    let patch: Row | undefined;
    const query = {
      select: () => query,
      insert: async (value: Row) => { rows.push({ id: 'inserted', ...value }); return { error: null }; },
      update: (value: Row) => { patch = value; return query; },
      eq: (key: string, value: unknown) => { filters.push(row => row[key] === value); return query; },
      in: (key: string, values: unknown[]) => { filters.push(row => values.includes(row[key])); return query; },
      lt: (key: string, value: string) => { filters.push(row => String(row[key]) < value); return query; },
      lte: (key: string, value: string) => { filters.push(row => String(row[key]) <= value); return query; },
      order: () => query,
      then: (resolve: (value: unknown) => unknown) => {
        const matches = loseClaim && patch?.schedule_status === 'sending' ? [] : rows.filter(row => filters.every(filter => filter(row)));
        const data = matches.map(row => {
          if (patch) Object.assign(row, patch);
          return { ...row };
        });
        return Promise.resolve({ data, error: null }).then(resolve);
      },
    };
    return query;
  } };
}
const person = (id: string): Employee => ({ employee_id: id, employee_number: id, name: id,
  employment_type: '正社員', garden_role: 'staff', hire_date: null, termination_date: null,
  is_active: true, line_user_id: `U${id}`, line_link_source: 'self' });
beforeEach(() => {
  vi.resetAllMocks();
  loseClaim = false;
  rows = [{ id: 'one', title: '予約した題名', body: '本文', tag_ids: ['tag'],
    scheduled_at: '2026-11-04T00:00:00.000Z', schedule_status: 'scheduled', updated_at: '2026-11-03T00:00:00.000Z' }];
  mocks.db.mockImplementation(database);
  mocks.load.mockResolvedValue({ employees: [person('new'), { ...person('old'), is_active: false }],
    tags: [{ id: 'tag', kind: 'free' }], members: [{ employee_id: 'new', tag_id: 'tag' }] });
  mocks.quota.mockResolvedValue({ remaining: 1000 });
  mocks.push.mockResolvedValue(undefined);
});
const run = () => runScheduledBroadcasts(new Date('2026-11-04T01:00:00Z'));
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });
it('送信時の名簿とタグで宛先を決め、完了した予約を再送しない', async () => {
  await run();
  expect(mocks.push).toHaveBeenCalledWith(['Unew'], [{ type: 'text', text: '本文' }]);
  expect(rows[0]).toMatchObject({ schedule_status: null, recipient_count: 1, sent_count: 1, failed_count: 0 });
  await run();
  expect(mocks.push).toHaveBeenCalledTimes(1);
});
it('奪えなければ宛先の読み込みも送信もしない', async () => {
  loseClaim = true;
  await run();
  expect(mocks.load).not.toHaveBeenCalled();
  expect(mocks.push).not.toHaveBeenCalled();
});
it.each(['zero', 'quota'])('0人・残り通数不足は送らず失敗にして1回知らせる: %s', async mode => {
  if (mode === 'zero') mocks.load.mockResolvedValue({ employees: [], tags: [], members: [] });
  else mocks.quota.mockResolvedValue({ remaining: 0 });
  await run();
  await run();
  expect(mocks.push).not.toHaveBeenCalled();
  expect(rows[0].schedule_status).toBe('failed');
  expect(rows[0].sent_at).toBeUndefined();
  expect(mocks.notice).toHaveBeenCalledTimes(1);
  expect(mocks.notice.mock.calls[0][0]).toContain('予約した題名');
});
it('一部失敗は結果と送信日時を保存して1回知らせる', async () => {
  rows[0].tag_ids = [];
  const employees = Array.from({ length: 501 }, (_, index) => person(String(index)));
  employees.push({ ...person('shared'), name: '同じLINEの社員', line_user_id: 'U500' });
  mocks.load.mockResolvedValue({ employees, tags: [], members: [] });
  mocks.push.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('failure'));
  await run();
  expect(rows[0]).toMatchObject({ sent_count: 500, failed_count: 1, schedule_status: null });
  expect(mocks.push.mock.calls[1][0]).toEqual(['U500']);
  expect(rows[0].recipients).toEqual(employees.map(({ employee_id, name, line_user_id }) => ({
    employee_id, name, ok: line_user_id !== 'U500',
  })));
  expect(rows[0].sent_at).toBeTruthy();
  expect(mocks.notice).toHaveBeenCalledTimes(1);
});
it('30分以上止まった送信を失敗にし再送しない', async () => {
  rows[0].schedule_status = 'sending';
  await run();
  await run();
  expect(rows[0].schedule_status).toBe('failed');
  expect(mocks.push).not.toHaveBeenCalled();
  expect(mocks.notice).toHaveBeenCalledTimes(1);
});
it.each(['scheduleUpdate', 'scheduleCancel'])('送信中の予約は変更・取り消し不可: %s', async action => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-04T00:00:00Z'));
  rows[0].schedule_status = 'sending';
  await expect(manageSchedule({ action, id: 'one', title: '変更', body: '文', tagIds: [],
    scheduledAt: '2026-11-05T09:00:00+09:00' }, 'actor')).rejects.toThrow('送信中のため変更できません。');
  expect(rows[0].schedule_status).toBe('sending');
});

it('予約と変更で画像と文章の位置を保存し、cronで保存した順に送る', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-04T00:00:00Z'));
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co');
  const base = 'https://example.supabase.co/storage/v1/object/public/line-images/broadcast/00000000-0000-4000-8000-000000000001';
  const image = { url: base + '.png', previewUrl: base + '_preview.jpg' };
  rows = [];
  const draft = { title: 'title', body: 'body', tagIds: [], scheduledAt: '2026-11-05T09:00:00+09:00' };
  await manageSchedule({ action: 'schedule', ...draft, images: [image], text_position: 1 }, 'actor');
  expect(rows[0]).toMatchObject({ messages: null, images: [image], text_position: 1 });
  const updated = { ...image, url: base + '.jpg' };
  await manageSchedule({ action: 'scheduleUpdate', id: 'inserted', ...draft, images: [updated, image], text_position: 1 }, 'actor');
  expect(rows[0]).toMatchObject({ images: [updated, image], text_position: 1 });
  await expect(manageSchedule({ action: 'scheduleUpdate', id: 'inserted', ...draft, images: [updated], text_position: 2 }, 'actor'))
    .rejects.toThrow('送る順を確認してください。');
  await runScheduledBroadcasts(new Date('2026-11-05T01:00:00Z'));
  expect(mocks.push).toHaveBeenCalledWith(['Unew'], [
    { type: 'image', originalContentUrl: updated.url, previewImageUrl: updated.previewUrl },
    { type: 'text', text: 'body' },
    { type: 'image', originalContentUrl: image.url, previewImageUrl: image.previewUrl },
  ]);
});

it('新規予約と変更でカードを保存し、cronで差し込み後も同じ順で送る', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-04T00:00:00Z'));
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co');
  const image = (suffix: number) => {
    const base = 'https://example.supabase.co/storage/v1/object/public/line-images/broadcast/00000000-0000-4000-8000-00000000000' + suffix;
    return { url: base + '.png', previewUrl: base + '_preview.jpg' };
  };
  const first = image(1);
  const second = image(2);
  const messages = [
    { type: 'image', ...first },
    { type: 'text', text: '{名前}さんへ' },
    { type: 'image', ...second },
    { type: 'text', text: '確認をお願いします、{名前}さん' },
  ];
  const draft = { title: 'title', tagIds: [], scheduledAt: '2026-11-05T09:00:00+09:00' };
  rows = [];
  await manageSchedule({ action: 'schedule', ...draft, messages: [...messages].reverse() }, 'actor');
  expect(rows[0]).toMatchObject({ messages: [...messages].reverse(), images: [second, first] });
  await manageSchedule({ action: 'scheduleUpdate', id: 'inserted', ...draft, messages }, 'actor');
  expect(rows[0]).toMatchObject({ messages, body: '{名前}さんへ\n\n確認をお願いします、{名前}さん', images: [first, second] });
  mocks.load.mockResolvedValue({ employees: [{ ...person('new'), name: '山田 花子' }], tags: [], members: [] });
  await runScheduledBroadcasts(new Date('2026-11-05T01:00:00Z'));
  expect(mocks.push).toHaveBeenCalledWith(['Unew'], [
    { type: 'image', originalContentUrl: first.url, previewImageUrl: first.previewUrl },
    { type: 'text', text: '山田さんへ' },
    { type: 'image', originalContentUrl: second.url, previewImageUrl: second.previewUrl },
    { type: 'text', text: '確認をお願いします、山田さん' },
  ]);
});

it('予約を変更した人を記録し、取り消しても行を残す', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-04T00:00:00Z'));
  await manageSchedule({ action: 'scheduleUpdate', id: 'one', title: '変更した題名',
    body: '変更した本文', tagIds: [], scheduledAt: '2026-11-05T10:00:00+09:00' }, 'editor');
  expect(rows[0]).toMatchObject({ title: '変更した題名', body: '変更した本文',
    updated_by: 'editor', scheduled_at: '2026-11-05T01:00:00.000Z', schedule_status: 'scheduled' });
  await manageSchedule({ action: 'scheduleCancel', id: 'one' }, 'cancel-editor');
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ schedule_status: 'canceled', updated_by: 'cancel-editor' });
});
