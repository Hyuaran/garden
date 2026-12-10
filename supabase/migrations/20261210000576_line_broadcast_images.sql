alter table public.system_line_broadcast
  add column images jsonb not null default '[]'::jsonb;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('line-images', 'line-images', true, 10000000, array['image/jpeg', 'image/png']),
  ('line-images-staging', 'line-images-staging', false, 10000000, array['image/jpeg', 'image/png']);
