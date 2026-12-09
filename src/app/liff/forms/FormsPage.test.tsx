import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
vi.mock('next/script',()=>({default:({onReady}:{onReady:()=>void})=><button onClick={onReady}>ready</button>}));
import FormsPage from './FormsPage';
beforeEach(()=>{vi.stubEnv('NEXT_PUBLIC_LIFF_FORMS_ID','123-forms');Object.assign(window,{liff:{init:vi.fn(async()=>{}),isInClient:()=>true,isLoggedIn:()=>true,getIDToken:()=> 'token'}});});
afterEach(()=>{cleanup();vi.unstubAllEnvs();vi.unstubAllGlobals();});
it('does not fetch outside LINE',async()=>{
 Object.assign(window,{liff:{init:async()=>{},isInClient:()=>false,isLoggedIn:()=>false}});
 const fetch=vi.fn();vi.stubGlobal('fetch',fetch);render(<FormsPage/>);fireEvent.click(screen.getByText('ready'));expect(await screen.findByText('LINE の中で開いてください')).toBeInTheDocument();expect(fetch).not.toHaveBeenCalled();
});
it('denies non employees',async()=>{vi.stubGlobal('fetch',vi.fn(async()=>Response.json({}, {status:403})));render(<FormsPage/>);fireEvent.click(screen.getByText('ready'));expect(await screen.findByText('この画面は従業員の方だけが使えます')).toBeInTheDocument();});
it('uses the full name, validates the fare and adds history without refetch',async()=>{
 const fetch=vi.fn().mockResolvedValueOnce(Response.json({name:' 山田　 太郎 ',rows:[],myNumber:null})).mockResolvedValueOnce(Response.json({row:{id:'1',submission_type:'commute_route',status:'received',created_at:'2026-10-29T00:00:00Z'}},{status:201}));
 vi.stubGlobal('fetch',fetch);render(<FormsPage/>);fireEvent.click(screen.getByText('ready'));
 expect(await screen.findByRole('heading',{name:'山田 太郎さんの申告'})).toBeInTheDocument();
 fireEvent.change(screen.getByLabelText('2 乗車駅（自宅の最寄り駅）'),{target:{value:'新宿'}});
 fireEvent.change(screen.getByLabelText('3 降車駅（勤務先の最寄り駅）'),{target:{value:'東京'}});
 const fare=screen.getByLabelText('4 片道の運賃（円）');
 fireEvent.change(fare,{target:{value:'0'}});
 fireEvent.change(screen.getByLabelText('5 適用希望日'),{target:{value:'2026-11-01'}});
 expect(screen.getByLabelText('6 備考')).not.toBeRequired();
 const form=screen.getByRole('button',{name:'送信する'}).closest('form')!;
 fireEvent.submit(form);
 expect(screen.getByText(/運賃は1円以上/)).toBeInTheDocument();
 expect(fetch).toHaveBeenCalledTimes(1);
 fireEvent.change(fare,{target:{value:'a200円'}});
 expect(fare).toHaveValue('200');
 fireEvent.submit(form);
 expect(await screen.findByText('送信しました。担当者が確認します。')).toBeInTheDocument();
 await waitFor(()=>expect(fetch).toHaveBeenCalledTimes(2));expect(screen.getByText(/2026\/10\/29.*受付/)).toBeInTheDocument();
 expect(JSON.parse(fetch.mock.calls[1][1].body)).toMatchObject({submission_type:'commute_route',payload:{fromStation:'新宿',toStation:'東京',fare:'200',effectiveDate:'2026-11-01'}});
});

it('shows all three registrations and switches among the three forms without refetching',async()=>{
 const fetch=vi.fn().mockResolvedValue(Response.json({name:'山田 太郎',rows:[],myNumber:{status:'confirmed',submitted_at:'2026-11-01',my_number_last4:'5678'},current:{commute_route:'日額 400円（片道 200円・上限なし） / 最寄り駅：新宿',bank_account:'銀行 支店 普通 ****4567'}}));
 vi.stubGlobal('fetch',fetch);render(<FormsPage/>);fireEvent.click(screen.getByText('ready'));
 expect(await screen.findByText('現在の登録内容')).toBeInTheDocument();
 expect(screen.getByText(/日額 400円/)).toBeVisible();
 expect(screen.getByText('銀行 支店 普通 ****4567')).toBeVisible();
 expect(screen.getByText('提出済み')).toBeVisible();
 expect(screen.getAllByRole('radio')).toHaveLength(3);
 fireEvent.click(screen.getByRole('radio',{name:'給与受取口座の変更'}));
 const ordinary=screen.getByRole('radio',{name:'普通'});
 expect(ordinary).toBeChecked();
 expect(ordinary.compareDocumentPosition(screen.getByLabelText(/口座番号/)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
 expect(screen.getAllByRole('radio')).toHaveLength(4);
 expect(screen.queryByText('種別は「普通」で受け付けます。')).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole('radio',{name:'マイナンバーの提出'}));
 expect(screen.getByLabelText(/マイナンバー（12桁）/)).toBeVisible();
 expect(screen.getByLabelText(/カードの写真/)).toBeVisible();
 expect(screen.queryByRole('button',{name:'マイナンバーを提出する'})).not.toBeInTheDocument();
 expect(fetch).toHaveBeenCalledTimes(1);
});
it('shows unregistered for missing current registration',async()=>{
 vi.stubGlobal('fetch',vi.fn().mockResolvedValue(Response.json({name:'山田',rows:[]})));render(<FormsPage/>);fireEvent.click(screen.getByText('ready'));
 expect(await screen.findAllByText('未登録')).toHaveLength(2);
 expect(screen.getByText('未提出')).toBeVisible();
});

it('submits the embedded form using the same LINE token and updates the status',async()=>{
 const fetch=vi.fn()
  .mockResolvedValueOnce(Response.json({name:'山田 太郎',rows:[],myNumber:null}))
  .mockResolvedValueOnce(Response.json({row:{status:'pending',submitted_at:'2026-12-09',my_number_last4:'9018'}}));
 vi.stubGlobal('fetch',fetch);
 render(<FormsPage/>);
 fireEvent.click(screen.getByText('ready'));
 fireEvent.click(await screen.findByRole('radio',{name:'マイナンバーの提出'}));
 fireEvent.click(screen.getByRole('checkbox',{name:/利用目的を確認しました/}));
 fireEvent.change(screen.getByLabelText(/マイナンバー（12桁）/),{target:{value:'123456789018'}});
 fireEvent.change(screen.getByLabelText(/カードの写真/),{target:{files:[new File(['photo'],'photo.png',{type:'image/png'})]}});
 fireEvent.submit(screen.getByRole('button',{name:'送信する'}).closest('form')!);
 expect(await screen.findByText('提出済み')).toBeVisible();
 expect(fetch).toHaveBeenCalledTimes(2);
 expect(fetch).toHaveBeenLastCalledWith('/api/liff/my-number',expect.objectContaining({
  method:'POST',headers:{Authorization:'Bearer token'},body:expect.any(FormData),
 }));
});
