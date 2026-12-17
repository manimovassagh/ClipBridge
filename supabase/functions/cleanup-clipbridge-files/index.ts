// The scheduled caller is authenticated by a private, random token in Vault.
// This function never accepts a path or a user ID from a request.
import { createClient } from 'npm:@supabase/supabase-js@2.120.1';
Deno.serve(async (req: Request) => {
  const token = req.headers.get('x-clipbridge-cleanup');
  if (req.method !== 'POST' || !token || !/^[0-9a-f-]{72}$/.test(token)) return new Response('Unauthorized', {status:401});
  const client = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {auth:{persistSession:false,autoRefreshToken:false}});
  const auth = await client.rpc('clipbridge_check_cleanup_token',{candidate:token});
  if (auth.error || auth.data!==true) return new Response('Unauthorized',{status:401});
  const now=new Date().toISOString(), stale=new Date(Date.now()-4*60*60*1000).toISOString();
  const {data,error}=await client.from('file_batches').select('id,user_id,files').or(`expires_at.lt.${now},and(status.eq.pending,created_at.lt.${stale})`).limit(30);
  if (error) return new Response('Cleanup lookup failed',{status:500});
  let removed=0, failures=0;
  for(const batch of data ?? []){
    const paths=(batch.files as {id:string}[]).map(f=>`${batch.user_id}/${batch.id}/${f.id}`);
    let success=true;
    for(let i=0;i<paths.length;i+=100){
      const result=await client.storage.from('clipbridge-files').remove(paths.slice(i,i+100));
      if(result.error){success=false;break;}
    }
    if(success){const result=await client.from('file_batches').delete().eq('id',batch.id); if(!result.error)removed++;else failures++;}
    else failures++;
  }
  return Response.json({removed,failures},{status:failures?500:200});
});
