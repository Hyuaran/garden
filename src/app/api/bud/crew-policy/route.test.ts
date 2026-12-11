import { beforeEach, expect, it, vi } from "vitest";
import { GET, POST } from "./route";

const { authorize, context, from, insert, order, single } = vi.hoisted(() => ({
  authorize: vi.fn(), context: vi.fn(), from: vi.fn(), insert: vi.fn(), order: vi.fn(), single: vi.fn(),
}));
vi.mock("@/lib/auth/bud-view.server", () => ({ budViewResponse: authorize }));
vi.mock("@/lib/auth/view-permission.server", () => ({ viewPermissionContext: context }));
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdmin: () => ({ from }) }));

const row = { effective_from: "2026-12-11", amount: 1250, note: "改定" };
const request = (payload: unknown = row) => new Request("http://localhost/api/bud/crew-policy", {
  method: "POST", body: JSON.stringify(payload),
});

beforeEach(() => {
  vi.resetAllMocks();
  authorize.mockResolvedValue(null);
  context.mockResolvedValue({ viewer: { role: "manager" }, userId: "auth-user" });
  from.mockReturnValue({ select: () => ({ order }), insert });
  order.mockResolvedValue({ data: [], error: null });
  insert.mockReturnValue({ select: () => ({ single }) });
  single.mockResolvedValue({ data: row, error: null });
});

it("applies the payroll view scope before reading or writing", async () => {
  authorize.mockImplementation(async () => Response.json({}, { status: 403 }));
  expect((await GET()).status).toBe(403);
  expect((await POST(request())).status).toBe(403);
  expect(authorize).toHaveBeenCalledWith("bud-payroll-estimate");
  expect(from).not.toHaveBeenCalled();
});

it("permits scoped viewers to read but rejects their write before reaching the database", async () => {
  context.mockResolvedValue({ viewer: { role: "user" } });
  const response = await GET();
  expect(await response.json()).toMatchObject({ canAdd: false, versions: [], wages: [] });
  expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  expect((await POST(request())).status).toBe(403);
  expect(insert).not.toHaveBeenCalled();
});

it.each(["manager", "admin", "super_admin"])("allows %s to insert with the acting user", async role => {
  context.mockResolvedValue({ viewer: { role }, userId: "auth-user" });
  expect((await POST(request())).status).toBe(201);
  expect(insert).toHaveBeenCalledWith({ ...row, created_by: "auth-user" });
});

it("maps the unique-date constraint to a localized conflict", async () => {
  single.mockResolvedValue({ data: null, error: { code: "23505" } });
  const response = await POST(request());
  expect(response.status).toBe(409);
  expect(await response.json()).toEqual({ error: "同じ適用日の基本時給が既に登録されています。" });
});

it.each([{ ...row, effective_from: "2026-02-30" }, { ...row, amount: 12.5 }, { ...row, note: null }])(
  "rejects invalid input %j", async payload => {
    expect((await POST(request(payload))).status).toBe(400);
    expect(insert).not.toHaveBeenCalled();
  },
);
