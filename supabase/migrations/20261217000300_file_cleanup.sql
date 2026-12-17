-- Private scheduler token; never expose or commit its generated value.
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;
select vault.create_secret(gen_random_uuid()::text||gen_random_uuid()::text,'clipbridge_cleanup_token');
create function public.clipbridge_check_cleanup_token(candidate text) returns boolean language sql security definer set search_path='' stable as $$
 select exists(select 1 from vault.decrypted_secrets where name='clipbridge_cleanup_token' and decrypted_secret=candidate);
$$;
revoke all on function public.clipbridge_check_cleanup_token(text) from public, anon, authenticated;
grant execute on function public.clipbridge_check_cleanup_token(text) to service_role;
-- The service-role-only RPC checks the secret without ever revealing it.
select cron.schedule('clipbridge-file-expiration','*/15 * * * *',$job$
 select net.http_post(url:='https://wicfrhsotbsiclcntybm.supabase.co/functions/v1/cleanup-clipbridge-files',headers:=jsonb_build_object('Content-Type','application/json','x-clipbridge-cleanup',(select decrypted_secret from vault.decrypted_secrets where name='clipbridge_cleanup_token')),body:='{}'::jsonb,timeout_milliseconds:=100000);
$job$);
