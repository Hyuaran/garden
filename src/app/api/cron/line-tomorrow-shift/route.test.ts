import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { runTomorrowShiftNotice } from "@/lib/shift/tomorrow-notice.server";
import { GET, maxDuration } from "./route";

vi.mock("@/lib/shift/tomorrow-notice.server", () => ({ runTomorrowShiftNotice: vi.fn() }));

function request(query: string, token = "test-secret") {
  return new Request("https://example.test/api/cron/line-tomorrow-shift" + query, {
    headers: { authorization: "Bearer " + token },
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("CRON_SECRET", "test-secret");
  vi.mocked(runTomorrowShiftNotice).mockResolvedValue({ date: "2026-12-11", ok: true, skipped: true });
});
afterEach(() => vi.unstubAllEnvs());

it("cron の Bearer 認証を要求する", async () => {
  expect((await GET(request("", "wrong"))).status).toBe(401);
  expect(runTomorrowShiftNotice).not.toHaveBeenCalled();
});

it("dry run の date を対象日として使う", async () => {
  expect(maxDuration).toBeGreaterThanOrEqual(120);
  expect((await GET(request("?dry=1&date=2026-12-11"))).status).toBe(200);
  expect(runTomorrowShiftNotice).toHaveBeenCalledWith({
    now: expect.any(Date), dryRun: true, date: "2026-12-11",
  });
});

it("dry run の存在しない日付を拒否する", async () => {
  expect((await GET(request("?dry=1&date=2026-02-30"))).status).toBe(400);
  expect(runTomorrowShiftNotice).not.toHaveBeenCalled();
});

it("通常実行では date を無視する", async () => {
  expect((await GET(request("?date=2026-12-15"))).status).toBe(200);
  expect(runTomorrowShiftNotice).toHaveBeenCalledWith({ now: expect.any(Date), dryRun: false, date: undefined });
});
