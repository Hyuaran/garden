import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { syncSubmissionToKintone } from './submission-kintone.server';
import { queueRosterPush } from '@/app/root/_lib/roster-push.server';
import type { SubmissionRow } from './submission-types';
vi.mock('@/lib/kintone/roster-lookup-key.server',()=>({rosterLookupKey:vi.fn(async()=>'r9230001')}));
vi.mock('@/app/root/_lib/roster-push.server',()=>({getRosterDirection:vi.fn(async()=>'garden_to_kintone'),queueRosterPush:vi.fn(async()=>({status:'held'}))}));
beforeEach(()=>{
  vi.clearAllMocks();
  vi.stubEnv('KINTONE_SUBDOMAIN','mock');vi.stubEnv('KINTONE_EMPLOYEE_ROSTER_TOKEN','roster');
  vi.stubEnv('KINTONE_COMMUTE_TOKEN','commute');vi.stubEnv('KINTONE_PAYROLL_ACCOUNT_TOKEN','bank');
  vi.stubGlobal('fetch',vi.fn(async()=>({ok:true,json:async()=>({})})));
});
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();});
it.each([['commute_route','93'],['bank_account','92']] as const)('queues %s while retaining app %s registration',async(type,app)=>{
  await syncSubmissionToKintone({employee_id:'EMP-1',submission_type:type,payload:{},proposed_one_way:100} as SubmissionRow,{name:'社員',kot_employee_id:'0001',commute_monthly_cap:1000});
  expect(queueRosterPush).toHaveBeenCalledWith('EMP-1','inbox');
  expect(fetch).toHaveBeenCalledTimes(1);
  const [,request]=vi.mocked(fetch).mock.calls[0];
  expect(request?.method).toBe('POST');expect(JSON.parse(String(request?.body)).app).toBe(app);
  // 名簿の KOTID（r923 の形の人もいる）で人を探す
  const record=JSON.parse(String(request?.body)).record;expect(record.ルックアップ?.value ?? record.ルックアップ_0?.value).toBe('r9230001');
});
it('queues even without app credentials or a KOT ID',async()=>{
  await syncSubmissionToKintone({employee_id:'EMP-1',submission_type:'bank_account',payload:{}} as SubmissionRow,{name:'社員',kot_employee_id:null,commute_monthly_cap:null});
  expect(queueRosterPush).toHaveBeenCalledWith('EMP-1','inbox');expect(fetch).not.toHaveBeenCalled();
});
it.each([
  [{station:"新宿駅"}, "新宿駅"],
  [{fromStation:"新宿駅",toStation:"東京駅",fare:200,effectiveDate:"2026-12-10",note:"転居"}, "新宿駅 → 東京駅 / 片道 200円 / 適用希望日 2026-12-10 / 備考 転居"],
] as const)("transfers the commute details while retaining the approved fare", async (payload, details) => {
  await syncSubmissionToKintone({
    id:"commute-1",employee_id:"EMP-1",submission_type:"commute_route",payload,proposed_one_way:180,
    status:"confirmed",kintone_status:"pending",kintone_note:null,created_at:"2026-12-09T00:00:00Z",
  },
    {name:"社員",kot_employee_id:"0001",commute_monthly_cap:1000});
  const record=JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]?.body)).record;
  expect(record.文字列__1行__1.value).toBe(details);
  expect(record.数値.value).toBe("180");
});
