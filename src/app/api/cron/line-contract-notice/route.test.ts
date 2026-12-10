import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const run = vi.hoisted(() => vi.fn());
vi.mock('@/lib/line/contract-notice.server', () => ({ runContractNotice: run }));

import { GET } from './route';

function request(query = '', authorization = 'Bearer test-secret') {
  return new Request(`http://localhost/api/cron/line-contract-notice${query}`, {
    headers: { authorization },
  });
}

beforeEach(() => {
  vi.stubEnv('CRON_SECRET', 'test-secret');
  run.mockReset().mockResolvedValue({ skipped: true });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

it('認証に失敗したら実行しない', async () => {
  expect((await GET(request('', 'Bearer unauthorized'))).status).toBe(401);
  expect(run).not.toHaveBeenCalled();
});

it('dry の日付指定を日本時間14時として扱う', async () => {
  expect((await GET(request('?dry=1&date=2027-01-04'))).status).toBe(200);
  expect(run).toHaveBeenCalledWith({ dryRun: true, now: new Date('2027-01-04T05:00:00Z') });
});

it('dry の存在しない日付を拒否する', async () => {
  expect((await GET(request('?dry=1&date=2027-02-30'))).status).toBe(400);
  expect(run).not.toHaveBeenCalled();
});

it('通常実行では実行時の日時を使う', async () => {
  vi.useFakeTimers();
  const now = new Date('2027-01-05T05:00:00Z');
  vi.setSystemTime(now);
  expect((await GET(request('?date=2027-01-04'))).status).toBe(200);
  expect(run).toHaveBeenCalledWith({ dryRun: false, now });
});
