begin;

insert into public.system_view_scopes(page_key,tab_key,label,default_roles) values
('system-shift','mine','シフト：自分のシフトを提出',array['toss','closer','cs','staff','outsource','manager','admin','super_admin']::text[]),
('system-shift','confirmed','シフト：確定した自分のシフト',array['toss','closer','cs','staff','outsource','manager','admin','super_admin']::text[]),
('system-line','send-list','公式LINE：送信一覧',array['super_admin']::text[]),
('system-forms-kanden','','関電 申込の送信',array['staff','outsource','manager','admin','super_admin']::text[]),
('system-haken','','派遣管理',array['manager','admin','super_admin']::text[]),
('system-product-points','','付与ポイント表',array['manager','admin','super_admin']::text[])
on conflict(page_key,tab_key) do update set label=excluded.label,default_roles=excluded.default_roles;

commit;
