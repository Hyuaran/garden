alter table public.system_line_broadcast
  add column recipients jsonb default null;
