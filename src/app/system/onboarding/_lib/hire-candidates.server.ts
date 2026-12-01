import "server-only";
import { after } from "next/server";
import { overallStatus } from "./filemaker-accounts.server";
import { canView, viewPermissionContext } from "@/lib/auth/view-permission.server";
import { randomUUID } from "node:crypto";
import { createServerClient } from "@/app/_lib/supabase/server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { createRecord, getAllRecords, updateRecord } from "@/lib/kintone/records";
import { syncRootRoster } from "@/app/root/_lib/roster-sync.server";
import { updateKotEmployee, fetchKotEmployeeByCode, createKotEmployee, fetchKotHireEmployees, fetchKotHireOptions } from "@/app/root/_lib/kot-api";
import { signaturesComplete, lineComplete, parseHireInput, parseChecklist, checklistPriority, rosterPayload, type HireCandidate, type HireChecklist } from "./hire-candidates";
export class HireError extends Error { constructor(message: string, public status = 400) { super(message); } }
export async function hireAdminContext(readTab?: "candidates" | "confirmations") {
 if (readTab) {
  try {
   const context = await viewPermissionContext();
   if (!(await canView("system-onboarding", readTab, context.viewer))) throw new HireError("閲覧権限がありません",403);
   return {db:getSupabaseAdmin(),userId:context.userId};
  } catch (error) { throw new HireError(error instanceof Error ? error.message : "閲覧権限がありません",403); }
 }
 const db = await createServerClient();
 const { data: { user } } = await db.auth.getUser();
 if (!user) throw new HireError("閲覧権限がありません",403);
 const { data, error } = await db.from("root_employees").select("garden_role").eq("user_id",user.id).eq("is_active",true).is("deleted_at",null).maybeSingle();
 if (error || data?.garden_role !== "super_admin") throw new HireError("閲覧権限がありません",403);
 return { db: getSupabaseAdmin(), userId: user.id };
}
type Context = Awaited<ReturnType<typeof hireAdminContext>>;
function checked<T>(result: { data: T; error: unknown }): T {
 if (result.error) throw new HireError("保存・読み込みができませんでした。時間をおいてお試しください。",503);
 return result.data;
}
export async function listCandidates({db}: Context, tab?: "candidates" | "confirmations") {
 const rows = checked(await (tab === "confirmations" ? db.from("system_hire_candidates").select("*").eq("status","hired") : tab === "candidates" ? db.from("system_hire_candidates").select("*").in("status",["planned","hiring","no_show"]) : db.from("system_hire_candidates").select("*")).order("hire_date",{ascending:false})) as HireCandidate[];
 if(rows.length){
  const requests = checked(await db.from("system_filemaker_account_requests").select("hire_candidate_id,status,files").in("hire_candidate_id",rows.map(r=>r.id))) ?? [];
  for(const row of rows) {
   const request=requests.find(r=>r.hire_candidate_id===row.id);
   if(request){
    const files={...request.files,roster:request.files.roster??{status:"waiting"}};
    row.filemaker_request={...request,files,status:overallStatus(files)};
   }else row.filemaker_request=null;
  }
 }
 const ids = rows.filter(r => r.status === "hired" && r.employee_id).map(r => r.employee_id!);
 if (!ids.length) return rows;
 const [onboarding, employees] = await Promise.all([
  db.from("system_onboarding").select("employee_id,status").in("employee_id",ids),
  db.from("root_employees").select("employee_id,line_user_id,employment_type").in("employee_id",ids).is("deleted_at",null),
 ]);
 const statuses = new Map((checked(onboarding) ?? []).map(r => [r.employee_id,r.status]));
 const employmentTypes = new Map((checked(employees) ?? []).map(r => [r.employee_id,r.employment_type]));
 const lines = new Map((checked(employees) ?? []).map(r => [r.employee_id,!!r.line_user_id]));
 return rows.map(r => r.status === "hired" ? {...r,employment_type:employmentTypes.get(r.employee_id) ?? r.employment_type,onboarding_status:statuses.get(r.employee_id) ?? null,line_registered:lines.get(r.employee_id) ?? false} : r)
  .sort((a,b) => checklistPriority(a)-checklistPriority(b));
}
export async function candidateOptions({db}: Context) {
 const companies = checked(await db.from("root_companies").select("company_id,company_name").order("established_on",{ascending:true}));
 // KOT の選択肢は控えをすぐ返し、10 分より古ければ返したあと裏で取り直す（KOT は毎回 4 秒以上かかる・止まる時間もある・2026-10-30）。控えが無いときだけその場で取りに行く
 const admin = getSupabaseAdmin();
 const refresh = async () => {
  const options = await fetchKotHireOptions();
  checked(await admin.from("system_kot_options_cache").upsert({ id: "hire", divisions: options.divisions, working_types: options.workingTypes, updated_at: new Date().toISOString() }));
  return options;
 };
 const { data } = await admin.from("system_kot_options_cache").select("divisions,working_types,updated_at").eq("id", "hire").maybeSingle();
 if (data) {
  if (Date.now() - Date.parse(data.updated_at) > 10 * 60_000) {
   after(async () => {
    try { await refresh(); }
    catch (error) { console.error("[hire-kot-options] Refresh failed", error); }
   });
  }
  return { divisions: data.divisions, workingTypes: data.working_types, companies, cached: true };
 }
 return { ...await refresh(), companies };
}
export async function saveCandidate(context: Context, raw: unknown, id?: string) {
 const {db,userId} = context;
 if (raw && typeof raw === "object" && Object.hasOwn(raw,"identity")) {
  if (!id || Object.keys(raw).some(key=>key!=="identity")) throw new HireError("入力内容を確認してください");
  return completeHireIdentity(context,id,(raw as {identity:unknown}).identity);
 }
 if (raw && typeof raw === "object" && Object.hasOwn(raw,"checklist")) {
  if (!id || Object.keys(raw).some(key => key !== "checklist")) throw new HireError("確認する項目を選び直してください");
  // line_skipped も共通の許可リストで検証し、操作者と時刻を保存する。
  const changes = parseChecklist((raw as {checklist:unknown}).checklist);
  const current = checked(await db.from("system_hire_candidates").select("status,checklist,line_verified_at,line_display_renamed_at,employee_id,employment_type").eq("id",id).maybeSingle());
  if (!current || current.status !== "hired") throw new HireError("入社済みの方だけ確認できます");
  let employmentType = current.employment_type;
  if (current.employee_id) {
   const employee = checked(await db.from("root_employees").select("employment_type").eq("employee_id",current.employee_id).maybeSingle());
   employmentType = employee?.employment_type ?? employmentType;
  }
  current.employment_type = employmentType;
  if (employmentType === "派遣" && Object.keys(changes).some(key => /^(contract|nda|emergency)_/.test(key))) throw new HireError("派遣のため締結の変更はできません",409);
  if (changes.line_skipped === true && !signaturesComplete(current)) throw new HireError("①の締結がそろうと進めます",409);
  if (changes.filemaker_added === true && (!signaturesComplete(current) || !lineComplete(current))) throw new HireError("①の締結と②の LINE 確認と表示名の変更が済むと進めます",409);
  for (const key of Object.keys(changes)) {
   const waiver = `${key.split("_")[0]}_not_required` as keyof HireChecklist;
   if ((key.endsWith("_sent") || key.endsWith("_signed")) && current.checklist?.[waiver] && changes[waiver] !== false) throw new HireError("締結しないを外してから変更してください",409);
  }
  const checklist: HireChecklist = {...current.checklist};
  const now = new Date().toISOString();
  for (const key of Object.keys(changes) as (keyof HireChecklist)[]) {
   if (changes[key]) checklist[key] = {checked_at:now,checked_by:userId};
   else delete checklist[key];
  }
  const updated = checked(await db.from("system_hire_candidates").update({checklist,updated_at:now}).eq("id",id).eq("status","hired").eq("checklist",JSON.stringify(current.checklist)).select().maybeSingle());
  if (!updated) throw new HireError("ほかの方が更新しました。画面を更新してもう一度お試しください",409);
  return updated;
 }
 if (id && (raw as {status?: string})?.status === "no_show") {
  const row = checked(await db.from("system_hire_candidates").update({status:"no_show",updated_at:new Date().toISOString()}).eq("id",id).eq("status","planned").is("processing_token",null).select().maybeSingle());
  if (!row) throw new HireError("この方の入社処理はすでに始まっています",409);
  return row;
 }
 const input = parseHireInput(raw);
 const values = {...input,birthday:input.birthday || null,gender:input.gender || null,haken_party_id:input.employment_type === "派遣" ? input.haken_party_id : null,haken_period_end:input.employment_type === "派遣" ? input.haken_period_end : null};
 if (input.employment_type === "派遣") {
  const party = checked(await db.from("system_haken_party").select("id").eq("id", input.haken_party_id).single());
  if (!party) throw new HireError("派遣会社を確認してください");
 }
 const company = checked(await db.from("root_companies").select("company_id").eq("company_id",input.company_id).maybeSingle());
 if (!company) throw new HireError("所属法人を確認してください");
 if (!id) return checked(await db.from("system_hire_candidates").insert({...values,created_by:userId}).select().single());
 const row = checked(await db.from("system_hire_candidates").update({...values,updated_at:new Date().toISOString()}).eq("id",id).eq("status","planned").is("processing_token",null).is("employee_number",null).select().maybeSingle());
 if (!row) throw new HireError("入社処理が始まっているため変更できません",409);
 return row;
}
const field = (r: Record<string, unknown>, key: string) => String((r[key] as {value?:unknown})?.value ?? "");
const normalizeName = (s: string) => s.replace(/[\s　]/g, "");
export async function ensureRoster(c: HireCandidate, companyName: string) {
 const app = process.env.KINTONE_EMPLOYEE_ROSTER_APP_ID || "56";
 const token = process.env.KINTONE_EMPLOYEE_ROSTER_TOKEN || "";
 const records = await getAllRecords(app,token,'従業員ステータス in ("在籍中")', ["$id","従業員名_姓名","生年月日","社員番号","打刻ID"]).catch(()=>{throw new HireError(`社員番号 ${c.employee_number} の登録前に Kintone 名簿を読み込めませんでした。名簿の API トークンの閲覧権限と接続を確認してから［続きから］を押してください。`);});
 const matches = records.filter(r => c.birthday ? normalizeName(field(r,"従業員名_姓名")) === normalizeName(c.last_name+c.first_name) && field(r,"生年月日") === c.birthday : !!c.employee_number && !!field(r,"社員番号") && !!field(r,"打刻ID") && Number(field(r,"社員番号")) === Number(c.employee_number) && Number(field(r,"打刻ID")) === Number(c.employee_number));
 if (matches.length > 1) throw new HireError(`Kintone 名簿に『${c.last_name} ${c.first_name}』さん（生年月日 ${c.birthday}）が ${matches.length} 件あります。重複しているレコードを 1 件にしてから［続きから］を押してください。`,409);
 if (matches.length) {
  const r = matches[0];
  if (Number(field(r,"社員番号")) !== Number(c.employee_number) || Number(field(r,"打刻ID")) !== Number(c.employee_number)) throw new HireError(`Kintone 名簿に『${c.last_name} ${c.first_name}』さん（生年月日 ${c.birthday}）が別の番号（社員番号 ${field(r,"社員番号") || "なし"}／打刻ID ${field(r,"打刻ID") || "なし"}）で登録されています。名簿のその方の社員番号と打刻ID を ${c.employee_number} に直してから［続きから］を押してください。`,409);
  return field(r,"$id");
 }
 try {
  const result = await createRecord(app,token,rosterPayload(c,companyName));
  if (!/^\d+$/.test(result.id)) throw new Error("invalid record id");
  return result.id;
 } catch (e) {
  if (e instanceof Error && e.message === "kintone_403") throw new HireError(`社員番号 ${c.employee_number} を Kintone 名簿に登録できませんでした。名簿の API トークンに『レコード追加』の権限を付けてから［続きから］を押してください。`);
  throw new HireError(`社員番号 ${c.employee_number} を Kintone 名簿に登録できませんでした。名簿の接続と登録内容を確認してから［続きから］を押してください。`);
 }
}
export async function hireCandidate({db,userId}: Context, id: string, prepare = false) {
 const token = randomUUID();
 const row = checked(await db.from("system_hire_candidates").update({processing_token:token,processing_started_at:new Date().toISOString(),updated_at:new Date().toISOString()}).eq("id",id).in("status",["planned","hiring"]).or("processing_token.is.null,processing_started_at.lt."+new Date(Date.now()-10*60_000).toISOString()).select().maybeSingle());
 if (!row) throw new HireError("処理中、または入社済みです。画面を更新してください。",409);
 const c = row as HireCandidate;
 let stage = "number";
 const persist = async (values: Record<string,unknown>) => {
  const updated = checked(await db.from("system_hire_candidates").update({...values,updated_at:new Date().toISOString()}).eq("id",id).eq("processing_token",token).select().single());
  Object.assign(c,updated);
 };
 const done = async () => { await persist({steps:{...c.steps,[stage]:{done:true,at:new Date().toISOString()}}}); };
 try {
  if (c.employment_type === "派遣") {
   if (!c.haken_party_id || !c.haken_period_end || c.haken_period_end < c.hire_date) throw new HireError("派遣会社と終了日を入力してください");
   const party = checked(await db.from("system_haken_party").select("issue_defaults").eq("id", c.haken_party_id).single());
   const officeId = party?.issue_defaults?.office_id;
   if (!officeId) throw new HireError("派遣会社の発行書類の初期値に受入事業所を設定してください");
   const office = checked(await db.from("system_haken_office").select("company_id").eq("id", officeId).single());
   if (office?.company_id !== c.company_id) throw new HireError("受入事業所と所属法人を確認してください");
  }
  // Sprout handoffs are planned before company and attendance assignments are chosen.
  if (!c.company_id || !c.kot_division_code || !c.kot_type_code) throw new HireError("会社・勤怠の所属・雇用区分を設定してから入社手続きを進めてください");
  // A reserved number survives failures and confirmation cancellation.
  if (!c.employee_number) {
   const employees = await fetchKotHireEmployees();
   const number = checked(await db.rpc("reserve_hire_employee_number",{candidate_id:id,kot_codes:employees.map(e=>e.code)}));
   c.employee_number = String(number);
   await done();
  }
  if (prepare) return c;
  await persist({status:"hiring"});
  stage = "kot";
  if (!c.steps.kot?.done) {
   if (process.env.KOT_EMPLOYEE_CREATE_ENABLED !== "true") throw new HireError(`社員番号 ${c.employee_number} の KING OF TIME 登録は停止中です（東海林さんの OK 待ち）。登録の再開後に［続きから］を押してください。`);
   const employees = await fetchKotHireEmployees();
   const existing = employees.find(e=> Number(e.code) === Number(c.employee_number));
   if (existing && (normalizeName((existing.lastName || "")+(existing.firstName || "")) !== normalizeName(c.last_name+(c.first_name || (c.employment_type === "派遣" ? "未定" : ""))))) throw new HireError(`社員番号 ${c.employee_number} は KING OF TIME で別の方（${existing.lastName || ""} ${existing.firstName || ""}）に使われています。KING OF TIME のその方の社員番号を確認・修正してから［続きから］を押してください。`,409);
   if (!existing && !c.gender) throw new HireError("KING OF TIME の中継では性別が必須です。性別を確認して入力してから［続きから］を押してください");
   if (!existing) await createKotEmployee({code:c.employee_number!,lastName:c.last_name,firstName:c.first_name || "未定",lastNamePhonetics:c.last_name_kana,firstNamePhonetics:c.first_name_kana || "ミテイ",...(c.birthday ? {birthDate:c.birthday} : {}),hiredDate:c.hire_date,gender:c.gender as "male"|"female",divisionCode:c.kot_division_code,typeCode:c.kot_type_code});
   await done();
  }
  stage = "roster";
  if (!c.kintone_roster_record_id) {
   const company = checked(await db.from("root_companies").select("company_name").eq("company_id",c.company_id).single());
   const recordId = await ensureRoster(c,company!.company_name);
   await persist({kintone_roster_record_id:recordId});
  }
  await done();
  stage = "garden";
  const existingGarden = checked(await db.from("root_employees").select("name").eq("employee_number",c.employee_number!.padStart(4,"0")).maybeSingle());
  if (existingGarden?.name && normalizeName(existingGarden.name) !== normalizeName(c.last_name+c.first_name)) throw new HireError(`社員番号 ${c.employee_number} は Garden で別の方（${existingGarden.name}）に使われています。管理者が Garden と名簿の社員番号を確認・修正してから［続きから］を押してください。`,409);
  const summary = await syncRootRoster({dryRun:false,recordIds:[c.kintone_roster_record_id!]});
  if (summary.errors.some(error => !(c.employment_type === "派遣" && !c.birthday && error === `${c.employee_number!.padStart(4,"0")} ${c.last_name}: 生年月日が空のためアカウント作成をスキップ`))) throw new HireError(`社員番号 ${c.employee_number} の Kintone 名簿から Garden への反映に失敗しました。管理者が名簿の登録内容と同期処理のエラーを確認・修正してから［続きから］を押してください。`);
  const employee = checked(await db.from("root_employees").select("employee_id,user_id").eq("employee_number",c.employee_number!.padStart(4,"0")).single());
  if (!employee || (!employee.user_id && !(c.employment_type === "派遣" && !c.birthday))) throw new HireError(`社員番号 ${c.employee_number} の Garden アカウントを準備できませんでした。管理者がアカウント作成処理を確認・修正してから［続きから］を押してください。`);
  if (c.employment_type === "派遣") {
    checked(await db.rpc("create_haken_from_hire", { p_candidate: id, p_employee: employee.employee_id, p_actor: userId }));
  }
  // The existing sync defaults new employees to COMP-001; apply the selected company.
  // カナも写す（前は抜けていて、従業員マスタのカナが空になっていた・2026-12-01）
  checked(await db.from("root_employees").update({company_id:c.company_id,name:[c.last_name,c.first_name].filter(Boolean).join(" "),name_kana:[c.last_name_kana,c.first_name_kana].filter(Boolean).join("　"),birthday:c.birthday || null}).eq("employee_id",employee!.employee_id));
  await done();
  await persist({employee_id:employee!.employee_id,status:"hired",...(c.employment_type === "派遣" ? {checklist:{...c.checklist,...Object.fromEntries(["contract","nda","emergency"].map(key=>[`${key}_not_required`,{checked_at:new Date().toISOString(),checked_by:userId}]))}} : {})});
  return c;
 } catch (e) {
  const stageName = {number:"社員番号の採番",kot:"KING OF TIME 登録",roster:"Kintone 名簿への登録",garden:"Garden への反映"}[stage];
  const message = e instanceof HireError ? e.message : `社員番号 ${c.employee_number || "未決定"} の${stageName}を完了できませんでした。${e instanceof Error && e.message.startsWith("KING OF TIME が止まって") ? "KING OF TIME が止まっている時間帯です。利用できる時間になってから" : "管理者が接続と登録内容を確認してから"}［続きから］を押してください。`;
  await persist({steps:{...c.steps,[stage]:{done:false,at:new Date().toISOString(),error:message}}});
  return c;
 } finally {
  checked(await db.from("system_hire_candidates").update({processing_token:null,processing_started_at:null}).eq("id",id).eq("processing_token",token));
 }
}
export async function hireResponse(action: (context: Context) => Promise<unknown>, tab?: "candidates" | "confirmations") {
 try { return Response.json(await action(await hireAdminContext(tab))); }
 catch(e) { return Response.json({error:e instanceof Error ? e.message : "処理できませんでした"},{status:e instanceof HireError ? e.status : 400}); }
}

