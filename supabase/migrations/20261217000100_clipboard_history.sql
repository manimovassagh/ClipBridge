-- Add private, cross-device history without changing the existing clipboard API.
create table public.clipboard_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  content text not null check (char_length(content) between 1 and 100000),
  created_at timestamptz not null default now(),
  is_favorite boolean not null default false
);

alter table public.clipboard_history enable row level security;
revoke all on public.clipboard_history from public, anon, authenticated;
grant select, delete on public.clipboard_history to authenticated;
grant insert (user_id, content, created_at), update (is_favorite) on public.clipboard_history to authenticated;

create policy "Read own history" on public.clipboard_history
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "Insert own history" on public.clipboard_history
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Favorite own history" on public.clipboard_history
  for update to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "Delete own history" on public.clipboard_history
  for delete to authenticated using ((select auth.uid()) = user_id);

create index clipboard_history_user_recent on public.clipboard_history (user_id, created_at desc, id desc);
create index clipboard_history_user_favorites on public.clipboard_history (user_id, created_at desc, id desc) where is_favorite;

-- Preserve the latest nonempty clip already in each account, without changing it.
insert into public.clipboard_history (user_id, content, created_at)
select user_id, content, updated_at from public.clipboards where content <> '';

-- The archive and current clipboard write succeed/fail in the same transaction.
-- Clearing the current clipboard does not erase the archive. Repeated identical
-- sends while that text is still current do not create duplicate history entries.
create function public.archive_clipboard() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.content = '' then return new; end if;
  if tg_op = 'UPDATE' then
    if new.content is not distinct from old.content then return new; end if;
  end if;
  insert into public.clipboard_history (user_id, content, created_at)
  values (new.user_id, new.content, new.updated_at);
  return new;
end;
$$;

create trigger archive_clipboard_on_write
  after insert or update on public.clipboards
  for each row execute function public.archive_clipboard();
