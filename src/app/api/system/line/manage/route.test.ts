import { beforeEach, expect,it,vi } from 'vitest';
import { createHmac } from 'node:crypto';
vi.mock('@/lib/line/richmenu.server',()=>({syncRichMenus:vi.fn(async()=>{}),applyRichMenus:vi.fn(async()=>{}),loadMenuSettings:vi.fn(async()=>({contacts:[],menus:[]}))}));
const mocks=vi.hoisted(()=>({admin:vi.fn(),load:vi.fn(),db:vi.fn(),quota:vi.fn(),push:vi.fn()}));
vi.mock('@/lib/line/tags.server',()=>({requireLineAdmin:mocks.admin,loadLineData:mocks.load,checked:(r:{error:unknown})=>{if(r.error)throw r.error;return r;}}));
vi.mock('@/lib/supabase/admin',()=>({getSupabaseAdmin:mocks.db}));
vi.mock('@/lib/line/staff-client',async importOriginal=>({...await importOriginal<typeof import('@/lib/line/staff-client')>(),getLineStaffQuota:mocks.quota,pushLineStaff:mocks.push,pushLineStaffMessages:mocks.push}));
import { GET,POST } from './route';
it.each(['image', 'order', 'text'])('rejects a valid %s substituted after preview', async field => {
  const origin = 'https://example.supabase.co';
  const image = (last: number) => {
    const base = origin + '/storage/v1/object/public/line-images/broadcast/00000000-0000-4000-8000-00000000000' + last;
    return { url: base + '.jpg', previewUrl: base + '_preview.jpg' };
  };
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', origin);
  try {
    mocks.admin.mockResolvedValue({ employee_id: 'admin' });
    mocks.load.mockResolvedValue({ employees: [{ employee_id: '1', is_active: true, line_user_id: 'U1' }], tags: [], members: [] });
    mocks.quota.mockResolvedValue({ remaining: 10 });
    const query = {
      delete: () => query, is: () => query, lt: async () => ({ error: null }),
      insert: vi.fn(() => query), select: () => query, single: async () => ({ data: { id: 'draft' }, error: null }),
      update: vi.fn(),
    };
    mocks.db.mockReturnValue({ from: () => query });
    const photo = { type: 'image', ...image(1) };
    const text = { type: 'text', text: 'body' };
    const draft = { title: 'title', tagIds: [], messages: [photo, text] };
    const preview = await POST(request({ action: 'preview', ...draft }));
    expect(preview.status).toBe(200);
    expect(query.insert).toHaveBeenCalledWith(expect.objectContaining({ messages: draft.messages, body: 'body', images: [image(1)] }));
    const { id, expires, signature } = await preview.json();
    const messages = field === 'image' ? [{ ...photo, ...image(2) }, text]
      : field === 'text' ? [photo, { ...text, text: '差し替え' }] : [text, photo];
    const send = await POST(request({ ...draft, action: 'send', id, expires, signature, messages }));
    expect(send.status).toBe(400);
    expect(await send.json()).toEqual({ error: '送る人をもう一度確認してください。' });
    expect(query.update).not.toHaveBeenCalled();
    expect(mocks.push).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllEnvs();
  }
});

