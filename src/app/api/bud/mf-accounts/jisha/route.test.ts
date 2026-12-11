import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";

const { from, mfAccess } = vi.hoisted(() => ({ from: vi.fn(), mfAccess: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdmin: () => ({ from }) }));
vi.mock("@/lib/bud/mf/access", () => ({ mfAccess }));

const account = (id: string, name: string) => ({
  mf_account_id: id, name, kind: "bank", corp_code: "CR", hidden: false,
  sort_order: 0, visible_employee_ids: ["e1"], fiscal_start_date: "2026-04-01",
});
const paypay = account("paypay", "PayPay銀行｜CR");
const mizuho = account("mizuho", "みずほ銀行｜CR");
const tx = (id: string, accountId: string, date: string, content = "ｾﾞｲｷﾝﾄｳ", sentAt: string | null = null) => ({
  mf_transaction_id: id, mf_account_id: accountId, date, content, sent_at: sentAt,
  side: sentAt ? "INCOME" : "EXPENSE", value: sentAt ? 342784 : -375402,
});
const sent = "2026-12-11T08:49:12Z";
const request = (query = "") => GET(new Request(`http://localhost/api/bud/mf-accounts/jisha?${query}`));
let accounts: Record<string, unknown>[];
let groups: { kind: string; employee_ids: string[] }[];
let rows: ReturnType<typeof tx>[];
const pages = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-11T09:00:00Z"));
  mfAccess.mockResolvedValue({ ok: true, employeeId: "e1", admin: false });
  accounts = [
    paypay, mizuho, { ...account("other", "他社"), corp_code: "HR" },
    { ...account("card", "カード"), kind: "card" }, { ...account("hidden", "非表示"), hidden: true },
  ];
  groups = [];
  rows = [
    tx("m", "mizuho", "2026-12-11", "振込 ﾍﾟｲｼﾞｴﾝﾄ", sent),
    tx("p", "paypay", "2026-12-10"),
    tx("unrelated", "paypay", "2026-12-09", "備品"),
    tx("other", "other", "2026-12-09"), tx("card", "card", "2026-12-09"),
    tx("hidden", "hidden", "2026-12-09"),
    tx("last", "paypay", "2026-11-30"), tx("old", "paypay", "2026-03-31"),
  ];
  pages.mockClear();
  from.mockReset();
  from.mockImplementation((table: string) => {
    if (table === "bud_mf_accounts" || table === "bud_mf_group_viewers") {
      const filters: [string, unknown][] = [];
      const query = {
        select: () => query,
        eq: (key: string, value: unknown) => { filters.push([key, value]); return query; },
        then: (resolve: (result: unknown) => void) => {
          const data: Record<string, unknown>[] = table === "bud_mf_accounts" ? accounts : groups;
          resolve({ data: data.filter(row => filters.every(([key, value]) => row[key] === value)) });
        },
      };
      return query;
    }
    if (table !== "bud_jisha_carrier_transactions") throw new Error(table);
    let filtered = [...rows];
    const query = {
      select: () => query,
      in: (_key: string, ids: string[]) => { filtered = filtered.filter(row => ids.includes(row.mf_account_id)); return query; },
      order: () => query,
      gte: (_key: string, date: string) => { filtered = filtered.filter(row => row.date >= date); return query; },
      lte: (_key: string, date: string) => { filtered = filtered.filter(row => row.date <= date); return query; },
      range: (start: number, end: number) => {
        pages(start, end);
        return { data: filtered.slice(start, end + 1) };
      },
    };
    return query;
  });
});
afterEach(() => vi.useRealTimers());

describe("自社キャリアの入出金 API", () => {
  it("閲覧できる CR の銀行で通知ルールに合う取引を返し、通知前の取引も含める", async () => {
    const response = await request();
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      accounts: [{ id: "mizuho", name: "みずほ銀行" }, { id: "paypay", name: "PayPay銀行" }],
      rows: [
        { id: "m", bank: "みずほ銀行", direction: "入金", name: "ペイジェント", detail: "売上（クレカ・コンビニ）", sentAt: sent, amount: 342784 },
        { id: "p", bank: "PayPay銀行", direction: "支払", name: "税金等", detail: "原価（NTT）", sentAt: null, amount: 375402 },
      ],
    });
  });

  it.each([
    ["period=current&account=mizuho", ["m"]],
    ["period=last&account=paypay", ["last"]],
    ["period=year&account=paypay", ["p", "last"]],
    ["period=all&account=paypay", ["p", "last", "old"]],
    ["period=last&account=mizuho", []],
  ])("期間と銀行で絞り込む（%s）", async (query, ids) => {
    const response = await request(query);
    expect(response.status).toBe(200);
    expect((await response.json()).rows.map((row: { id: string }) => row.id)).toEqual(ids);
  });

  it("口座の権限がないと 403 を返す", async () => {
    mfAccess.mockResolvedValue({ ok: true, employeeId: "e2", admin: false });
    expect((await request()).status).toBe(403);
    expect(from).not.toHaveBeenCalledWith("bud_jisha_carrier_transactions");
  });

  it("グループ権限で銀行を表示し、対象外の口座を指定すると 403 を返す", async () => {
    mfAccess.mockResolvedValue({ ok: true, employeeId: "e2", admin: false });
    groups = [{ kind: "bank", employee_ids: ["e2"] }];
    expect((await request()).status).toBe(200);
    expect((await request("account=other")).status).toBe(403);
  });

  it("1,000 件目までが通知ルール対象外でも次ページを読む", async () => {
    rows = [...Array.from({ length: 1000 }, (_, i) => tx(String(i), "paypay", "2026-12-11", "備品")), rows[0]];
    const response = await request();
    expect((await response.json()).rows).toHaveLength(1);
    expect(pages.mock.calls).toEqual([[0, 999], [1000, 1999]]);
  });
});
