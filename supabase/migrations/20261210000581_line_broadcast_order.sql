alter table public.system_line_broadcast
  add column text_position integer not null default 0,
  add constraint system_line_broadcast_text_position_check
    check (text_position between 0 and jsonb_array_length(images));
