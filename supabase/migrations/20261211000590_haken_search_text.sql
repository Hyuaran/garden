begin;

/* $catalog$[
  {"table":"system_haken_party","fields":[{"path":["name"],"phone":false},{"path":["office_name"],"phone":false},{"path":["address"],"phone":false},{"path":["note"],"phone":false}]},
  {"table":"system_haken_worker","fields":[{"path":["name"],"phone":false},{"path":["end_reason"],"phone":false}]}
]$catalog$ */
create view public.search_v_system_haken_party with (security_invoker=true) as
 select t.*,public.garden_search_join(
   public.search_norm(t.name,false),public.search_norm(t.office_name,false),
   public.search_norm(t.address,false),public.search_norm(t.note,false)
 ) as search_text from public.system_haken_party t;
create index system_haken_party_search_trgm_idx on public.system_haken_party using gin
 ((public.garden_search_join(
   public.search_norm(name,false),public.search_norm(office_name,false),
   public.search_norm(address,false),public.search_norm(note,false)
 )) public.gin_trgm_ops);

create view public.search_v_system_haken_worker with (security_invoker=true) as
 select t.*,public.garden_search_join(public.search_norm(t.name,false),public.search_norm(t.end_reason,false))
 as search_text from public.system_haken_worker t where t.deleted_at is null;
create index system_haken_worker_search_trgm_idx on public.system_haken_worker using gin
 ((public.garden_search_join(public.search_norm(name,false),public.search_norm(end_reason,false))) public.gin_trgm_ops)
 where deleted_at is null;

revoke all on public.search_v_system_haken_party,public.search_v_system_haken_worker from public,anon,authenticated;
grant select on public.search_v_system_haken_party,public.search_v_system_haken_worker to service_role;

commit;
