import { afterEach, expect, it, vi } from "vitest";
import { GET } from "./route";
import { sendPendingShiftChanges } from "@/lib/shift/change.server";

vi.mock("@/lib/shift/change.server", () => ({ sendPendingShiftChanges: vi.fn() }));
afterEach(() => { vi.clearAllMocks(); vi.unstubAllEnvs(); });

it("認証できない定期呼び出しでは送信処理を呼ばない", async () => {
  vi.stubEnv("CRON_SECRET", "example");
  const response = await GET(new Request("http://localhost/api/cron/shift-change-pending"));
  expect(response.status).toBe(401);
  expect(sendPendingShiftChanges).not.toHaveBeenCalled();
});

it("認証できた定期呼び出しだけ送信件数を返す", async () => {
  vi.stubEnv("CRON_SECRET", "example");
  vi.mocked(sendPendingShiftChanges).mockResolvedValue({ sent: 1, failed: 0 });
  const response = await GET(new Request("http://localhost/api/cron/shift-change-pending", {
    headers: { Authorization: "Bearer example" },
  }));
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ sent: 1, failed: 0 });
});
