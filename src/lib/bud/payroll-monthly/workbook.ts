import ExcelJS, { type Cell, type Worksheet } from "exceljs";
import { auPlusProductFromPlan } from "@/lib/product-points";
import { CREDIT_FIELDS, CUSTOMER_FIELDS, monthRange, normalizeName, type KanriSourceRow } from "@/app/system/kanri/_lib/kanri-core";
import { calculateJissekiSheet } from "@/app/system/kanri/_lib/calc/jisseki-sheet";
import type { KanriPointMaster } from "@/app/system/kanri/_lib/calc/kanri-sheet";
import { missingKanriProducts } from "@/app/system/kanri/_lib/soil-points";
import { roles, type ImportedPerson, type Role } from ".";
import { onPayrollRoster, type PayrollRosterStatus } from "./roster";

const customerSheet = "【入力】Kintone";
const creditSheet = "クレジットカード";
const rankingSheet = "【入力】アポラン";
const fieldSheet = "【入力】訪問販売";
const roleSheet = "役職一覧";

export const missingRoles = "役職一覧のシートがありません（出発点の役職で計算します）";

function value(cell: Cell) {
  const raw = cell.value;
  if (raw instanceof Date) return raw.toISOString().slice(0, 10);
  if (raw && typeof raw === "object" && ("formula" in raw || "sharedFormula" in raw)) {
    return typeof cell.result === "number" || typeof cell.result === "string" ? cell.result : "";
  }
  return typeof raw === "number" ? raw : cell.text.trim();
}

function number(cell: Cell) {
  const raw = String(value(cell)).replaceAll(",", "").replace(/円$/, "").trim();
  return raw && Number.isFinite(Number(raw)) ? Number(raw) : null;
}

function date(value: string | number) {
  if (typeof value === "number") return new Date(Date.UTC(1899, 11, 30) + value * 86400000).toISOString().slice(0, 10);
  const match = value.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  return match ? [match[1], match[2].padStart(2, "0"), match[3].padStart(2, "0")].join("-") : "";
}

const customerAliases: Record<string, string> = {
  顧客番号1: "顧客番号", トス名: "文字列__1行__46", リスト名: "B_リスト名",
  申込プラン名: "申込プラン名",
  "商材区分2(マスタ)": "m_product",
  "商材区分2（マスタ）": "m_product", 工事種別: "ドロップダウン_39", "工事種別（マスタ）": "m_work_type",
};
const creditAliases: Record<string, string> = {
  AP名: "文字列__1行__36", 事業名: "文字列__1行__14", 部署名: "文字列__1行__18",
  カードステータス: "ドロップダウン_19", 商材名区分2: "ドロップダウン_12", 紹介日: "日付_4", チーム名: "文字列__1行__26",
};

