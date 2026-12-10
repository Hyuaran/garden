import { it, expect, vi } from "vitest";
vi.mock("@/lib/auth/system-view-api.server", () => ({
  requireViewEmployee: vi.fn(async () => null),
}));
vi.mock("@/lib/line/liff-verify.server", () => ({
  verifyLiffEmployee: vi.fn(),
}));
vi.mock("@/lib/shift/service.server", () => ({
  myShift: vi.fn(),
  teamShift: vi.fn(),
  ShiftError: class extends Error {
    status = 400;
  },
}));
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdmin: vi.fn() }));
vi.mock("@/lib/line/leader-contact.server", () => ({ loadLeaderContact: vi.fn() }));
import { shiftRoute } from "./route.server";
import { requireViewEmployee } from "@/lib/auth/system-view-api.server";
import { loadLeaderContact } from "@/lib/line/leader-contact.server";
import { myShift } from "./service.server";
it("本人の確定GETと変更POSTはconfirmed、提出PUTはmineの権限を確認する", async () => {
  for (const method of ["GET", "PUT", "POST"]) {
    await shiftRoute(new Request("http://localhost/api?month=2026-11&view=confirmed", { method }), "my");
    expect(requireViewEmployee).toHaveBeenLastCalledWith(
      "system-shift", method === "PUT" ? "mine" : "confirmed", "employee",
    );
  }
});

it("本人の確定月のGETだけ連絡先を既存の応答に付ける", async () => {
  const lead = { name: "小泉 花子", url: "https://line.me/ti/p/leader" };
  vi.mocked(loadLeaderContact).mockResolvedValue(lead);
  for (const [view, confirmation, expected] of [
    ["confirmed", { confirmed_at: "stamp" }, lead],
    ["confirmed", null, null],
    ["mine", { confirmed_at: "stamp" }, null],
  ] as const) {
    vi.mocked(requireViewEmployee).mockResolvedValueOnce({ employee_id: "1" } as never);
    vi.mocked(myShift).mockResolvedValueOnce({ eligible: true, confirmation } as Awaited<ReturnType<typeof myShift>>);
    const response = await shiftRoute(new Request(`http://localhost/api?month=2026-12&view=${view}`), "my");
    expect(await response.json()).toEqual({ eligible: true, confirmation, leader: expected });
  }
  expect(loadLeaderContact).toHaveBeenCalledExactlyOnceWith("1");
});
it("route case 1", async () => {
  for (const action of [
    "my",
    "read",
    "person",
    "holiday",
    "confirm",
    "remind",
    "kot",
  ]) {
    const r = await shiftRoute(
      new Request("http://localhost/api?month=2026-12"),
      action,
    );
    expect(r.status).toBe(403);
    expect(requireViewEmployee).toHaveBeenLastCalledWith(
      "system-shift",
      action === "my" ? "mine" : "team",
      action === "my" ? "employee" : "manager",
    );
  }
});
