import { pdKey } from "./sales-form";

export const ACQUISITIONS = ["奪還", "囲込"] as const;
export const PRODUCTS = [
  { key: "denki", label: "電灯", field: "has_denki" },
  { key: "douryoku", label: "動力", field: "has_douryoku" },
  { key: "gas", label: "ガス", field: "has_gas" },
] as const;
export const PLANS = {
  Aセット: { order: "なっトクでんき+なっトクプラン", kind: "denki", label: "電気ガスセット", gas: true },
  Bセット: { order: "なっトクでんきBiz+なっトクプラン", kind: "denki", label: "電気ガスセット", gas: true },
  A単独: { order: "なっトクでんき（ガス既契約の場合）", kind: "denki", label: "電灯のみ", gas: false },
  B単独: { order: "なっトクでんきBiz（ガス既契約の場合）", kind: "denki", label: "電灯のみ", gas: false },
  eおとく: { order: "ｅおとくプラン", kind: "denki", label: "電灯のみ", gas: false },
  ビジネス電灯: { order: "ビジネス電灯", kind: "denki", label: "電灯のみ", gas: false },
  ガス単体: { order: "関電ガスのみ", kind: "gas", label: "ガスのみ", gas: true },
} as const;
export type Plan = keyof typeof PLANS;
export const planDetails = (plan: string) => Object.hasOwn(PLANS, plan) ? PLANS[plan as Plan] : null;
export const SPECS_CHOICES = ["諸元待ち", "諸元なし"] as const;
type SpecsStatus = "あり" | typeof SPECS_CHOICES[number];

export function productFlags(plan: string, douryoku: boolean) {
  const details = planDetails(plan);
  return { has_denki: details?.kind === "denki", has_gas: details?.gas ?? false, has_douryoku: douryoku };
}

export const PHOTO_TYPES = [...PRODUCTS, { key: "specs", label: "諸元" }, { key: "receipt", label: "受領" }] as const;
export type PhotoKind = typeof PHOTO_TYPES[number]["key"];
export type PhotoSlot = { kind: PhotoKind; index: number };
export const MAX_PHOTOS = 30;
export const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
export const PHOTO_BUCKET = "leaf-kanden-photos";
export const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

export type FormInput = {
  acquisition: string; kanri_no_raw: string; customer_name: string;
  has_denki: boolean; has_douryoku: boolean; has_gas: boolean;
  urgent_sw: boolean; sw_month: number | null; note: string;
  plan: string; douryoku: boolean; specs_choice: SpecsStatus | null;
  customer?: CustomerFields;
};
export type CustomerFields = {
  kana: string; address: string; phone: string; contract: string;
  number: string; supply: string; outside: boolean; listName?: string;
};
export const EMPTY_CUSTOMER: CustomerFields = {
  kana: "", address: "", phone: "", contract: "", number: "", supply: "", outside: false,
};
export type ListCustomer = CustomerFields & { name: string; listName: string };
export type SalesProfile = {
  kana: string | null; hireDate: string | null; email: string | null;
  sent: number; completed: number; awaiting: number; urgent: number;
};
export type Submission = Omit<FormInput, "kanri_no_raw" | "plan" | "douryoku" | "specs_choice"> & {
  id: string; set_id: string; kanri_no: string | null; kanri_no_raw: string | null; employee_name: string;
  plan: string | null; specs_status: SpecsStatus; submitted_at: string; updated_at: string; photo_count: number;
  order_status?: string;
};
export const EMPTY_FORM: FormInput = {
  acquisition: "奪還", plan: "", douryoku: false, specs_choice: null, kanri_no_raw: "", customer_name: "",
  has_denki: false, has_douryoku: false, has_gas: false,
  urgent_sw: false, sw_month: null, note: "",
};

type ProductFlags = Pick<FormInput, typeof PRODUCTS[number]["field"]>;
export const acquisitionLabel = (row: ProductFlags & { plan: string | null }) => row.plan
  ? row.plan + (row.has_douryoku ? "＋動力" : "")
  : PRODUCTS.filter(p => row[p.field]).map(p => p.label).join("・");
export const urgentLabel = (row: Pick<FormInput, "urgent_sw" | "sw_month">) => row.urgent_sw ? `あり（希望月 ${row.sw_month}月）` : "なし";
export const dateInJapan = (date: Date) => new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit",
}).format(date);

export function validSlot(slot: PhotoSlot) {
  return Boolean(slot && PHOTO_TYPES.some(type => type.key === slot.kind) &&
    Number.isInteger(slot.index) && slot.index >= 1 && slot.index <= 2_147_483_647);
}

export function submissionError(input: FormInput, slots: PhotoSlot[]) {
  if (!input || !ACQUISITIONS.some(value => value === input.acquisition)) return "区分を選んでください。";
  if (typeof input.kanri_no_raw !== "string" || input.kanri_no_raw.length > 50 ||
      !pdKey(input.kanri_no_raw)) return "PD番号を確認してください。";
  if (typeof input.customer_name !== "string" || !input.customer_name.trim() || input.customer_name.length > 120) {
    return "お客様名を入力してください（120文字まで）。";
  }
  const plan = planDetails(input.plan);
  if (!plan) return "申込プランを選んでください。";
  if (typeof input.douryoku !== "boolean") return "動力のあり・なしを選んでください。";
  const validMonth = Number.isInteger(input.sw_month) && input.sw_month! >= 1 && input.sw_month! <= 12;
  if (input.urgent_sw && !validMonth) return "至急SWのときは希望月を選んでください。";
  if (typeof input.urgent_sw !== "boolean" || (input.sw_month !== null && !validMonth)) {
    return "希望月を1〜12月から選んでください。";
  }
  if (typeof input.note !== "string" || input.note.length > 2000) return "備考は2000文字までです。";
  const customer = input.customer;
  if (customer !== undefined) {
    if (!customer || typeof customer.outside !== "boolean" ||
        ([customer.kana, customer.address, customer.phone, customer.contract]).some(
          value => typeof value !== "string" || value.length > 500,
        ) || (customer.listName !== undefined && (typeof customer.listName !== "string" || customer.listName.length > 500))) {
      return "顧客情報を確認してください。";
    }
    if (typeof customer.number !== "string" || !/^(?:[0-9]{14})?$/.test(customer.number) ||
        (customer.outside && !customer.number)) return "お客様番号を14桁で入力してください。";
    if (typeof customer.supply !== "string" || !/^(?:[0-9]{22})?$/.test(customer.supply)) {
      return "供給地点番号を22桁で入力してください。";
    }
  }
  const count = (kind: PhotoKind) => slots.filter(slot => slot.kind === kind).length;
  if (!count(plan.kind)) return `${plan.label}の写メを添付してください。`;
  if (input.douryoku && !count("douryoku")) return "動力の写メを添付してください。";
  if (count("receipt") > 1 || count(plan.kind) > 1 || count("douryoku") > Number(input.douryoku) ||
      count(plan.kind === "denki" ? "gas" : "denki")) return "申込プラン・動力に合った写メを確認してください。";
  if (count("specs") ? input.specs_choice !== "あり" : !SPECS_CHOICES.some(choice => choice === input.specs_choice)) {
    return "諸元を添付するか、諸元待ち・諸元なしを選んでください。";
  }
  return "";
}
