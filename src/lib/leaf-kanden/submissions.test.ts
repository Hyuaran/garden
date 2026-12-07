import { expect, it } from "vitest";
import { EMPTY_FORM, PLANS, productFlags, submissionError, type PhotoSlot } from "./submissions";

const form = { ...EMPTY_FORM, kanri_no_raw: "PD0000020", customer_name: "お客様", plan: "Aセット",
  specs_choice: "諸元なし" as const };
const denki: PhotoSlot = { kind: "denki", index: 1 };
const specs: PhotoSlot = { kind: "specs", index: 1 };
const power: PhotoSlot = { kind: "douryoku", index: 1 };

it("FileMaker の7プラン名と契約フラグを固定する", () => {
  expect(Object.fromEntries(Object.entries(PLANS).map(([plan, details]) => [plan, details.order]))).toEqual({
    Aセット: "なっトクでんき+なっトクプラン",
    Bセット: "なっトクでんきBiz+なっトクプラン",
    A単独: "なっトクでんき（ガス既契約の場合）",
    B単独: "なっトクでんきBiz（ガス既契約の場合）",
    eおとく: "ｅおとくプラン",
    ビジネス電灯: "ビジネス電灯",
    ガス単体: "関電ガスのみ",
  });
  expect(productFlags("Aセット", true)).toEqual({ has_denki: true, has_gas: true, has_douryoku: true });
  expect(productFlags("B単独", false)).toEqual({ has_denki: true, has_gas: false, has_douryoku: false });
  expect(productFlags("ガス単体", false)).toEqual({ has_denki: false, has_gas: true, has_douryoku: false });
});

it("プラン・動力と添付が一致することを検証する", () => {
  expect(submissionError(form, [denki])).toBe("");
  expect(submissionError({ ...form, plan: "constructor" }, [denki])).toContain("申込プラン");
  expect(submissionError({ ...form, plan: "ガス単体" }, [denki])).toContain("ガスのみ");
  expect(submissionError({ ...form, plan: "ガス単体" }, [{ kind: "gas", index: 1 }])).toBe("");
  expect(submissionError({ ...form, douryoku: true }, [denki])).toContain("動力");
  expect(submissionError({ ...form, douryoku: true }, [denki, power])).toBe("");
  expect(submissionError(form, [denki, power])).toContain("動力");
});

it("諸元と希望月を検証する", () => {
  expect(submissionError({ ...form, specs_choice: null }, [denki])).toContain("諸元を添付するか");
  expect(submissionError({ ...form, specs_choice: "諸元待ち" }, [denki])).toBe("");
  expect(submissionError(form, [denki, specs])).toContain("諸元を添付するか");
  expect(submissionError({ ...form, specs_choice: "あり" }, [denki, specs])).toBe("");
  expect(submissionError({ ...form, sw_month: 12 }, [denki])).toBe("");
  expect(submissionError({ ...form, urgent_sw: true }, [denki])).toBe("至急SWのときは希望月を選んでください。");
  expect(submissionError({ ...form, urgent_sw: true, sw_month: 1 }, [denki])).toBe("");
});
