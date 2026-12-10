'use client';
import { BroadcastMessageFields, BroadcastContent, type DraftMessage } from './BroadcastImageFields';
import BroadcastRecipients, { RecipientNames } from './BroadcastRecipients';
import { BROADCAST_LIMIT_NOTICE, BROADCAST_MESSAGE_LIMIT, storedBroadcastMessages, validateBroadcastContent, type BroadcastContentRow } from '@/lib/line/broadcast-messages';
import ScheduledBroadcasts, { ScheduleMode } from './ScheduledBroadcasts';
import type { ScheduledBroadcast } from '@/lib/line/scheduled';
import { useStoredView } from "@/lib/ui/useStoredView";
import LineSendOverlay, { type LineSendState } from "./LineSendOverlay";
import { useUrlTab } from "@/app/system/_components/SystemTabs/useUrlTab";
import RowActionButton from "@/app/system/_components/RowActionButton/RowActionButton";
import HelpButton from "@/app/system/_components/HelpButton/HelpButton";
import { useCallback, useEffect, useState } from 'react';
import { fillTemplate, templateTagIds } from './broadcast-templates';
import SystemBreadcrumb from '../_components/SystemBreadcrumb/SystemBreadcrumb';
import pageSearchStyles from '../_components/PageSearchSlot/PageSearchSlot.module.css';
import SystemTabs from '../_components/SystemTabs/SystemTabs';
import UpdatedStamp, { UpdatedStampRow } from '../_components/UpdatedStamp/UpdatedStamp';
import DataTable, { type DataColumn } from '../_components/DataTable/DataTable';
import BoxSelect from '../_components/BoxSelect/BoxSelect';
import Modal from '../_components/Modal/Modal';
import { FormRow, TextField, TextArea, SelectField, SubmitButton, ResultMessage, formStyles , ActionButton, ActionRow, StatusBadge, FixedValue } from '../forms/_components/form-kit';
import { chooseGreeting, kindLabels, statusOf, type BroadcastRecipient, type Employee, type Greeting, type Tag, type Member } from '@/lib/line/tags';
import HeaderViewToggle from '../_components/HeaderViewToggle';
import RichMenuSettings from './RichMenuSettings';
import ContactSettings from './ContactSettings';
import GroupSettings from './GroupSettings';
import SendList from './SendList';
import type { SendListRow } from '@/lib/line/send-list';
import { type Contact, type MenuGroup } from '@/lib/line/richmenu';
import type { BroadcastTemplate } from '@/lib/line/broadcast-template';
import { useSystemView, SystemViewButton } from '../_components/ViewPermissionButton/SystemViewContext';
type MenuRow={group_key:MenuGroup;richmenu_id:string;created_at:string;applied_at:string|null};
type History=BroadcastContentRow & {id:string;title:string;tag_ids:string[]|null;recipient_count:number;sent_count:number;failed_count:number;created_at:string;sent_at:string|null;recipients?:BroadcastRecipient[]|null};
type Data={scheduled?:ScheduledBroadcast[];templates:BroadcastTemplate[];contacts:Contact[];menus:MenuRow[];tags:Tag[];members:Member[];employees:Employee[];greetings:Greeting[];history:History[];updatedAt:string};
type Preview={people:Employee[];remaining:number|null;id:string;expires:number;signature:string};
const emptyGreeting: Greeting={id:'',employment_tag_id:null,business_tag_id:null,body:'',enabled:true};
const DONE_MESSAGES:Record<string,string>={templateSave:'定型文を保存しました。',templateDelete:'定型文を削除しました。',test:'自分のLINEに送信しました。',applyMenus:'リッチメニューを反映しました。',deleteTag:'タグを削除しました。'};
const doneMessage=(action?:string)=>DONE_MESSAGES[action??'']??'保存しました。';
const lineTabs = [['people','人とタグ'],['greeting','あいさつ文'],['broadcast','一斉送信'],['send-list','送信一覧'],['contacts','連絡先'],['richmenu','リッチメニュー'],['groups','グループ']];

