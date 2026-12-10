import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { GET, maxDuration } from "./route";
import { runShiftAutoNotice } from "@/lib/shift/auto-notice.server";

vi.mock("@/lib/shift/auto-notice.server", () => ({ runShiftAutoNotice: vi.fn() }));

const request = (query: string, token = "test-secret") => new Request(
  `https://example.test/api/cron/shift-auto-notice${query}`,
  { headers: { authorization: `Bearer ${token}` } },
);

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("CRON_SECRET", "test-secret");
  vi.mocked(runShiftAutoNotice).mockResolvedValue({
    kind: null, month: "2027-01", sent: 0, failed: 0, unlinked: 0, skipped: true, chatwork: null,
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

it("認証を要求する", async () => {
  expect((await GET(request("?dry=1", "wrong"))).status).toBe(401);
  expect(runShiftAutoNotice).not.toHaveBeenCalled();
});

it("dry runの日付指定を日本時間として使う", async () => {
  expect(maxDuration).toBe(120);
  expect((await GET(request("?dry=1&date=2026-12-15"))).status).toBe(200);
  expect(runShiftAutoNotice).toHaveBeenCalledWith({ now: new Date("2026-12-14T15:00:00Z"), dryRun: true });
});

it("dry runの存在しない日付を拒否する", async () => {
  expect((await GET(request("?dry=1&date=2026-02-30"))).status).toBe(400);
  expect(runShiftAutoNotice).not.toHaveBeenCalled();
});

it("通常実行では指定日を使わない", async () => {
  vi.useFakeTimers();
  const now = new Date("2026-12-10T00:00:00+09:00");
  vi.setSystemTime(now);
  expect((await GET(request("?date=2026-12-15"))).status).toBe(200);
  expect(runShiftAutoNotice).toHaveBeenCalledWith({ now, dryRun: false });
});
