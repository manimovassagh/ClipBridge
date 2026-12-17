-- Run once in the Supabase SQL Editor.
-- Only one row per account; a send replaces the previous text.
begin;

create table public.clipboards (
  user_id uuid primary key references auth.users(id) on delete cascade,
  content text not null default '' check (char_length(content) <= 100000),
  updated_at timestamptz not null default now()
);

alter table public.clipboards enable row level security;
revoke all on public.clipboards from anon, authenticated;
grant select, insert, update on public.clipboards to authenticated;

create policy "Read own clipboard" on public.clipboards
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "Insert own clipboard" on public.clipboards
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Update own clipboard" on public.clipboards
  for update to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create function public.touch_clipboard() returns trigger
  language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger touch_clipboard_on_write
  before insert or update on public.clipboards
  for each row execute function public.touch_clipboard();

alter publication supabase_realtime add table public.clipboards;

commit;
