
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ access: vi.fn(), admin: vi.fn(), cron: vi.fn(), notice: vi.fn() }));
vi.mock("@/lib/bud/mf/access", () => ({ mfAccess: mocks.access }));
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdmin: mocks.admin }));
vi.mock("@/lib/cron-auth", () => ({ verifyCronRequest: mocks.cron }));
vi.mock("@/lib/relay/monitor.server", () => ({ sendGardenNotice: mocks.notice }));

import { GET } from "./route";
import { GET as cron } from "./cron/route";

beforeEach(() => vi.resetAllMocks());

describe("monthly balance API", () => {
  it("requires Bud access", async () => {
    mocks.access.mockResolvedValue({ ok: false, status: 403 });
    expect((await GET()).status).toBe(403);
  });

  it.each([false, true])("limits monthly rows to visible bank accounts (admin=%s)", async admin => {
    const accounts = [
      { mf_account_id: "assigned", name: "銀行A｜HR", visible_employee_ids: ["e"], sort_order: 0 },
      { mf_account_id: "other", name: "銀行B｜HR", visible_employee_ids: ["someone"], sort_order: 1 },
      { mf_account_id: "hidden", visible_employee_ids: ["e"], hidden: true, sort_order: 2 },
      { mf_account_id: "card", visible_employee_ids: ["e"], kind: "card", sort_order: 3 },
    ].map(a => ({ kind: "bank", hidden: false, ...a }));
    const eq = vi.fn();
    const inFilter = vi.fn();
    const row = { closing_date: "2026-11-15", mf_account_id: "assigned", balance: null };
    const db = { from: (table: string) => {
      if (table === "bud_mf_group_viewers") return { select: async () => ({ data: [] }) };
      if (table === "bud_mf_axis_order") return { select: () => ({ order: async () => ({ data: [] }) }) };
      if (table === "bud_mf_accounts") return { select: () => ({
        eq: (...first: unknown[]) => {
          eq(...first);
          return { eq: async (...second: unknown[]) => { eq(...second); return { data: accounts }; } };
        },
      }) };
      const query = {
        in: (...args: unknown[]) => { inFilter(...args); return query; },
        order: () => query,
        range: async () => ({ data: [{ ...row, recorded_at: "2026-11-16T01:00:00Z" }] }),
      };
      return { select: () => query };
    } };
    mocks.access.mockResolvedValue({ ok: true, admin, employeeId: "e", db });
    const result = await GET();
    const body = await result.json();
    const expected = admin ? ["assigned", "other"] : ["assigned"];
    expect(result.status).toBe(200);
    expect(eq.mock.calls).toEqual([["kind", "bank"], ["hidden", false]]);
    expect(inFilter).toHaveBeenCalledWith("mf_account_id", expected);
    expect(body.accounts.map((a: { mf_account_id: string }) => a.mf_account_id)).toEqual(expected);
    expect(body.rows).toEqual([row]);
    expect(mocks.admin).not.toHaveBeenCalled();
  });
});

describe("monthly balance cron", () => {
  const request = (query = "") => new Request("https://garden.test/api/bud/mf-accounts/monthly/cron" + query);
  function at(iso: string) {
    const spy = vi.spyOn(Date, "now").mockReturnValue(Date.parse(iso));
    return spy.mockRestore;
  }

  it("rejects unauthorized calls before using the admin client", async () => {
    mocks.cron.mockReturnValue({ ok: false, reason: "invalid", status: 401 });
    expect((await cron(request())).status).toBe(401);
    expect(mocks.admin).not.toHaveBeenCalled();
  });

  it("skips when yesterday in Japan was not the 15th", async () => {
    const restore = at("2026-11-15T14:59:59Z");
    try {
      mocks.cron.mockReturnValue({ ok: true });
      expect(await (await cron(request())).json()).toMatchObject({ skipped: true });
      expect(mocks.admin).not.toHaveBeenCalled();
    } finally { restore(); }
  });

  it("only calculates with dry=1, including across the JST date boundary", async () => {
    const restore = at("2026-11-15T15:00:00Z");
    try {
      const rpc = vi.fn().mockResolvedValue({ data: { total: 123, previous: 100 } });
      mocks.cron.mockReturnValue({ ok: true });
      mocks.admin.mockReturnValue({ rpc });
      expect(await (await cron(request("?dry=1"))).json()).toMatchObject({ total: 123, dry: true, inserted: 0 });
      expect(rpc.mock.calls).toEqual([["bud_mf_monthly_balance_totals", { p_closing_date: "2026-11-15", p_dry: true }]]);
      expect(mocks.notice).not.toHaveBeenCalled();
    } finally { restore(); }
  });

  it("records once and sends the specified Garden notice without a recipient", async () => {
    const restore = at("2026-11-16T01:00:00Z");
    try {
      const rpc = vi.fn()
        .mockResolvedValueOnce({ data: { inserted: 2, total: 123456789, previous: 122222222 } })
        .mockResolvedValueOnce({ data: { inserted: 0, total: 123456789, previous: 122222222 } });
      mocks.cron.mockReturnValue({ ok: true });
      mocks.admin.mockReturnValue({ rpc });
      mocks.notice.mockResolvedValue(true);
      expect((await cron(request())).status).toBe(200);
      expect(rpc).toHaveBeenNthCalledWith(1, "bud_mf_record_monthly_balances", { p_closing_date: "2026-11-15", p_source: "cron" });
      expect(mocks.notice.mock.calls[0]).toEqual([
        "[info][title]Bud 口座残高：2026年11月15日締めの残高を記録しました[/title]グループ合計 123,456,789 円（前月から ↑ +1,234,567 円）\n画面：https://garden-os.net/bud/bank?tab=trend[/info]",
        expect.any(AbortSignal),
      ]);
      expect((await cron(request())).status).toBe(200);
      expect(mocks.notice).toHaveBeenCalledTimes(1);
    } finally { restore(); }
  });
});