export async function completeHireIdentity({db}: Context,id:string,raw:unknown) {
 const current = checked(await db.from("system_hire_candidates").select("*").eq("id",id).maybeSingle()) as HireCandidate | null;
 if (!current || current.status !== "hired" || current.employment_type !== "派遣" || !current.employee_id || !current.employee_number || !current.kintone_roster_record_id) throw new HireError("派遣の入社情報を確認してください",409);
 if (!raw || typeof raw !== "object" || Array.isArray(raw) || Object.keys(raw).some(key=>!["first_name","first_name_kana","birthday","gender"].includes(key))) throw new HireError("入力内容を確認してください");
 const full = parseHireInput({...current,...raw,employment_type:"アルバイト"});
 const identity = {first_name:full.first_name,first_name_kana:full.first_name_kana,birthday:full.birthday,gender:full.gender};
 const next = {...current,...identity};
 let warning = "";
 try {
  if (process.env.KOT_EMPLOYEE_UPDATE_ENABLED !== "true") throw new Error("KING OF TIME の変更は止めています");
  const employee = await fetchKotEmployeeByCode(current.employee_number);
  await updateKotEmployee(employee.key,{lastName:next.last_name,firstName:next.first_name,lastNamePhonetics:next.last_name_kana,firstNamePhonetics:next.first_name_kana,birthDate:next.birthday,gender:next.gender as "male"|"female"});
 } catch(error) {
  const message = error instanceof Error ? error.message : "";
  if (!/止めています|止まって|停止中/.test(message)) throw new HireError("KING OF TIME の変更ができませんでした。接続と入力内容を確認してもう一度保存してください",503);
  warning = "KING OF TIME は手で直してください";
 }
 const record = rosterPayload(next,"");
 await updateRecord(process.env.KINTONE_EMPLOYEE_ROSTER_APP_ID || "56",process.env.KINTONE_EMPLOYEE_ROSTER_TOKEN || "",current.kintone_roster_record_id,Object.fromEntries(Object.entries(record).filter(([key])=>["従業員名_姓","従業員名_名","従業員名_姓名","従業員名_姓名カナ","生年月日"].includes(key))));
 checked(await db.from("root_employees").update({name:[next.last_name,next.first_name].join(" "),name_kana:[next.last_name_kana,next.first_name_kana].join(" "),birthday:next.birthday}).eq("employee_id",current.employee_id));
 const synced = await syncRootRoster({dryRun:false,recordIds:[current.kintone_roster_record_id]});
 if (synced.errors.length) throw new HireError("Garden のアカウント準備を完了できませんでした。接続を確認してもう一度保存してください",503);
 const updated = checked(await db.from("system_hire_candidates").update({...identity,updated_at:new Date().toISOString()}).eq("id",id).eq("status","hired").select().single());
 return {...updated,warning};
}
