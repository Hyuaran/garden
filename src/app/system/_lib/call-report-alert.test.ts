import { describe, expect, it, vi } from "vitest";
import { buildEffectiveRateAlert, deliverEffectiveRateAlert } from "./call-report-alert";

const row = (employeeName: string, callCount: number, effectiveCount: number) => ({ employeeName, callCount, effectiveCount });
const FIGURE_SPACE = String.fromCharCode(0x2007);

describe("buildEffectiveRateAlert", () => {
  it("30件以上で30%未満の人を低い順に並べ、名前の幅をそろえる", () => {
    const text = buildEffectiveRateAlert([
      row("石原　孝志朗", 110, 30),
      row("宮永　ひかり", 104, 20),
      row("林　佳音", 90, 20),
      row("南薗　優樹", 100, 40),
    ]);
    expect(text).toBe([
      "(devil)有効率30%未満アラート(devil)",
      "宮永　ひかり　19.2%",
      "林　佳音　　　22.2%",
      "石原　孝志朗　27.2%",
    ].join("\n"));
  });

  it("1桁の％は数字1つ分の空白で右をそろえる", () => {
    expect(buildEffectiveRateAlert([row("宮永　ひかり", 100, 5), row("林　佳音", 100, 20)]))
      .toContain(`宮永　ひかり　${FIGURE_SPACE}5.0%\n林　佳音　　　20.0%`);
  });

  it("コールが30件未満の人は載せない（29件は載らず、30件は載る）", () => {
    const text = buildEffectiveRateAlert([row("A", 29, 0), row("B", 30, 8)]);
    expect(text).toContain("B　26.6%");
    expect(text).not.toContain("A　");
  });

  it("ちょうど30%は載せない・29.96%は 29.9% と出す", () => {
    expect(buildEffectiveRateAlert([row("A", 100, 30)])).toBeNull();
    expect(buildEffectiveRateAlert([row("B", 2500, 749)])).toContain("B　29.9%");
  });

  it("対象が0人なら null", () => {
    expect(buildEffectiveRateAlert([])).toBeNull();
    expect(buildEffectiveRateAlert([row("A", 100, 50)])).toBeNull();
  });
});

describe("deliverEffectiveRateAlert", () => {
  it("対象がいれば指定の送り先へ送る", async () => {
    const send = vi.fn().mockResolvedValue(undefined);
    const result = await deliverEffectiveRateAlert([row("A", 100, 10)], "dev", send, 0);
    expect(result).toEqual({ sent: true });
    expect(send).toHaveBeenCalledWith(expect.stringContaining("A　10.0%"), fetch, "dev");
  });

  it("配信の後に並ぶよう、待ってから送る", async () => {
    vi.useFakeTimers();
    const send = vi.fn().mockResolvedValue(undefined);
    const pending = deliverEffectiveRateAlert([row("A", 100, 10)], "live", send, 10_000);
    await vi.advanceTimersByTimeAsync(9_999);
    expect(send).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(await pending).toEqual({ sent: true });
    vi.useRealTimers();
  });

  it("対象がいなければ送らない", async () => {
    const send = vi.fn();
    expect(await deliverEffectiveRateAlert([row("A", 100, 50)], "live", send, 0)).toEqual({ sent: false, reason: "no_targets" });
    expect(send).not.toHaveBeenCalled();
  });

  it("送信に失敗しても投げない（配信本体を止めない）", async () => {
    const send = vi.fn().mockRejectedValue(new Error("boom"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await deliverEffectiveRateAlert([row("A", 100, 10)], "live", send, 0)).toEqual({ sent: false, reason: "failed" });
  });
});
