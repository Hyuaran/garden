'use client';
import Script from 'next/script';
import { personName } from '@/lib/line/person-name';
import LiffLoading from '../_components/LiffLoading';
import { useRef, useState, type FormEvent } from 'react';
import { FormPage, FormRow, RadioGroup, TextField, TextArea, FixedValue, SubmitButton, ResultMessage, RecentList } from '@/app/system/forms/_components/form-kit';
import { submissionFields } from '@/app/system/mypage/_lib/submission-fields';
import { validateSubmission, SUBMISSION_STATUS_LABELS, type SubmissionRow } from '@/app/system/mypage/_lib/submission-types';
import { CurrentRegistrationValue } from '@/app/system/mypage/_components/CurrentRegistrationValue';
import MyNumberForm, { type MyNumberStatus } from '@/lib/my-number/MyNumberForm';
type SubmissionKind = 'commute_route' | 'bank_account';
type Kind = SubmissionKind | 'my_number';
const labels: Record<Kind,string> = {commute_route:'通勤経路の変更',bank_account:'給与受取口座の変更',my_number:'マイナンバーの提出'};
const myNumberLabels: Record<string, string> = {pending:'提出済み',confirmed:'提出済み',rejected:'差し戻し'};
const statuses = SUBMISSION_STATUS_LABELS;
type Liff = {init:(options:{liffId:string})=>Promise<void>;isInClient:()=>boolean;isLoggedIn:()=>boolean;getIDToken:()=>string|null};
export default function FormsPage() {
 const id = process.env.NEXT_PUBLIC_LIFF_FORMS_ID;
 const started = useRef(false), submitting = useRef(false), token = useRef<string|null>(null);
 const [name,setName]=useState(''), [ready,setReady]=useState(false);
 const [message,setMessage]=useState(id?'確認中です':'準備中です');
 const [current,setCurrent]=useState<Record<SubmissionKind,string>>({commute_route:'未登録',bank_account:'未登録'});
 const [myNumber,setMyNumber]=useState<MyNumberStatus|null>(null);
 const [type,setType]=useState<Kind>('commute_route');
 const [drafts,setDrafts]=useState<Record<SubmissionKind,Record<string,string>>>({commute_route:{},bank_account:{}});
 const [rows,setRows]=useState<SubmissionRow[]>([]),[sending,setSending]=useState(false),[result,setResult]=useState(''),[success,setSuccess]=useState(false);
 async function initialize() {
  if (started.current || !id) return;
  started.current=true;
  try {
   const liff=(window as unknown as {liff:Liff}).liff;
   await liff.init({liffId:id});
   if (!liff.isInClient() || !liff.isLoggedIn()) {setMessage('LINE の中で開いてください');return;}
   token.current=liff.getIDToken();
   const response=await fetch('/api/liff/submissions',{headers:{Authorization:'Bearer '+(token.current||'')},cache:'no-store'});
   const data=await response.json();
   if (!response.ok) {setMessage(response.status===401||response.status===403?'この画面は従業員の方だけが使えます':data.error||'確認できませんでした。時間をおいてもう一度お試しください。');return;}
   setName(personName(data.name));
   setRows(data.rows||[]);
   if(data.current)setCurrent(data.current);
   setMyNumber(data.myNumber);
   setReady(true);
  } catch {setMessage('確認できませんでした。時間をおいてもう一度お試しください。');}
 }
 async function submit(event:FormEvent) {
  event.preventDefault();if(submitting.current || type==='my_number')return;
  const payload = type==='bank_account' ? {...drafts[type], accountType:'普通'} : drafts[type];
  const error=validateSubmission(type,payload);setSuccess(false);setResult(error||'');if(error)return;
  submitting.current=true;setSending(true);
  try {
   const response=await fetch('/api/liff/submissions',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token.current},body:JSON.stringify({submission_type:type,payload})});
   const data=await response.json();if(!response.ok){setResult(data.error||'送信できませんでした。');return;}
   setRows(previous=>[data.row,...previous].slice(0,10));setDrafts(previous=>({...previous,[type]:{}}));setSuccess(true);setResult('送信しました。担当者が確認します。');
  } catch {setResult('送信できませんでした。時間をおいてもう一度お試しください。');}
  finally {submitting.current=false;setSending(false);}
 }
 return <div style={{maxWidth:560,margin:'0 auto',padding:16}}><FormPage title={name?name+'さんの申告':'申告'} submitterName="" employeeNumber="" embedded plain>
 {!ready?(message==='確認中です'?<LiffLoading/>:<FixedValue>{message}</FixedValue>):<>
 <FormRow label="現在の登録内容" expanded>
 <dl style={{display:'grid',gridTemplateColumns:'max-content minmax(0, 1fr)',gap:'6px 12px',margin:0}}>
 <dt>交通費</dt><dd style={{margin:0}}><CurrentRegistrationValue text={current.commute_route}/></dd>
 <dt>給与受取口座</dt><dd style={{margin:0}}><CurrentRegistrationValue text={current.bank_account}/></dd>
 <dt>マイナンバー</dt><dd style={{margin:0}}>{myNumber ? myNumberLabels[myNumber.status] : '未提出'}</dd>
 </dl>
 </FormRow>
 <FormRow label="1 申告の種類"><RadioGroup name="submission-type" label="申告の種類" options={Object.values(labels)} value={labels[type]} onChange={value=>{
  const selected = (Object.keys(labels) as Kind[]).find(kind=>labels[kind]===value);
  if(selected && !sending){setType(selected);setResult('');}
 }}/></FormRow>
 <div hidden={type!=='my_number'}>
 <MyNumberForm endpoint="/api/liff/my-number" authorization={'Bearer '+token.current} initialRow={myNumber} onSubmitted={setMyNumber}/>
 </div>
 {type!=='my_number'&&<form onSubmit={submit}>
 {submissionFields[type].map(([key,label,input,optional],index)=>{
  if(input==='ordinary')return <FormRow key={key} label={`${index+2} ${label}`}><RadioGroup name="account-type" label={label} options={['普通']} value="普通" onChange={()=>{}}/></FormRow>;
  const field = {
   id:'submission-'+key,
   value:drafts[type][key]||'',
   required:!optional,
   disabled:sending,
   onChange:(event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>)=>{
    const value = input==='fare' ? event.target.value.replace(/\D/g,'') : event.target.value;
    setDrafts(previous=>({...previous,[type]:{...previous[type],[key]:value}}));
   },
  };
  return <FormRow required={!optional} key={key} label={<label htmlFor={field.id}>{index+2} {label}</label>}>
   {input==='textarea'?<TextArea {...field}/>:<TextField {...field} type={input==='fare'?'text':input} inputMode={input==='fare'?'numeric':undefined} pattern={input==='fare'?'0*[1-9][0-9]*':undefined}/>}
  </FormRow>;
 })}
 <SubmitButton type="submit" busy={sending}>送信する</SubmitButton><ResultMessage success={success}>{result}</ResultMessage>
 </form>}<RecentList title="これまでの申告" items={rows.map(row=><p key={row.id}>{new Date(row.created_at).toLocaleDateString('ja-JP',{timeZone:'Asia/Tokyo'})}　{labels[row.submission_type as SubmissionKind]}　{statuses[row.status]}</p>)}/></>}
 {id&&<Script src="https://static.line-scdn.net/liff/edge/2/sdk.js" strategy="afterInteractive" onReady={()=>{void initialize();}} onError={()=>setMessage('確認できませんでした。時間をおいてもう一度お試しください。')}/>}
 </FormPage></div>;
}
