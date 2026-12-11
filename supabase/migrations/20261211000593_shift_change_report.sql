begin;

insert into public.system_view_scopes(page_key,tab_key,label,default_roles) values
('system-shift','change-report','シフト：変更の集計',array['manager','admin','super_admin']::text[])
on conflict(page_key,tab_key) do update set label=excluded.label,default_roles=excluded.default_roles;

create index system_shift_change_report_idx
  on public.system_shift_change(created_at, id)
  where is_team_holiday = false and status <> 'failed';

commit;
