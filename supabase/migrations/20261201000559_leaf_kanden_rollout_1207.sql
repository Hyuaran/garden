-- 関電の展開日を 12/1 → 12/7（月）に変更（2026-12-01 東海林さん「展開日を調整しました 12/7(月)予定」）
-- 関電リストと申込コードを読めるのも、それまでは全権管理者だけ
begin;
create or replace function public.soil_kanden_list_can_read() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.root_employees e
    join public.system_view_scopes s on s.tab_key = ''
      and s.page_key in ('system-forms-kanden', 'leaf-kanden-entry')
    left join public.system_view_permissions p on p.page_key = s.page_key and p.tab_key = s.tab_key
    where e.user_id = auth.uid() and e.is_active and e.deleted_at is null
      and (e.termination_date is null or e.termination_date > (now() at time zone 'Asia/Tokyo')::date)
      and (
        e.garden_role = 'super_admin'
        or ((s.page_key <> 'leaf-kanden-entry' or (now() at time zone 'Asia/Tokyo')::date >= date '2026-12-07')
          and (e.garden_role = any(coalesce(p.roles, s.default_roles)) or e.employee_id = any(p.employee_ids)))
      )
  );
$$;
create or replace function public.leaf_kanden_apply_codes_can_read() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.root_employees e
    join public.system_view_scopes s on s.page_key = 'leaf-kanden-entry' and s.tab_key = ''
    left join public.system_view_permissions p on p.page_key = s.page_key and p.tab_key = s.tab_key
    where e.user_id = auth.uid() and e.is_active and e.deleted_at is null
      and (e.termination_date is null or e.termination_date > (now() at time zone 'Asia/Tokyo')::date)
      and (e.garden_role = 'super_admin'
        or ((now() at time zone 'Asia/Tokyo')::date >= date '2026-12-07'
          and (e.garden_role = any(coalesce(p.roles, s.default_roles)) or e.employee_id = any(p.employee_ids))))
  );
$$;
commit;
