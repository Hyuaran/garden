import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  view: vi.fn(), manager: vi.fn(), rpc: vi.fn(), admin: vi.fn(),
}));
vi.mock("@/lib/auth/bud-view.server", () => ({ budViewResponse: mocks.view }));
vi.mock("@/lib/auth/view-permission.server", () => ({ systemViewResponse: async () => null }));
vi.mock("@/app/system/mypage/_lib/submission-server", () => ({ requireManager: mocks.manager }));
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdmin: mocks.admin }));

import { GET, PATCH } from "./route";

const patchRequest = (values: object) => new Request("http://localhost/api/system/kanri/payroll-estimate", {
  method: "PATCH", body: JSON.stringify({
    month: "2026-11", person: "試算 花子", runId: "00000000-0000-4000-8000-000000000001", values,
  }),
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.view.mockResolvedValue(null);
  mocks.manager.mockResolvedValue({ userId: "manager" });
  mocks.admin.mockReturnValue({ rpc: mocks.rpc });
  mocks.rpc.mockResolvedValue({ data: {}, error: null });
});

it("checks the payroll scope before querying any runs", async () => {
  mocks.view.mockResolvedValue(Response.json({ error: "閲覧権限がありません" }, { status: 403 }));
  const response = await GET(new Request("http://localhost/api/system/kanri/payroll-estimate"));
  expect(mocks.view).toHaveBeenCalledWith("bud-payroll-estimate");
  expect(response.status).toBe(403);
  expect(mocks.admin).not.toHaveBeenCalled();
});

it("returns 403 to a payroll viewer below manager before writing", async () => {
  mocks.manager.mockResolvedValue(null);
  expect((await PATCH(patchRequest({ hiringBonus: 4500 }))).status).toBe(403);
  expect(mocks.rpc).not.toHaveBeenCalled();
});

it("passes one person's changed fields to the monthly input merge", async () => {
  expect((await PATCH(patchRequest({ hiringBonus: 4500 }))).status).toBe(200);
  expect(mocks.rpc).toHaveBeenCalledWith("system_kanri_save_month_inputs", {
    p_month: "2026-11-01", p_result_run: "00000000-0000-4000-8000-000000000001",
    p_person: "試算 花子", p_values: { hiringBonus: 4500 },
  });
});

it("rejects fields outside that person's payroll inputs", async () => {
  expect((await PATCH(patchRequest({ baseWage: 1177 }))).status).toBe(400);
  expect(mocks.rpc).not.toHaveBeenCalled();
});