export default function LineManager() {
  const { allowedTab } = useSystemView();
  const allowed = (key:string) => allowedTab(key==='people'?'tags':key);
  const [messages, setMessages] = useState<DraftMessage[]>([{ type: 'text', text: '' }]);
  const [uploading, setUploading] = useState(false);
  const [scheduleMode, setScheduleMode] = useState(false);
  const [templateEdit,setTemplateEdit]=useState<BroadcastTemplate>();
  const [deleteTemplate,setDeleteTemplate]=useState(false);
  const [viewMode,setViewMode,viewReady]=useStoredView<'list'|'grid'>('garden.line.greeting.viewMode','list', raw=>raw==='grid'?'grid':'list', value=>value);
  const [loading,setLoading]=useState(true);
  const [data,setData]=useState<Data>(); const [tab,setTab]=useUrlTab<string>('people', key=>lineTabs.some(([id])=>id===key)); const [recipientTags,setRecipientTags]=useState<string[]>([]);
  const activeTab=allowed(tab)?tab:lineTabs.find(([id])=>allowed(id))?.[0] ?? '';
  const isSendList = activeTab === 'send-list';
  const [sendList, setSendList] = useState<{ rows: SendListRow[]; updatedAt: string }>();
  const [sendListLoading, setSendListLoading] = useState(false);
  const [message,setMessage]=useState(''); const [busy,setBusy]=useState(false); const [edit,setEdit]=useState<Greeting>();
  const [person,setPerson]=useState<Employee>(); const [tagEdit,setTagEdit]=useState<{id?:string;kind:'free'|'business';name:string}>(); const [testId,setTestId]=useState<string>();
  const [title,setTitle]=useState(''); const [preview,setPreview]=useState<Preview>(); const [sentView,setSentView]=useState<History>(); const [messageOk,setMessageOk]=useState(false); const [sendState,setSendState]=useState<LineSendState|null>(null);
  function showError(text: string) { setMessage(text); setMessageOk(false); }
  const load=useCallback(async()=>{setLoading(true);try{const r=await fetch('/api/system/line/manage',{cache:'no-store'}); const d=await r.json();if(!r.ok)throw new Error(d.error||'一覧を開けませんでした。');setData(d);}finally{setLoading(false);}},[]);
  const loadSendList = useCallback(async () => {
    setSendListLoading(true);
    setMessage('');
    setMessageOk(false);
    try {
      const response = await fetch('/api/system/line/send-list', { cache: 'no-store' });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setSendList(result);
    } catch {
      setMessage('送信一覧を取得できませんでした。');
    } finally {
      setSendListLoading(false);
    }
  }, []);
  useEffect(()=>{
    if (isSendList) void loadSendList();
    else void load().catch(e=>setMessage(e.message));
  },[isSendList,load,loadSendList]);
  // 成功の知らせは 4 秒で消す（画面の上に浮かべるので、出ても消えても部品は動かない）
  useEffect(()=>{if(!message||!messageOk)return;const t=window.setTimeout(()=>setMessage(''),4000);return()=>window.clearTimeout(t);},[message,messageOk]);
  async function act(payload:object,refresh=true) {setBusy(true);setMessage('');setMessageOk(false);try {const r=await fetch('/api/system/line/manage',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});const result=await r.json();if(!r.ok)throw new Error(result.error);if(refresh)await load();// 人数の確認だけでは帯を出さない（送ったように見えるため）
if((payload as {action?:string}).action!=='preview'&&!((payload as {action?:string}).action==='send'&&!result.failed)){setMessage(result.failed?`${result.sent}人に送信しました。${result.failed}人への送信に失敗しました。`:(payload as {action?:string}).action==='send'?`${result.sent??''}人に送信しました。`:doneMessage((payload as {action?:string}).action));setMessageOk(!result.failed);}return result;}catch(e){setMessage(e instanceof Error?e.message:'処理に失敗しました。');return null;}finally{setBusy(false);}}
  function changeTab(value:string){setTab(value);setRecipientTags([]);setPreview(undefined);const url=new URL(location.href);url.searchParams.set('tab',value);history.replaceState(null,'',url);}
  const own=(e:Employee)=>data?.members.filter(m=>m.employee_id===e.employee_id).map(m=>m.tag_id)||[];
  const names=(e:Employee,kind:string)=>data?.tags.filter(t=>t.kind===kind&&own(e).includes(t.id)).map(t=>t.name).join('・')||'—';
  const options=(kind:string)=>data?.tags.filter(t=>t.kind===kind).map(t=>({value:t.id,label:t.name}))||[];
  const filters=data&&<div style={{display:'flex',flexWrap:'wrap',gap:12}}>{Object.entries(kindLabels).map(([kind,label])=><BoxSelect key={kind} label={label} value={recipientTags.filter(id=>data.tags.some(t=>t.id===id&&t.kind===kind))} options={[{value:'',label:'指定なし'},...options(kind)]} onChange={ids=>{setRecipientTags([...recipientTags.filter(id=>!data.tags.some(t=>t.id===id&&t.kind===kind)),...ids.filter(Boolean)]);setPreview(undefined);}} />)}</div>;
  const columns:DataColumn<Employee>[]=[{id:'name',label:'氏名',type:'text',value:e=>e.name},{id:'number',label:'社員番号',type:'text',align:'fixed',value:e=>e.employee_number},{id:'line',label:'LINEの紐づき',type:'text',align:'mark',value:e=>e.line_user_id&&e.line_link_source!=='unfollowed'?'済':'未'},...Object.entries(kindLabels).map(([kind,label]):DataColumn<Employee>=>({id:kind,label,type:'text',value:e=>names(e,kind),filterValue:e=>{const values=data?.tags.filter(t=>t.kind===kind&&own(e).includes(t.id)).map(t=>t.name)||[];return values.length?values:['—'];}}))];
  return <main className={formStyles.pageShell} style={{visibility:viewReady?"visible":"hidden"}}><header data-page-search-heading className={pageSearchStyles.heading}><SystemBreadcrumb items={[{label:'公式 LINE'}]}/><div className="garden-help-heading"><h1 style={{fontSize:30}}>公式 LINE</h1><HelpButton /></div></header><UpdatedStampRow><UpdatedStamp label="LINE" date={isSendList?sendList?.updatedAt:data?.updatedAt} onRefresh={isSendList?loadSendList:()=>load().catch(e=>setMessage(e.message))} refreshLabel="一覧を更新" busy={busy||sendListLoading}/></UpdatedStampRow>
    <HeaderViewToggle><span style={{visibility:viewReady?"visible":"hidden"}}><button type="button" disabled={activeTab!=='greeting'} aria-label={viewMode==='list'?'カード表示にする':'一覧表示にする'} title={activeTab==='greeting'?(viewMode==='list'?'カード表示にする':'一覧表示にする'):'このタブは表示の切り替えがありません'} onClick={()=>{const next=viewMode==='list'?'grid':'list';setViewMode(next);try{localStorage.setItem('garden.line.greeting.viewMode',next);}catch{}}}><svg viewBox="0 0 24 24" aria-hidden="true">{viewMode==='list'?<path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z"/>:<path d="M4 6h2M9 6h11M4 12h2M9 12h11M4 18h2M9 18h11"/>}</svg></button></span></HeaderViewToggle>
    <SystemTabs actions={<SystemViewButton tabKey={activeTab==='people'?'tags':activeTab}/>}>{lineTabs.filter(([id])=>allowed(id)).map(([id,label])=><button key={id} role="tab" aria-selected={activeTab===id} onClick={()=>changeTab(id)}>{label}</button>)}</SystemTabs>
    {activeTab==='groups'&&<GroupSettings/>}
    {isSendList&&<SendList rows={sendList?.rows??[]} loading={sendListLoading}/>}
    {message&&!templateEdit&&!edit&&<div role="alert" style={{position:'fixed',left:'50%',top:16,transform:'translateX(-50%)',zIndex:900,width:'min(92vw,640px)',display:'flex',alignItems:'center',gap:8,boxShadow:'0 8px 24px rgba(0,0,0,.25)',borderRadius:12}}><div style={{flex:1}}><ResultMessage success={messageOk}>{message}</ResultMessage></div>{!messageOk&&<button type="button" aria-label="知らせを閉じる" onClick={()=>setMessage('')} style={{border:0,background:'transparent',color:'inherit',fontSize:20,cursor:'pointer',padding:'0 8px'}}>×</button>}</div>}{!isSendList&&!data&&<p>読み込み中...</p>}
    {activeTab==='people'&&<><DataTable loading={loading} searchPlaceholder="氏名・社員番号" searchText={e=>e.name+e.employee_number} defaultSort={{id:"number",direction:"asc"}} rows={(data?.employees??[]).filter(e=>statusOf(e)!=='退職')} columns={columns} rowKey={e=>e.employee_id} onRowClick={e=>setPerson(e)}/><FormRow label="タグの管理"><button onClick={()=>setTagEdit({kind:'free',name:''})}>自由タグを作る</button>{(data?.tags??[]).filter(t=>t.kind==='free').map(t=><p key={t.id}>{t.name} <RowActionButton kind="edit" onClick={()=>setTagEdit({id:t.id,kind:'free',name:t.name})} /> <RowActionButton kind="delete" disabled={busy} onClick={()=>act({action:'deleteTag',id:t.id})} /></p>)}</FormRow></>}
    {data&&activeTab==='greeting'&&<><ActionRow><ActionButton onClick={()=>setEdit({...emptyGreeting})}>文を追加する</ActionButton></ActionRow>{viewMode==='list'?<DataTable loading={loading} rows={data.greetings} rowKey={g=>g.id} searchPlaceholder="あいさつ文" searchText={g=>g.body} defaultSort={{id:'employment',direction:'asc'}} onRowClick={g=>setEdit({...g})} columns={[
      {id:'employment',label:'雇用形態',type:'text',value:g=>data.tags.find(t=>t.id===g.employment_tag_id)?.name||'共通'},
      {id:'business',label:'事業',type:'text',value:g=>data.tags.find(t=>t.id===g.business_tag_id)?.name||'—'},
      {id:'body',label:'文',type:'text',wrap:true,value:g=>g.body.replace(/\s+/g,' '),render:g=><span style={{display:'-webkit-box',WebkitBoxOrient:'vertical',WebkitLineClamp:2,overflow:'hidden',whiteSpace:'normal',maxWidth:290}}>{g.body.replace(/\s+/g,' ')}</span>},
      {id:'count',label:'送る人数',type:'number',value:g=>data.employees.filter(e=>statusOf(e)!=='退職'&&chooseGreeting(data.greetings,own(e))?.id===g.id).length},
      {id:'state',label:'状態',type:'text',align:'mark',value:g=>g.enabled?'使用中':'使用しない'},
    ]}/>:data.greetings.map(g=><FormRow key={g.id} label={[data.tags.find(t=>t.id===g.employment_tag_id)?.name||'共通',data.tags.find(t=>t.id===g.business_tag_id)?.name].filter(Boolean).join('・')}><p style={{whiteSpace:'pre-wrap'}}>{g.body}</p><p>この文が送られる人の数：{data.employees.filter(e=>statusOf(e)!=='退職'&&chooseGreeting(data.greetings,own(e))?.id===g.id).length}人</p><ActionRow><StatusBadge muted={!g.enabled}>{g.enabled?'使用中':'使用しない'}</StatusBadge><RowActionButton kind="edit" onClick={()=>setEdit({...g})} /><ActionButton onClick={()=>setTestId(g.id)}>自分に試しに送る</ActionButton></ActionRow></FormRow>)}</>}
    {data&&activeTab==='broadcast'&&<><FormRow label="定型文"><ActionRow>{(data.templates??[]).map(t=><span key={t.id} style={{display:'inline-flex',alignItems:'center',gap:4}}><ActionButton disabled={busy || uploading || !!preview} onClick={()=>{const firstText=messages.findIndex(card=>card.type==='text');if(firstText===-1&&messages.length===BROADCAST_MESSAGE_LIMIT){showError(BROADCAST_LIMIT_NOTICE);return;}const {ids,missing}=templateTagIds(t,data.tags);setRecipientTags(ids);const now=new Date();setTitle(fillTemplate(t.title,now));const card={type:'text' as const,text:fillTemplate(t.body,now)};setMessages(firstText===-1?[...messages,card]:messages.map((item,index)=>index===firstText?card:item));setPreview(undefined);setMessage(missing.length?`タグ「${missing.join('・')}」が見つからないため、その絞り込みは入っていません。`:'');setMessageOk(false);}}>{t.label}</ActionButton><RowActionButton kind="edit" label={`${t.label}を変更する`} disabled={busy} onClick={()=>{setTemplateEdit({...t});setDeleteTemplate(false);}}/></span>)}<ActionButton disabled={busy} onClick={()=>{setTemplateEdit({id:'',label:'',title:'',body:'',tags:[],sort:0});setDeleteTemplate(false);}}>＋ 定型文を追加</ActionButton></ActionRow></FormRow>{filters}<FormRow required label="1 題名"><TextField required aria-label="題名" value={title} maxLength={200} onChange={e=>{setTitle(e.target.value);setPreview(undefined);}}/></FormRow><BroadcastMessageFields label="2 送信内容" messages={messages} uploading={uploading} onUploading={setUploading}
        disabled={busy || !!preview} onError={showError} onChange={setMessages} />
      <ScheduleMode
        message={messageOk ? undefined : message}
        draft={{ title, messages, tagIds: recipientTags }}
        data={data}
        busy={busy || uploading}
        enabled={scheduleMode}
        onModeChange={setScheduleMode}
        act={act}
        onError={showError}
        onReset={() => {
          setTitle('');
          setMessages([{ type: 'text', text: '' }]);
          setRecipientTags([]);
        }}
      />
      {!scheduleMode&&<SubmitButton busy={busy} disabled={uploading} onClick={async()=>{try{if(!title.trim())throw new Error('題名・送信内容を入力してください。');validateBroadcastContent(messages);}catch(error){showError((error as Error).message);return;}const r=await act({action:'preview',tagIds:recipientTags,title,messages},false);if(r)setPreview(r);}}>送信する</SubmitButton>}
      <ScheduledBroadcasts data={data} busy={busy} act={act} message={messageOk ? undefined : message} />
      <DataTable loading={loading} emptyText="まだ送っていません。" searchPlaceholder="題名・送信内容" searchText={r=>r.title+" "+r.body} defaultSort={{id:"date",direction:"desc"}} rows={data.history} rowKey={r=>r.id} onRowClick={r=>setSentView(r)} columns={[{id:'title',label:'題名',type:'text',value:r=>r.title},{id:'date',label:'日時',type:'text',align:'fixed',value:r=>new Date(r.sent_at??r.created_at).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'})},{id:'count',label:'人数',type:'number',value:r=>r.recipient_count},{id:'sent',label:'送信済',type:'number',value:r=>r.sent_count},{id:'failed',label:'失敗',type:'number',value:r=>r.failed_count},{id:'state',label:'状態',type:'text',value:()=>'送信済み'}]}/></>}
    {data&&activeTab==='richmenu'&&<RichMenuSettings data={data} busy={busy} act={act}/>}
    {data&&activeTab==='contacts'&&<ContactSettings data={data} busy={busy} act={act}/>}
    {templateEdit&&<Modal title={templateEdit.id?'定型文の変更':'定型文の追加'} onClose={()=>setTemplateEdit(undefined)} actions={<>{templateEdit.id&&<RowActionButton kind="delete" label={`${templateEdit.label||'定型文'}を削除する`} disabled={busy} onClick={()=>setDeleteTemplate(true)}/>}<SubmitButton busy={busy} onClick={async()=>{if(await act({...templateEdit,action:'templateSave'}))setTemplateEdit(undefined);}}>保存</SubmitButton></>}>
      {message&&<ResultMessage success={messageOk}>{message}</ResultMessage>}
      <FormRow required label="ボタンの名前"><TextField required aria-label="ボタンの名前" maxLength={100} value={templateEdit.label} onChange={e=>setTemplateEdit({...templateEdit,label:e.target.value})}/></FormRow>
      <FormRow label="絞り込み"><BoxSelect hideLabel label="絞り込み" value={templateTagIds(templateEdit,data?.tags??[]).ids} options={[{value:'',label:'指定なし'},...(data?.tags??[]).map(t=>({value:t.id,label:`${kindLabels[t.kind]??'タグ'}：${t.name}`}))]} onChange={ids=>setTemplateEdit({...templateEdit,tags:(data?.tags??[]).filter(t=>ids.includes(t.id)).map(t=>({kind:t.kind,name:t.name}))})}/>
        {/* 3 つ以上選ぶと箱の中は「3 つの…」とまとまるので、選んだタグを下に 1 つずつ見せる */}
        {templateEdit.tags.length>0&&<span aria-label="選んでいる絞り込み" style={{display:'flex',flexWrap:'wrap',gap:6,marginTop:8}}>{templateEdit.tags.map(t=><span key={t.kind+t.name} style={{padding:'2px 10px',border:'1px solid var(--line)',borderRadius:999,fontWeight:400,whiteSpace:'nowrap'}}>{(kindLabels as Record<string,string>)[t.kind]??'タグ'}：{t.name}</span>)}</span>}</FormRow>
      <FormRow required label="題名"><TextField required aria-label="定型文の題名" maxLength={200} value={templateEdit.title} onChange={e=>setTemplateEdit({...templateEdit,title:e.target.value})}/></FormRow>
      <FormRow required label="送信内容"><TextArea required aria-label="定型文の送信内容" maxLength={5000} value={templateEdit.body} onChange={e=>setTemplateEdit({...templateEdit,body:e.target.value})}/></FormRow>
      <p>使える差し込み：{'{年} {月} {令和}'}（押した日の値）</p>
      {templateEdit.updated_at&&<p>最終更新：{new Date(templateEdit.updated_at).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit',day:'2-digit',weekday:'short',hour:'2-digit',minute:'2-digit',second:'2-digit'})} {templateEdit.updated_by_name||'（はじめの登録）'}</p>}
    </Modal>}
    {deleteTemplate&&templateEdit&&<Modal title="定型文の削除" onClose={()=>setDeleteTemplate(false)} actions={<><ActionButton disabled={busy} onClick={()=>setDeleteTemplate(false)}>キャンセル</ActionButton><SubmitButton busy={busy} onClick={async()=>{if(await act({action:'templateDelete',id:templateEdit.id})){setDeleteTemplate(false);setTemplateEdit(undefined);}}}>削除する</SubmitButton></>}><p>「{templateEdit.label}」を削除しますか？</p></Modal>}
    {edit&&<Modal title="あいさつ文の編集" onClose={()=>setEdit(undefined)} actions={<>{edit.id&&<ActionButton disabled={busy} onClick={()=>{setTestId(edit.id);setEdit(undefined);}}>自分に試しに送る</ActionButton>}<SubmitButton busy={busy} onClick={async()=>{if(await act({action:'greeting',...edit}))setEdit(undefined);}}>保存</SubmitButton></>}>{message&&<ResultMessage>{message}</ResultMessage>}<FormRow label="雇用形態"><SelectField aria-label="雇用形態" value={edit.employment_tag_id||''} onChange={e=>setEdit({...edit,employment_tag_id:e.target.value||null,business_tag_id:null})}><option value="">共通</option>{options('employment').map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</SelectField></FormRow><FormRow label="事業"><SelectField aria-label="事業" disabled={!edit.employment_tag_id} value={edit.business_tag_id||''} onChange={e=>setEdit({...edit,business_tag_id:e.target.value||null})}><option value="">すべての事業</option>{options('business').map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</SelectField></FormRow><p>この文が送られる人の数：{data?.employees.filter(e=>statusOf(e)!=='退職'&&chooseGreeting([...data.greetings.filter(g=>g.id!==edit.id),{...edit,id:edit.id||'new'}],own(e))?.id===(edit.id||'new')).length}人</p><FormRow required label="文"><TextArea required aria-label="あいさつ文" value={edit.body} maxLength={5000} onChange={e=>setEdit({...edit,body:e.target.value})}/><p>名前の姓は「{'{名前}'}」で入れられます。</p></FormRow><label><input type="checkbox" checked={edit.enabled} onChange={e=>setEdit({...edit,enabled:e.target.checked})}/>この文を使う</label></Modal>}
    {person&&data&&<Modal title={person.name.trim().replace(/[\s　]+/g,' ')+'さんのタグ'} onClose={()=>setPerson(undefined)}>
      <FormRow label="雇用形態・在籍・役割"><FixedValue>{[names(person,'employment'),names(person,'status'),names(person,'role')].join('／')}（自動で付きます）</FixedValue></FormRow>
      <FormRow label="事業"><FixedValue>{names(person,'business')}</FixedValue></FormRow>
      <FormRow label="チーム"><FixedValue>{names(person,'team')}</FixedValue></FormRow>
      <FormRow label="自由タグ"><BoxSelect hideLabel label="自由タグ" value={data.tags.filter(t=>t.kind==='free'&&own(person).includes(t.id)).map(t=>t.id)} options={[{value:'',label:'なし'},...options('free')]} onChange={async ids=>{for(const t of data.tags.filter(t=>t.kind==='free')){if(own(person).includes(t.id)!==ids.includes(t.id)){const result=await act({action:'member',tagId:t.id,employeeId:person.employee_id,add:ids.includes(t.id)},false);if(!result)return;}}await load();}}/></FormRow>
      <p><a href={`/root/employees?employeeId=${encodeURIComponent(person.employee_id)}`}>Root の社員情報で変更します</a></p>
    </Modal>}
    {tagEdit&&<Modal title="タグの編集" onClose={()=>setTagEdit(undefined)} actions={<SubmitButton busy={busy} onClick={async()=>{if(await act({action:'tag',...tagEdit}))setTagEdit(undefined);}}>保存</SubmitButton>}><label>タグの名前<span className="garden-required" aria-hidden="true">＊</span><TextField required aria-label="タグの名前" maxLength={100} value={tagEdit.name} onChange={e=>setTagEdit({...tagEdit,name:e.target.value})}/></label></Modal>}
    {testId&&<Modal title="試し送信" onClose={()=>setTestId(undefined)} actions={<SubmitButton busy={busy} onClick={async()=>{const id=testId;setTestId(undefined);await act({action:'test',id,confirm:true});}}>送信する</SubmitButton>}><p>自分のLINEに送ります。送信数に1通数えます。</p></Modal>}
    {sentView&&<Modal title={sentView.title} onClose={()=>setSentView(undefined)}><FormRow label="日時"><FixedValue>{new Date(sentView.sent_at??sentView.created_at).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'})}</FixedValue></FormRow><FormRow label="送信先"><FixedValue>{(sentView.tag_ids||[]).map(id=>data?.tags.find(t=>t.id===id)?.name).filter(Boolean).join('、')||'全員'}</FixedValue></FormRow><FormRow label="人数"><FixedValue>{sentView.recipient_count}人（送信済 {sentView.sent_count}・失敗 {sentView.failed_count}）</FixedValue></FormRow><BroadcastRecipients people={sentView.recipients}/><FormRow label="状態"><FixedValue>送信済み</FixedValue></FormRow><BroadcastContent messages={storedBroadcastMessages(sentView)}/></Modal>}
    {preview&&<Modal title="送信の確認" onClose={()=>setPreview(undefined)} actions={<SubmitButton busy={busy} onClick={async()=>{const p=preview;setPreview(undefined);setSendState({phase:'sending',count:p.people.length});const result=await act({action:'send',tagIds:recipientTags,title,messages,id:p.id,expires:p.expires,signature:p.signature});if(!result){setSendState(null);return;}
      // 送れたら次の送信と混ざらないよう、絞り込み・題名・送信内容を空に戻す
      setRecipientTags([]);setTitle('');setMessages([{ type: 'text', text: '' }]);setSendState({phase:'done',sent:result.sent??0,failed:result.failed??0});if(!result.failed)window.setTimeout(()=>setSendState(null),1800);}}>送信する</SubmitButton>}><FormRow label="人数"><FixedValue>{preview.people.length}人（今月の残り {preview.remaining===null?'上限なし':`${preview.remaining}通`}）</FixedValue></FormRow><FormRow label="送信先"><FixedValue><RecipientNames people={preview.people}/></FixedValue></FormRow><FormRow label="題名"><FixedValue>{title}</FixedValue></FormRow><BroadcastContent messages={messages}/></Modal>}
    <LineSendOverlay state={sendState} onClose={()=>setSendState(null)}/>
  </main>;
}
