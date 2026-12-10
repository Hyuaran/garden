import { beforeEach, expect, it, vi } from 'vitest';
import type { Employee } from './tags';

const mocks = vi.hoisted(() => ({
  load: vi.fn(), from: vi.fn(), push: vi.fn(), notice: vi.fn(),
}));
vi.mock('@/lib/supabase/admin', () => ({ getSupabaseAdmin: () => ({ from: mocks.from }) }));
vi.mock('./tags.server', () => ({
  loadLineData: mocks.load,
  checked: (result: { error: unknown }) => {
    if (result.error) throw result.error;
    return result;
  },
}));
vi.mock('./staff-client', async importOriginal => ({
  ...await importOriginal<typeof import('./staff-client')>(),
  pushLineStaffMessages: mocks.push,
}));
vi.mock('@/lib/relay/monitor.server', () => ({ sendGardenNotice: mocks.notice }));

import { firstContractNoticeBusinessDay, runContractNotice } from './contract-notice.server';

const person: Employee = {
  employee_id: 'one', employee_number: '1', name: '社員', employment_type: '正社員',
  garden_role: 'staff', hire_date: null, termination_date: null, is_active: true,
  line_user_id: 'Uone', line_link_source: 'self',
};
const template = {
  id: 'template', label: '雇用契約書のお知らせ', title: '{年}年{月}月',
  body: '本文 {月}', tags: [{ kind: 'free', name: '契約対象' }], sort: 0,
};
const data = {
  templates: [template], employees: [person],
  tags: [{ id: 'tag', kind: 'free', name: '契約対象' }],
  members: [{ employee_id: 'one', tag_id: 'tag', source: 'manual' }],
};

const history = vi.fn();
const insert = vi.fn();
const save = vi.fn();
const eq = vi.fn();
const gte = vi.fn();
const lt = vi.fn();

beforeEach(() => {
  vi.resetAllMocks();
  const query = { eq, gte, lt, limit: history };
  eq.mockReturnValue(query);
  gte.mockReturnValue(query);
  lt.mockReturnValue(query);
  history.mockResolvedValue({ data: [], error: null });
  insert.mockResolvedValue({ error: null });
  save.mockReturnValue({ eq: vi.fn().mockResolvedValue({ error: null }) });
  mocks.from.mockReturnValue({ select: () => query, insert, update: save });
  mocks.load.mockResolvedValue(data);
});

const run = (dryRun = false, date = '2027-01-04T05:00:00Z') =>
  runContractNotice({ now: new Date(date), dryRun });

it.each([
  ['2027-01', '2027-01-04'],
  ['2026-11', '2026-11-02'],
  ['2027-05', '2027-05-06'],
  ['2026-08', '2026-08-03'],
])('%s の初営業日は %s', (month, date) => {
  expect(firstContractNoticeBusinessDay(month)).toBe(date);
});

it('2営業日目はデータを読まず送信しない', async () => {
  expect(await run(false, '2027-01-05T05:00:00Z')).toEqual({ skipped: true });
  expect(mocks.load).not.toHaveBeenCalled();
  expect(mocks.push).not.toHaveBeenCalled();
});

it('日本時間の同月に同じ題名が送信済みなら送信しない', async () => {
  history.mockResolvedValue({ data: [{ id: 'manual' }], error: null });
  expect(await run()).toEqual({ skipped: true });
  expect(eq).toHaveBeenCalledWith('title', '2027年1月');
  expect(gte).toHaveBeenCalledWith('sent_at', '2026-12-31T15:00:00.000Z');
  expect(lt).toHaveBeenCalledWith('sent_at', '2027-01-31T15:00:00.000Z');
  expect(insert).not.toHaveBeenCalled();
  expect(mocks.push).not.toHaveBeenCalled();
});

it('送信時の定型文とタグを使い、送信結果を履歴に保存する', async () => {
  await run(true);
  mocks.load.mockResolvedValue({ ...data, templates: [{ ...template, body: '更新後 {年}/{月}' }] });
  expect(await run()).toEqual({ skipped: false, sent: 1, failed: 0 });
  expect(insert).toHaveBeenCalledWith(expect.objectContaining({
    title: '2027年1月', body: '更新後 2027/1', tag_ids: ['tag'], recipient_count: 1,
    images: [], created_by: null, sent_at: '2027-01-04T05:00:00.000Z',
  }));
  expect(mocks.push).toHaveBeenCalledWith(['Uone'], [{ type: 'text', text: '更新後 2027/1' }]);
  expect(save).toHaveBeenCalledWith({
    sent_count: 1, failed_count: 0, recipients: [{ employee_id: 'one', name: '社員', ok: true }],
  });
});

it('同時実行で既存の送信権と競合したら送信しない', async () => {
  insert.mockResolvedValueOnce({ error: { code: '23505' } });
  expect(await run()).toEqual({ skipped: true });
  expect(mocks.push).not.toHaveBeenCalled();
});

it.each([
  [{ tags: [] }, '定型文のタグ「契約対象」が見つかりません。'],
  [{ templates: [] }, '定型文「雇用契約書のお知らせ」が見つかりません。'],
])('定型文の設定に問題があれば Garden 通知を1通送る', async (override, reason) => {
  mocks.load.mockResolvedValue({ ...data, ...override });
  await expect(run()).rejects.toThrow(reason);
  expect(mocks.notice).toHaveBeenCalledExactlyOnceWith(
    `[info][title]雇用契約書のお知らせを自動で送れませんでした[/title]${reason}公式 LINE の一斉送信で定型文を直してください。[/info]`,
    expect.any(AbortSignal),
  );
  expect(insert).not.toHaveBeenCalled();
  expect(mocks.push).not.toHaveBeenCalled();
});

it('dry は日本時間で判定し、履歴や外部に書き込まない', async () => {
  expect(await run(true, '2027-01-03T15:00:00Z')).toEqual({
    businessDay: true, title: '2027年1月', body: '本文 1', targetCount: 1, names: ['社員'],
  });
  expect(mocks.load).toHaveBeenCalledWith(false);
  expect(mocks.from).not.toHaveBeenCalled();
  expect(mocks.push).not.toHaveBeenCalled();
  expect(mocks.notice).not.toHaveBeenCalled();
});

it('dry の設定エラーでは Garden 通知も送らない', async () => {
  mocks.load.mockResolvedValue({ ...data, tags: [] });
  await expect(run(true)).rejects.toThrow('契約対象');
  expect(mocks.notice).not.toHaveBeenCalled();
  expect(mocks.push).not.toHaveBeenCalled();
});
