import { expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdmin: vi.fn() }));
vi.mock("@/app/root/_lib/kot-api", () => ({ fetchKotEmployeeByCode: vi.fn() }));
vi.mock("@/lib/relay/queue.server", () => ({ enqueueRelayJob: vi.fn(), getRelayHeartbeat: vi.fn(), isRelayAlive: vi.fn(), waitRelayJob: vi.fn() }));
import { kotNote } from "./kot-push.server";
it("KOT の備考は改行をまとめて1行・200字まで", () => {
  expect(kotNote("【欠勤】体調不良のため")).toBe("【欠勤】体調不良のため");
  expect(kotNote("【欠勤】体調不良\nのため\t")).toBe("【欠勤】体調不良 のため");
  expect(kotNote("あ".repeat(250))).toHaveLength(200);
});
