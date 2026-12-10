import { expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ permission: vi.fn(), from: vi.fn() }));
vi.mock('@/lib/auth/view-permission.server', () => ({
  viewPermissionContext: async () => ({ viewer: { employeeId: 'viewer' } }),
  canReadSystemScope: mocks.permission,
}));
vi.mock('@/lib/supabase/admin', () => ({ getSupabaseAdmin: () => ({ from: mocks.from }) }));

import { GET } from './route';
import { loadLineData } from '@/lib/line/tags.server';

it('送信一覧のタブに閲覧権限がなければ送信記録を読まない', async () => {
  mocks.permission.mockResolvedValue(false);
  expect((await GET()).status).toBe(403);
  expect(mocks.permission).toHaveBeenCalledWith('system-line', 'send-list', { employeeId: 'viewer' });
  expect(mocks.from).not.toHaveBeenCalled();
});

it('一斉送信の履歴は作成者のある送信済みの行だけを読む', async () => {
  const not = vi.fn(() => query);
  const query = {
    select: () => query, order: () => query, not,
    range: async () => ({ data: [], error: null }),
    limit: async () => ({ data: [{ title: '手動送信' }], error: null }),
  };
  mocks.from.mockReturnValue(query);
  const { history } = await loadLineData(false);
  expect(not.mock.calls).toEqual([['sent_at', 'is', null], ['created_by', 'is', null]]);
  expect(history).toEqual([{ title: '手動送信' }]);
});
