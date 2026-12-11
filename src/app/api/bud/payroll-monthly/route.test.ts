import { beforeEach, expect, it, vi } from "vitest";
import { POST } from "./route";

const db = vi.hoisted(() => ({
  from: vi.fn(),
  rpc: vi.fn(),
}));
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdmin: () => db }));
vi.mock("@/lib/auth/bud-view.server", () => ({ budViewResponse: async () => null }));
vi.mock("@/lib/auth/view-permission.server", () => ({
  viewPermissionContext: async () => ({ viewer: { role: "manager" }, userId: "user", name: "試験" }),
}));

const month = "2026-11-01";
beforeEach(() => {
  vi.clearAllMocks();
  db.from.mockImplementation((table: string) => {
    if (table === "bud_payroll_revision") return {
      select: () => ({ single: async () => ({ data: { revision: 1 } }) }),
    };
    if (table === "bud_payroll_months") return {
      select: () => ({
        eq: (_column: string, value: string) => {
          expect(value).toBe(month);
          return { maybeSingle: async () => ({ data: { attendance_issues: [{}, {}] } }) };
        },
      }),
    };
    throw new Error(`Unexpected table: ${table}`);
  });
});

it.each(["draft", "confirm", "calculate"])("勤怠に確認事項がある月の %s を断る", async action => {
  const response = await POST(new Request("http://localhost/api/bud/payroll-monthly", {
    method: "POST", body: JSON.stringify({ action, month }),
  }));
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({
    error: "勤怠に確認が必要なところが 2 件あります。KING OF TIME を直してから［勤怠を取り込む］をやり直してください。",
  });
  expect(db.rpc).not.toHaveBeenCalled();
});
