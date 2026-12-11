import { existsSync, readFileSync } from "node:fs";
import ExcelJS from "exceljs";
import { expect, it } from "vitest";
import { soilPointMasters } from "@/app/system/kanri/_lib/soil-points";
import type { PointRow } from "@/lib/product-points";
import seeds from "@/lib/product-points/initial-values.json";
import { missingRoles, readClosingWorkbook } from "./workbook";

const month = "2026-12-01";
const sample = process.env.BUD_PAYROLL_SAMPLE ?? "C:/Users/shoji/AppData/Local/Temp/claude/s/670428961429/scratchpad/kanri_in/k.xlsm";
function localPointMasters() {
  return soilPointMasters(seeds.flatMap(seed =>
    (["hakuchi", "lp", "alliance"] as const).map(channel => ({
      ...seed, id: seed.product + channel, channel, start_date: "2026-11-01", end_date: null,
      closer_points: seed.total_points - seed.toss_points, note: null, updated_at: "", updated_by: null,
    } as PointRow))));
}

it("両側のアポラン、日別対象月、訪問販売、名簿と役職の警告を読む", async () => {
  const workbook = new ExcelJS.Workbook();
  const customer = workbook.addWorksheet("【入力】Kintone");
  customer.addRow(["説明"]);
  customer.addRow(["レコード番号", "実績日", "商材名区分2", "トス名", "AP名", "事業名", "実績可否"]);
  customer.addRow([1, new Date("2026-12-02"), "Ichi光", "試験 花子", "試験 花子", "自社", "可"]);
  customer.addRow([2, "2026-11-30", "Ichi光", "試験 花子", "試験 花子", "自社", "可"]);
  const credit = workbook.addWorksheet("クレジットカード");
  credit.addRow(["レコード番号", "紹介日", "商材名区分2", "AP名", "事業名", "カードステータス"]);
  credit.addRow([1, "2026/12/01", "セゾン（発行のみ）", "試験 花子", "自社", "カード受取待ち"]);
  credit.addRow([2, "2026/12/01", "セゾン（発行のみ）", "試験 花子", "自社", "審査落ち"]);
  const ranking = workbook.addWorksheet("【入力】アポラン");
  const headers = ["部署", "氏名", "ステータス", "時給", "獲得ポイント", "稼働時間", "効率"];
  ranking.getRow(20).values = [...headers, "", ...headers];
  ranking.getRow(21).values = ["営業", "試験 花子", "ゴールド", 1400, 1.6, 10, 0.16,
    "", "関電", "名簿外", "社員", "社員", 3, 20, 0.15];
  const houhan = workbook.addWorksheet("【入力】訪問販売");
  houhan.getCell("A1").value = "■名簿外";
  houhan.mergeCells("A1:G1");
  houhan.getCell("C2").value = "個人評価\n実績";
  houhan.getCell("D2").value = { formula: "1+2", result: 3 };

  const activeEmployee = { name: "試験　花子", employee_id: "EMP-1", is_active: true, termination_date: null };
  const parse = async (employees = [activeEmployee] as Parameters<typeof readClosingWorkbook>[2]) =>
    readClosingWorkbook(Buffer.from(await workbook.xlsx.writeBuffer()), month, employees, localPointMasters());
  const result = await parse();
  expect(result.warnings).toEqual(["名簿に無い氏名：名簿外", missingRoles]);
  expect(result.people[0]).toMatchObject({ employee_id: "EMP-1", telema: 1.2, credit: 0.4 });
  expect(result.people[1]).toMatchObject({ name: "名簿外", kanden: 3 });
  expect(result.counts["【入力】アポラン"]).toBe(2);
  const roles = workbook.addWorksheet("役職一覧");
  roles.addRows([["氏名", "役職"], ["試験　花子", "トス/クローザー"], ["名簿外", "部長"]]);
  const withRoles = await parse();
  expect(withRoles.people[0].role).toBe("トス/クローザー");
  expect(withRoles.warnings).toContain("役職を確認：名簿外（部長）");
  const former = { ...activeEmployee, employee_id: "EMP-2", is_active: false, termination_date: "2026-12-01" };
  const unique = await parse([former, activeEmployee]);
  expect(unique.people[0].employee_id).toBe("EMP-1");
  expect(unique.warnings).not.toContain("名簿に同姓同名があります：試験 花子");
  const duplicate = await parse([{ ...former, termination_date: "2026-12-02" }, activeEmployee]);
  expect(duplicate.people[0].employee_id).toBeNull();
  expect(duplicate.warnings).toContain("名簿に同姓同名があります：試験 花子");
  // 前月末に辞めた人でも、名前が 1 人だけならその人に決める（名簿に無いとは出さない）。
  const retired = await parse([{ ...former, termination_date: "2026-10-31" }]);
  expect(retired.people[0].employee_id).toBe("EMP-2");
  expect(retired.warnings.some(w => w.includes("試験"))).toBe(false);
});

it.skipIf(!existsSync(sample))("見本のアポランと付与ポイントを人ごとに照合する", async () => {
  const result = await readClosingWorkbook(readFileSync(sample), month, [], localPointMasters());
  const rows = result.people.filter(row => row.aporan[0]?.department !== "関電" && row.aporan[0]?.points != null);
  const differences = rows.flatMap(row => {
    const expected = row.aporan[0].points!;
    const actual = Number((row.telema + row.credit).toFixed(6));
    return Math.abs(actual - expected) > 1e-8 ? [{ department: row.aporan[0].department, expected, actual }] : [];
  });
  expect(rows).toHaveLength(29);
  expect(differences).toHaveLength(7);
  expect(result.warnings).toContain("ポイント表に無い商材：ISP：BIGLOBE 3件");
  expect(result.counts["【入力】訪問販売"]).toBe(2);
  expect(result.warnings).toContain(missingRoles);
});
