-- Private binary transfers: independent of existing clipboard/history tables.
create table public.file_batches (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 files jsonb not null,
 caption text not null default '' check (char_length(caption) <= 100000),
 status text not null default 'pending' check (status in ('pending','ready')),
 created_at timestamptz not null default now(),
 sent_at timestamptz,
 expires_at timestamptz not null default (now() + interval '48 hours'),
 check (jsonb_typeof(files)='array' and jsonb_array_length(files)>0)
);
alter table public.file_batches enable row level security;
revoke all on public.file_batches from public, anon, authenticated;
grant select, delete on public.file_batches to authenticated;
grant all on public.file_batches to service_role;
grant insert (id,user_id,files,caption), update (status) on public.file_batches to authenticated;
create policy "Reader owns file batch" on public.file_batches for select to authenticated using ((select auth.uid())=user_id and expires_at>now());
create policy "Uploader owns pending file batch" on public.file_batches for insert to authenticated with check ((select auth.uid())=user_id and status='pending');
create policy "Uploader completes own batch" on public.file_batches for update to authenticated using ((select auth.uid())=user_id and status='pending' and created_at>now()-interval '4 hours') with check ((select auth.uid())=user_id and status='ready');
create policy "Owner removes file batch" on public.file_batches for delete to authenticated using ((select auth.uid())=user_id and expires_at>now());
create index file_batches_user_recent on public.file_batches(user_id,sent_at desc,id desc) where status='ready';
create index file_batches_expiration on public.file_batches(expires_at);

-- Do not store images in the database. Only bounded metadata and optional tiny previews.
create function public.clipbridge_validate_file_batch() returns trigger language plpgsql security invoker set search_path='' as $$
declare item jsonb; total bigint:=0; unique_ids text[]:='{}';
begin
  for item in select value from jsonb_array_elements(new.files) loop
    if jsonb_typeof(item)<>'object' or coalesce(item->>'id','') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or coalesce(char_length(item->>'name'),0) not between 1 and 255
      or coalesce(item->>'mime','') not in ('image/jpeg','image/png','image/webp','image/gif','image/tiff','image/bmp','image/heic','image/heif','image/avif','image/vnd.adobe.photoshop','application/octet-stream')
      or coalesce(item->>'sha256','') !~ '^[0-9a-f]{64}$' or coalesce(item->>'size','') !~ '^[0-9]{1,9}$'
      or (item->>'size')::bigint not between 1 and 50000000
      or item->>'id'=any(unique_ids) then raise exception 'Invalid file metadata'; end if;
    if item ? 'thumbnail' and (coalesce(char_length(item->>'thumbnail'),0)>16000 or coalesce(item->>'thumbnail','') !~ '^data:image/(jpeg|webp);base64,[A-Za-z0-9+/=]+$') then raise exception 'Invalid thumbnail'; end if;
    unique_ids:=array_append(unique_ids,item->>'id');
    total:=total+(item->>'size')::bigint;
    if total>1000000000 then raise exception 'Batch exceeds 1 GB'; end if;
  end loop;
  return new;
end; $$;
create trigger validate_clipbridge_file_batch before insert on public.file_batches for each row execute function public.clipbridge_validate_file_batch();

-- One private bucket, original file bytes only. Per-file size limit (50 MB).
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('clipbridge-files','clipbridge-files',false,50000000,array['image/jpeg','image/png','image/webp','image/gif','image/tiff','image/bmp','image/heic','image/heif','image/avif','image/vnd.adobe.photoshop','application/octet-stream']);
create policy "ClipBridge owner uploads original" on storage.objects for insert to authenticated with check (
 bucket_id='clipbridge-files' and exists (
  select 1 from public.file_batches b cross join lateral jsonb_array_elements(b.files) f
  where b.user_id=(select auth.uid()) and b.status='pending' and b.created_at>now()-interval '4 hours' and b.expires_at>now()
  and storage.objects.name=b.user_id::text||'/'||b.id::text||'/'||(f->>'id')));
create policy "ClipBridge owner reads original" on storage.objects for select to authenticated using (
 bucket_id='clipbridge-files' and exists (
  select 1 from public.file_batches b cross join lateral jsonb_array_elements(b.files) f
  where b.user_id=(select auth.uid()) and b.expires_at>now()
  and storage.objects.name=b.user_id::text||'/'||b.id::text||'/'||(f->>'id')));
create policy "ClipBridge owner deletes original" on storage.objects for delete to authenticated using (
 bucket_id='clipbridge-files' and exists (
  select 1 from public.file_batches b cross join lateral jsonb_array_elements(b.files) f
  where b.user_id=(select auth.uid()) and b.expires_at>now()
  and storage.objects.name=b.user_id::text||'/'||b.id::text||'/'||(f->>'id')));

-- Only publish a group when every original object exists and has the claimed size.
create function public.clipbridge_finish_file_batch() returns trigger language plpgsql security invoker set search_path='' as $$
declare item jsonb; object_size bigint;
begin
  if old.status<>'pending' or new.status<>'ready' then raise exception 'Invalid file transfer state'; end if;
  for item in select value from jsonb_array_elements(old.files) loop
    select (metadata->>'size')::bigint into object_size from storage.objects where bucket_id='clipbridge-files' and name=old.user_id::text||'/'||old.id::text||'/'||(item->>'id');
    if object_size is distinct from (item->>'size')::bigint then raise exception 'An uploaded file is missing or incomplete'; end if;
  end loop;
  new.sent_at:=now(); new.expires_at:=now()+interval '48 hours';
  return new;
end; $$;
create trigger finish_clipbridge_file_batch before update of status on public.file_batches for each row execute function public.clipbridge_finish_file_batch();

-- Deleting a batch must remove its files first, through the Storage API.
create function public.clipbridge_guard_batch_delete() returns trigger language plpgsql security invoker set search_path='' as $$
begin
  if current_user='authenticated' and exists(select 1 from storage.objects where bucket_id='clipbridge-files' and name like old.user_id::text||'/'||old.id::text||'/%') then raise exception 'Remove original files first'; end if;
  return old;
end; $$;
create trigger guard_clipbridge_batch_delete before delete on public.file_batches for each row execute function public.clipbridge_guard_batch_delete();
-- Unified, RLS-preserving history: searching/pagination works across text and images.
create view public.clipbridge_history with (security_invoker=true) as
 select id,user_id,content,created_at,is_favorite,'text'::text as kind,null::jsonb as files,null::timestamptz as expires_at,content as search_text from public.clipboard_history
 union all
 select id,user_id,caption,sent_at,false,'files'::text,files,expires_at,caption||' '||(select string_agg(f->>'name',' ') from jsonb_array_elements(files) f) from public.file_batches where status='ready' and expires_at>now();
revoke all on public.clipbridge_history from public, anon, authenticated;
grant select on public.clipbridge_history to authenticated;
alter publication supabase_realtime add table public.file_batches;
