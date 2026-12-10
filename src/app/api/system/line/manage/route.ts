import { loadScheduledBroadcasts, manageSchedule } from '@/lib/line/scheduled.server';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { checked, loadLineData, requireLineAdmin } from '@/lib/line/tags.server';
import { personalize, recipients } from '@/lib/line/tags';
import { sendBroadcastRecipients } from '@/lib/line/broadcast-recipients.server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { beginBroadcastImageUpload, finishBroadcastImageUpload, validateBroadcastImages } from '@/lib/line/broadcast-images.server';
import { validateTextPosition } from '@/lib/line/broadcast-images';
import { broadcastMessages, getLineStaffQuota, pushLineStaff } from '@/lib/line/staff-client';
import { applyRichMenus, loadMenuSettings, syncRichMenus } from '@/lib/line/richmenu.server';
import { validContactUrl, roleLabels } from '@/lib/line/richmenu';
import { statusOf } from '@/lib/line/tags';
export const runtime='nodejs';
function sign(value:string) { const secret=process.env.LINE_STAFF_CHANNEL_SECRET; if(!secret) throw new Error('送信の設定を確認してください。'); return createHmac('sha256',secret).update(value).digest('hex'); }
export async function GET() {
  if(!await requireLineAdmin()) return NextResponse.json({}, {status:403});
  try {
    const [data,broadcast,greeting,richmenu,contacts]=await Promise.all([loadLineData(),requireLineAdmin('broadcast'),requireLineAdmin('greeting'),requireLineAdmin('richmenu'),requireLineAdmin('contacts')]);
    const menu=richmenu||contacts ? await loadMenuSettings(data.employees) : {contacts:[],menus:[]};
    return NextResponse.json({
      ...data,
      ...menu,
      templates: broadcast ? data.templates : [],
      history: broadcast ? data.history : [],
      scheduled: broadcast ? await loadScheduledBroadcasts() : [],
      greetings: greeting ? data.greetings : [],
    });
  } catch { return NextResponse.json({error:'一覧を取得できませんでした。'}, {status:500}); }
}
export async function POST(request:Request) {
  try {
    const b=await request.json();
    const tabs: Record<string, string> = {
      schedule: 'broadcast',
      scheduleUpdate: 'broadcast',
      scheduleCancel: 'broadcast',
      templateSave: 'broadcast',
      templateDelete: 'broadcast',
      imageUploadStart: 'broadcast',
      imageUploadFinish: 'broadcast',
      preview: 'broadcast',
      send: 'broadcast',
      tag: 'tags',
      deleteTag: 'tags',
      member: 'tags',
      team: 'tags',
      greeting: 'greeting',
      test: 'greeting',
      assignment: 'richmenu',
      applyMenus: 'richmenu',
      contact: 'richmenu',
      employeeContact: 'contacts',
    };
    const tab=tabs[b.action];
    if(!tab) return NextResponse.json({}, {status:403});
    const admin=await requireLineAdmin(tab); if(!admin) return NextResponse.json({}, {status:403});
    if (['schedule', 'scheduleUpdate', 'scheduleCancel'].includes(b.action)) {
      return NextResponse.json(await manageSchedule(b, admin.employee_id));
    }
    if (b.action === 'imageUploadStart') {
      return NextResponse.json(await beginBroadcastImageUpload(admin.employee_id, b.type, b.size));
    }
    if (b.action === 'imageUploadFinish') {
      return NextResponse.json(await finishBroadcastImageUpload(admin.employee_id, b.id));
    }
    const db=getSupabaseAdmin();
    if(b.action==='templateSave') {
      if(typeof b.label!=='string'||!b.label.trim()||b.label.length>100||typeof b.title!=='string'||!b.title.trim()||b.title.length>200||typeof b.body!=='string'||!b.body.trim()||b.body.length>5000||!Array.isArray(b.tags)||b.tags.some((t: {kind?:unknown;name?:unknown}|null)=>!t||typeof t.kind!=='string'||typeof t.name!=='string')) throw new Error('ボタンの名前・題名・送信内容・絞り込みを確認してください。');
      const tags=checked(await db.from('system_line_tag').select('kind,name')).data;
      if(b.tags.some((t:{kind:string;name:string})=>!tags?.some(x=>x.kind===t.kind&&x.name===t.name))) throw new Error('タグを選び直してください。');
      const row={label:b.label.trim(),title:b.title,body:b.body,tags:b.tags.map((t:{kind:string;name:string})=>({kind:t.kind,name:t.name})),updated_at:new Date().toISOString(),updated_by:admin.employee_id,updated_by_name:admin.name};
      if(b.id) checked(await db.from('system_line_broadcast_template').update(row).eq('id',b.id));
      else {
        const last=checked(await db.from('system_line_broadcast_template').select('sort').order('sort',{ascending:false}).limit(1)).data;
        checked(await db.from('system_line_broadcast_template').insert({...row,sort:(last?.[0]?.sort??-1)+1}));
      }
      return NextResponse.json({ok:true});
    }
    if(b.action==='templateDelete') {
      if(typeof b.id!=='string'||!b.id) throw new Error('定型文を選び直してください。');
      checked(await db.from('system_line_broadcast_template').delete().eq('id',b.id));
      return NextResponse.json({ok:true});
    }
    if(b.action==='applyMenus') {
      await applyRichMenus();
    } else if(b.action==='assignment') {
      if(!Object.hasOwn(roleLabels,b.key) || (b.employeeId !== null && typeof b.employeeId !== 'string')) throw new Error('担当を確認してください。');
      if(b.employeeId) {
        const person=checked(await db.from('root_employees').select('*').eq('employee_id',b.employeeId).is('deleted_at',null).single()).data;
        if(!person?.line_contact_url || statusOf(person)!=='在籍中') throw new Error('連絡先のある在籍者を選んでください。');
      }
      checked(await db.from('system_line_contact').update({employee_id:b.employeeId||null,updated_at:new Date().toISOString(),updated_by:admin.employee_id}).eq('key',b.key));
    } else if(b.action==='employeeContact') {
      if(typeof b.employeeId!=='string'||typeof b.url!=='string'||b.url.length>2000||!validContactUrl('employee',b.url.trim())) throw new Error('LINE のリンクを入力してください。');
      const person=checked(await db.from('root_employees').select('*').eq('employee_id',b.employeeId).is('deleted_at',null).single()).data;
      if(!person || statusOf(person)!=='在籍中') throw new Error('在籍者を選んでください。');
      if(!b.url.trim()) {
        const roles=checked(await db.from('system_line_contact').select('key').eq('employee_id',b.employeeId)).data;
        if(roles?.length) throw new Error('先にリッチメニュータブで担当を変更してください。');
      }
      checked(await db.from('root_employees').update({line_contact_url:b.url.trim()}).eq('employee_id',b.employeeId));
    } else if(b.action==='contact') {
      if(b.key!=='guest_home') throw new Error('連絡先を確認してください。');
      if(typeof b.key!=='string'||typeof b.url!=='string'||b.url.length>2000||!validContactUrl(b.key,b.url.trim())) throw new Error(b.key==='guest_home'?'https で始まるリンクを入力してください。':'LINE のリンクを入力してください');
      const row=checked(await db.from('system_line_contact').update({url:b.url.trim(),updated_at:new Date().toISOString(),updated_by:admin.employee_id}).eq('key',b.key).select('key')).data;
      if(!row?.length) throw new Error('連絡先を確認してください。');
    } else if(b.action==='team') {
      throw new Error('Root の社員情報で変更します。');
    } else if(b.action==='tag') {
      if(b.kind !== 'free' || typeof b.name!=='string' || !b.name.trim() || b.name.length>100) throw new Error('タグの名前を確認してください。');
      if(b.id) checked(await db.from('system_line_tag').update({name:b.name.trim()}).eq('id',b.id).eq('kind',b.kind));
      else checked(await db.from('system_line_tag').insert({kind:b.kind,name:b.name.trim()}));
      if(b.id) await syncRichMenus();
    } else if(b.action==='deleteTag') {
      checked(await db.from('system_line_tag').delete().eq('id',b.id).eq('kind','free'));
    } else if(b.action==='member') {
      const tag=checked(await db.from('system_line_tag').select('kind').eq('id',b.tagId).single()).data;
      if(tag?.kind !== 'free') throw new Error('このタグは名簿から更新します。');
      if(b.add) checked(await db.from('system_line_tag_member').upsert({tag_id:b.tagId,employee_id:b.employeeId,source:'manual'}));
      else checked(await db.from('system_line_tag_member').delete().eq('tag_id',b.tagId).eq('employee_id',b.employeeId).eq('source','manual'));
      await syncRichMenus();
    } else if(b.action==='greeting') {
      if(typeof b.body!=='string'||!b.body.trim()||b.body.length>5000) throw new Error('文は1〜5000文字で入力してください。');
      const tags=checked(await db.from('system_line_tag').select('id,kind')).data;
      for(const [id,kind] of [[b.employment_tag_id,'employment'],[b.business_tag_id,'business']]) if(id&&!tags?.some(t=>t.id===id&&t.kind===kind)) throw new Error('区分を確認してください。');
      if(b.business_tag_id&&!b.employment_tag_id) throw new Error('雇用形態を選んでください。');
      const row={employment_tag_id:b.employment_tag_id||null,business_tag_id:b.business_tag_id||null,body:b.body,enabled:b.enabled!==false,updated_by:admin.employee_id,updated_at:new Date().toISOString()};
      if(b.id) checked(await db.from('system_line_greeting').update(row).eq('id',b.id)); else checked(await db.from('system_line_greeting').insert(row));
    } else if(b.action==='test') {
      if(b.confirm!==true) throw new Error('送信数に1通数えます。確認してください。');
      const own=checked(await db.from('root_employees').select('line_user_id,line_link_source,name').eq('employee_id',admin.employee_id).single()).data;
      const g=checked(await db.from('system_line_greeting').select('body').eq('id',b.id).single()).data;
      if(!own?.line_user_id||own.line_link_source==='unfollowed') throw new Error('自分のLINEを紐づけてください。');
      if(!g) throw new Error('文が見つかりません。');
      await pushLineStaff([own.line_user_id],personalize(g.body,own.name));
    } else if(b.action==='preview'||b.action==='send') {
      if(!Array.isArray(b.tagIds)||b.tagIds.some((x:unknown)=>typeof x!=='string')||typeof b.body!=='string'||!b.body.trim()||b.body.length>5000||typeof b.title!=='string'||!b.title.trim()||b.title.length>200) throw new Error('題名・文・タグを確認してください。');
      const images=validateBroadcastImages(b.images);
      const text_position=validateTextPosition(b.text_position,images.length);
      const d=await loadLineData();
      if(b.tagIds.some((id:string)=>!d.tags.some(t=>t.id===id))) throw new Error('タグを選び直してください。');
      const people=recipients(d.employees,b.tagIds,d.tags,d.members);
      const ids=[...new Set(people.map(e=>e.line_user_id!))].sort();
      const content=JSON.stringify({ids,title:b.title,body:b.body,tagIds:[...b.tagIds].sort(),actor:admin.employee_id,images,text_position});
      if(b.action==='preview') {
        const quota=await getLineStaffQuota();
        if(!ids.length || (quota.remaining!==null&&quota.remaining<ids.length)) throw new Error('送る人がいないか、今月の残り通数が足りません。');
        // 確認だけで送らなかった記録は履歴に出さない。1 時間たったものはここで片付ける（確認の有効期限は 5 分）
        checked(await db.from('system_line_broadcast').delete().is('sent_at',null).is('scheduled_at',null).lt('created_at',new Date(Date.now()-3600_000).toISOString()));
        const row=checked(await db.from('system_line_broadcast').insert({title:b.title,body:b.body,images,text_position,tag_ids:b.tagIds,recipient_count:ids.length,created_by:admin.employee_id}).select('id').single()).data;
        if(!row) throw new Error('記録を保存できませんでした。');
        const expires=Date.now()+5*60*1000;
        return NextResponse.json({people,remaining:quota.remaining,id:row.id,expires,signature:sign(content+row.id+expires)});
      }
      const expected=Buffer.from(sign(content+b.id+b.expires)); const supplied=Buffer.from(String(b.signature||''));
      if(Date.now()>Number(b.expires)||expected.length!==supplied.length||!timingSafeEqual(expected,supplied)) throw new Error('送る人をもう一度確認してください。');
      const claim=checked(await db.from('system_line_broadcast').update({sent_at:new Date().toISOString()}).eq('id',b.id).eq('created_by',admin.employee_id).is('sent_at',null).is('scheduled_at',null).select('id'));
      if(!claim.data?.length) throw new Error('この送信はすでに処理されています。');
      const messages=broadcastMessages(b.body,images,text_position);
      const result=await sendBroadcastRecipients(people,ids,messages);
      checked(await db.from('system_line_broadcast').update(result).eq('id',b.id));
      return NextResponse.json({sent:result.sent_count,failed:result.failed_count});
    } else throw new Error('操作を確認してください。');
    return NextResponse.json({ok:true});
  } catch(e) { return NextResponse.json({error:e instanceof Error?(e.message.startsWith('line_staff:')?'LINE の更新に失敗しました。保存された内容を確認して、もう一度反映してください。':e.message):'処理に失敗しました。'}, {status:400}); }
}