function sourceRows(sheet: Worksheet, source: "kintone_customer" | "credit_card", start: string, end: string) {
  const credit = source === "credit_card";
  const header = credit ? 1 : 2;
  const fields = credit ? CREDIT_FIELDS : CUSTOMER_FIELDS;
  const aliases = credit ? creditAliases : customerAliases;
  const columns = new Map<string, number>();
  sheet.getRow(header).eachCell((cell, column) => {
    const name = String(value(cell)).trim();
    if ((fields as readonly string[]).includes(name) || name in aliases || ["元チーム名", "AP名"].includes(name)) {
      columns.set(aliases[name] ?? name, column);
      if (name === "AP名") columns.set(name, column);
    }
  });
  const dateField = credit ? "日付_4" : "実績日";
  const required = credit ? ["AP名", "ドロップダウン_12", "ドロップダウン_19"] : ["文字列__1行__46", "AP名", "実績可否", "商材名区分2"];
  if (![dateField, "レコード番号", ...required].every(field => columns.has(field))) {
    throw new Error(`「${sheet.name}」の見出しを確認してください。`);
  }
  const rows: KanriSourceRow[] = [];
  sheet.eachRow((row, index) => {
    if (index <= header) return;
    const payload = Object.fromEntries([...columns].map(([field, column]) => [field, { value: value(row.getCell(column)) }]));
    const recordId = String(payload.レコード番号.value);
    if (!recordId) return;
    const workDate = date(payload[dateField].value);
    if (workDate < start || workDate > end) return;
    if (credit && /審査落ち|情報不備/.test(String(payload.ドロップダウン_19.value))) return;
    if (!credit && (payload.実績可否.value !== "可" ||
      (payload.事業名?.value !== "自社" && payload.元チーム名?.value !== "ダイバーシティ"))) return;
    payload[dateField].value = workDate;
    if (payload.受注日) payload.受注日.value = date(payload.受注日.value);
    // 締めのExcelでは工事種別や商材の型が申込プラン名にだけ入る場合がある。
    if (!credit) {
      const plan = String(payload.申込プラン名?.value ?? "").normalize("NFKC");
      if (String(payload.商材名区分2.value).toLowerCase() === "docomo光" &&
        !payload.ドロップダウン_39?.value && !payload.m_work_type?.value) {
        const construction = /事業者変更|転用/.test(plan) ? "事業者変更・転用" : /新設|新規/.test(plan) ? "新規" : "";
        if (construction) payload.ドロップダウン_39 = { value: construction };
      }
      if (payload.商材名区分2.value === "au光プラス" && !payload.m_product?.value) {
        const product = auPlusProductFromPlan(plan);
        if (product) payload.m_product = { value: product };
      }
    }
    rows.push({ source, sourceApp: sheet.name, recordId, payload });
  });
  return rows;
}

