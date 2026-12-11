import { beforeEach, expect, it, vi } from "vitest";
import { GET, POST } from "./route";

const { authorize, context, from, relay, points } = vi.hoisted(() => ({
  authorize: vi.fn(), context: vi.fn(), from: vi.fn(), relay: vi.fn(), points: vi.fn(),
}));
vi.mock("@/lib/auth/bud-view.server", () => ({ budViewResponse: authorize }));
vi.mock("@/lib/auth/view-permission.server", () => ({ viewPermissionContext: context }));
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdmin: () => ({ from }) }));
vi.mock("@/lib/attendance/kot-punch-push.server", () => ({ punchRelay: relay }));
vi.mock("@/app/system/kanri/_lib/kanri-points.server", () => ({ loadKanriPoints: points }));

const url = "http://localhost/api/bud/payroll-monthly?month=2026-12-01";
const post = (action: string) => new Request(url, { method: "POST", body: JSON.stringify({ month: "2026-12-01", action }) });
const result = { employee_id: "EMP-1", values: { name: "試験 花子" }, basis: ["理由"], differences: [{ label: "時給" }], segments: [] };
const selects: string[] = [];

beforeEach(() => {
  vi.resetAllMocks();
  selects.length = 0;
  authorize.mockResolvedValue(null);
  from.mockImplementation((table: string) => ({
    select: (columns: string) => {
      selects.push(columns);
      const data = table === "bud_payroll_results"
        ? [Object.fromEntries(Object.entries(result).filter(([key]) => columns.split(",").includes(key)))]
        : [];
      const query = {
        eq: () => query, order: () => query, not: () => query, lte: () => query, limit: () => query,
        range: () => Promise.resolve({ data, error: null }),
        maybeSingle: () => Promise.resolve({ data: null, error: null }),
      };
      return query;
    },
  }));
});

it.each(["staff", "outsource"])("%s は結果だけ読めて書き込みは403", async role => {
  context.mockResolvedValue({ viewer: { role } });
  const read = await GET(new Request(url));
  expect(read.status).toBe(200);
  expect(await read.json()).toMatchObject({ manager: false, results: [{ employee_id: "EMP-1", values: { name: "試験 花子" } }] });
  expect(selects).toContain("employee_id,values,calculated_at");
  expect(selects.join(",")).not.toMatch(/basis|differences|segments/);
  const count = from.mock.calls.length;
  for (const action of ["import", "attendance", "draft", "edit", "confirm", "calculate"]) {
    expect((await POST(post(action))).status).toBe(403);
  }
  expect(from).toHaveBeenCalledTimes(count);
  expect(relay).not.toHaveBeenCalled();
});

it("責任者には根拠と相違を返す", async () => {
  context.mockResolvedValue({ viewer: { role: "manager" } });
  const read = await GET(new Request(url));
  expect(read.status).toBe(200);
  expect(await read.json()).toMatchObject({ manager: true, results: [result] });
});

it("閲覧スコープを確認してから DB に触る", async () => {
  authorize.mockResolvedValue(Response.json({}, { status: 403 }));
  expect((await GET(new Request(url))).status).toBe(403);
  expect((await POST(post("calculate"))).status).toBe(403);
  expect(authorize).toHaveBeenCalledWith("bud-payroll-estimate");
  expect(from).not.toHaveBeenCalled();
});