beforeEach(()=>{vi.resetAllMocks();process.env.LINE_STAFF_CHANNEL_SECRET='test-secret';});
const request=(body:object)=>new Request('http://localhost/api/system/line/manage',{method:'POST',body:JSON.stringify(body)});
it('全権管理者以外のすべての入口を403にする',async()=>{
 mocks.admin.mockResolvedValue(null);
 expect((await GET()).status).toBe(403);
 for(const action of ['tag','member','team','contact','applyMenus','greeting','test','preview','send','imageUploadStart','imageUploadFinish','templateSave','templateDelete','schedule','scheduleUpdate','scheduleCancel'])expect((await POST(request({action}))).status).toBe(403);
 expect(mocks.db).not.toHaveBeenCalled();expect(mocks.push).not.toHaveBeenCalled();
});
it('確認時に人数と残り通数を返し、送信をしない',async()=>{
 mocks.admin.mockResolvedValue({employee_id:'admin'});
 const e={employee_id:'1',employee_number:'0001',name:'山田',is_active:true,line_user_id:'U1',hire_date:null,termination_date:null,line_link_source:'self'};
 mocks.load.mockResolvedValue({employees:[e,{...e,employee_id:'2',line_user_id:null}],tags:[],members:[]});
 mocks.quota.mockResolvedValue({remaining:10});
 const cleanup=vi.fn(async()=>({error:null}));
 mocks.db.mockReturnValue({from:()=>({delete:()=>({is:(col:string,v:null)=>({is:(scheduled:string,empty:null)=>({lt:(c:string,iso:string)=>{expect([col,v,scheduled,empty,c]).toEqual(['sent_at',null,'scheduled_at',null,'created_at']);return cleanup();}})})}),insert:()=>({select:()=>({single:async()=>({data:{id:'draft'},error:null})})})})});
 const r=await POST(request({action:'preview',title:'連絡',body:'本文',tagIds:[]}));
 expect(r.status).toBe(200);expect(cleanup).toHaveBeenCalledTimes(1);expect(await r.json()).toMatchObject({people:[e],remaining:10,id:'draft'});expect(mocks.quota).toHaveBeenCalledTimes(1);expect(mocks.push).not.toHaveBeenCalled();
});
it('残り通数が足りなければ確認を止める',async()=>{
 mocks.admin.mockResolvedValue({employee_id:'admin'});mocks.db.mockReturnValue({});
 mocks.load.mockResolvedValue({employees:[{employee_id:'1',is_active:true,line_user_id:'U1'}],tags:[],members:[]});mocks.quota.mockResolvedValue({remaining:0});
 expect((await POST(request({action:'preview',title:'題',body:'文',tagIds:[]}))).status).toBe(400);expect(mocks.push).not.toHaveBeenCalled();
});
it('確認した人に500人ずつ送り、同じ確認からは二度送らない',async()=>{
 mocks.admin.mockResolvedValue({employee_id:'admin'});
 const employees=Array.from({length:1001},(_,i)=>({employee_id:String(i),name:`社員${i}`,line_user_id:`U${i}`,is_active:true}));
 const shared={...employees[999],employee_id:'shared',name:'同じLINEの社員'};
 mocks.load.mockResolvedValue({employees:[...employees,shared],tags:[],members:[]});
 mocks.push.mockResolvedValueOnce(undefined).mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('failure'));
 let claimed=false; const updates:object[]=[];
 mocks.db.mockReturnValue({from:()=>({update:(row:object)=>{updates.push(row);const query={eq:()=>query,is:()=>query,select:async()=>{const data=claimed?[]:[{id:'draft'}];claimed=true;return {data,error:null};},then:(resolve:(r:object)=>void)=>resolve({data:null,error:null})};return query;}})});
 const expires=Date.now()+60000;const content=JSON.stringify({ids:employees.map(e=>e.line_user_id).sort(),title:'題',tagIds:[],actor:'admin',messages:[{type:'text',text:'文'}]});
 const signature=createHmac('sha256','test-secret').update(content+'draft'+expires).digest('hex');
 const body={action:'send',title:'題',body:'文',tagIds:[],id:'draft',expires,signature};
 expect((await POST(request(body))).status).toBe(200);
 expect(mocks.push.mock.calls.map(c=>c[0].length)).toEqual([500,500,1]);
 expect(mocks.push.mock.calls[2][0]).toEqual(['U999']);
 expect(updates[1]).toEqual({sent_count:1000,failed_count:1,recipients:[...employees,shared].map(({employee_id,name,line_user_id})=>({
  employee_id,name,ok:line_user_id!=='U999',
 }))});
 expect((await POST(request(body))).status).toBe(400);expect(mocks.push).toHaveBeenCalledTimes(3);
});

it('各操作は対応するタブを判定し、他タブの権限だけでは保存できない',async()=>{
 mocks.admin.mockImplementation(async(tab:string)=>tab==='tags'?{employee_id:'editor'}:null);
 for(const action of ['templateSave','templateDelete','preview','send','imageUploadStart','imageUploadFinish','schedule','scheduleUpdate','scheduleCancel']) {
  expect((await POST(request({action}))).status).toBe(403);
  expect(mocks.admin).toHaveBeenLastCalledWith('broadcast');
 }
 expect(mocks.db).not.toHaveBeenCalled();
});
it('定型文の追加・変更・削除と保存した人を記録する',async()=>{
 mocks.admin.mockResolvedValue({employee_id:'editor',name:'保存した人'});
 const writes:{table:string;kind:string;row:unknown}[]=[];
 mocks.db.mockReturnValue({from:(table:string)=>{
  const q={select:()=>q,eq:()=>q,order:()=>q,limit:()=>q,
   update:(row:unknown)=>{writes.push({table,kind:'update',row});return q;},
   insert:(row:unknown)=>{writes.push({table,kind:'insert',row});return q;},
   delete:()=>{writes.push({table,kind:'delete',row:null});return q;},
   then:(resolve:(r:unknown)=>unknown)=>Promise.resolve({data:table==='system_line_tag'?[{kind:'free',name:'通知'}]:[{sort:4}],error:null}).then(resolve)};
  return q;
 }});
 const fields={label:'連絡',title:'{年}年',body:'本文',tags:[{kind:'free',name:'通知'}]};
 expect((await POST(request({action:'templateSave',...fields}))).status).toBe(200);
 expect(writes[0]).toMatchObject({kind:'insert',table:'system_line_broadcast_template',row:{...fields,sort:5,updated_by:'editor',updated_by_name:'保存した人'}});
 expect((await POST(request({action:'templateSave',...fields,id:'template-id'}))).status).toBe(200);
 expect(writes[1]).toMatchObject({kind:'update',row:{updated_by:'editor'}});
 expect((await POST(request({action:'templateDelete',id:'template-id'}))).status).toBe(200);
 expect(writes[2].kind).toBe('delete');
 expect((await POST(request({action:'templateSave',...fields,label:''}))).status).toBe(400);
 expect(writes).toHaveLength(3);
});