export async function readClosingWorkbook(bytes: Buffer, month: string,
  employees: ({ employee_id: string; name: string } & PayrollRosterStatus)[], points: KanriPointMaster[]) {
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(bytes as unknown as ExcelJS.Buffer);
  const required = (name: string) => {
    const sheet = book.getWorksheet(name);
    if (!sheet) throw new Error(`「${name}」のシートがありません。`);
    return sheet;
  };
  const { start, end } = monthRange(month);
  const declaredMonth = book.getWorksheet("【入力】管理表")?.getCell("C8");
  const declared = declaredMonth && date(value(declaredMonth));
  if (declared && declared.slice(0, 7) !== month.slice(0, 7)) throw new Error("管理表と選択した実績月が異なります。");
  const cutoffCell = book.getWorksheet("【入力】管理表")?.getCell("DK2");
  const cutoff = cutoffCell && date(value(cutoffCell));
  const through = cutoff && cutoff >= start && cutoff < end ? cutoff : end;
  const customer = sourceRows(required(customerSheet), "kintone_customer", start, through);
  const credit = sourceRows(required(creditSheet), "credit_card", start, through);
  const warnings = new Set<string>();
  const counts: Record<string, number> = { [customerSheet]: customer.length, [creditSheet]: credit.length, [rankingSheet]: 0, [fieldSheet]: 0, [roleSheet]: 0 };
  // 名前が 1 人だけならその人（前月末に辞めた人も管理表に載るため）。
  // 同じ名前が複数いるときだけ、その月に在籍している人に絞る（例：辞めて入り直した人）。
  const candidates = new Map<string, typeof employees>();
  for (const employee of employees) {
    const key = normalizeName(employee.name);
    candidates.set(key, [...(candidates.get(key) ?? []), employee]);
  }
  const roster = new Map<string, string | null>();
  for (const [key, list] of candidates) {
    const active = list.length === 1 ? list : list.filter(employee => onPayrollRoster(employee, start));
    roster.set(key, active.length === 1 ? active[0].employee_id : null);
  }
  const people = new Map<string, ImportedPerson>();
  function person(name: string) {
    const key = normalizeName(name);
    const known = people.get(key);
    if (known) return known;
    const employee_id = roster.get(key) ?? null;
    if (!employee_id) warnings.add(roster.has(key) ? `名簿に同姓同名があります：${name}` : `名簿に無い氏名：${name}`);
    const row: ImportedPerson = { name, employee_id, role: null, telema: 0, credit: 0, kanden: 0, aporan: [] };
    people.set(key, row);
    return row;
  }
  const ranking = required(rankingSheet);
  const blocks: number[] = [];
  ranking.getRow(20).eachCell((cell, column) => {
    if (value(cell) === "部署" && value(ranking.getCell(20, column + 1)) === "氏名") blocks.push(column);
  });
  if (blocks.length !== 2) throw new Error("アポランの左右の見出しを確認してください。");
  for (const column of blocks) ranking.eachRow((row, index) => {
    if (index <= 20) return;
    const name = String(value(row.getCell(column + 1))).trim();
    const department = String(value(row.getCell(column))).trim();
    if (!name || name === "0" || !department || department === "0" || /^#/.test(name)) return;
    counts[rankingSheet]++;
    person(name).aporan.push({
      department, status: String(value(row.getCell(column + 2))),
      wage: number(row.getCell(column + 3)), points: number(row.getCell(column + 4)),
      hours: number(row.getCell(column + 5)), efficiency: number(row.getCell(column + 6)),
    });
  });
  if (!counts[rankingSheet]) throw new Error("アポランに氏名と計算済みの値がありません。");
  const closingRoles = book.getWorksheet(roleSheet);
  if (!closingRoles) warnings.add(missingRoles);
  const conflictingRoles = new Set<string>();
  closingRoles?.eachRow(row => {
    const name = String(value(row.getCell(1))).trim();
    const role = String(value(row.getCell(2))).trim();
    if (!name || name === "氏名") return;
    counts[roleSheet]++;
    const entry = person(name);
    if (!(roles as readonly string[]).includes(role)) warnings.add(`役職を確認：${name}（${role || "空欄"}）`);
    else if (entry.role && entry.role !== role) {
      entry.role = null;
      conflictingRoles.add(normalizeName(name));
      warnings.add(`役職が重複：${name}`);
    } else if (!conflictingRoles.has(normalizeName(name))) entry.role = role as Role;
  });
  const field = book.getWorksheet(fieldSheet);
  const fieldNames = new Set<string>();
  if (field) field.getRow(1).eachCell((cell, column) => {
    const heading = String(value(cell)).trim();
    if (!heading.startsWith("■") || cell.isMerged && cell.master.address !== cell.address) return;
    const name = heading.slice(1).trim();
    if (!name || !String(value(field.getCell(2, column + 2))).includes("個人評価")) return;
    const total = number(field.getCell(2, column + 3));
    if (total === null) return;
    person(name).kanden = total;
    fieldNames.add(normalizeName(name));
    counts[fieldSheet]++;
  });
  for (const [key, row] of people) {
    const fallback = row.aporan.find(entry => entry.department === "関電");
    if (!fieldNames.has(key) && fallback?.points != null) {
      row.kanden = fallback.points;
      warnings.add(`訪問販売の合計を確認できないため、アポランの関電の値を使用：${row.name}`);
    }
  }
  for (const row of customer) {
    for (const key of ["文字列__1行__46", "AP名"]) {
      const field = row.payload[key] as { value: string } | undefined;
      if (field?.value) person(field.value);
    }
  }
  for (const row of credit) {
    const name = (row.payload.AP名 as { value: string } | undefined)?.value;
    if (name) person(name);
  }
  for (const [rows, column] of [[customer, "telema"], [credit, "credit"]] as const) {
    const grid = calculateJissekiSheet({
      yearMonth: month.slice(0, 7), sourceRows: rows, points, commuteByName: {},
      manualInputs: { hoursByTeamByDate: {}, openRateByTeamByProduct: {} },
      people: [...people.values()].map(row => ({
        name: row.name, kot_name: null, team: "", department: "", employment_kind: "",
        base_wage: null, is_field_sales: false, sort_order: null,
      })),
    });
    for (const row of grid.rows) person(row.personName)[column] = row.totalPoints;
    for (const warning of missingKanriProducts(rows, points, month.slice(0, 7))) warnings.add(warning.message);
  }
  return { people: [...people.values()], counts, warnings: [...warnings] };
}
