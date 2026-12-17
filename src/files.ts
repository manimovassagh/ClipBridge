import type { SupabaseClient } from '@supabase/supabase-js';
import { Upload } from 'tus-js-client';
import { zipOriginals } from './zip';

export const BUCKET = 'clipbridge-files', MAX_FILE = 50_000_000, MAX_BATCH = 1_000_000_000;
const MIME: Record<string,string> = {jpg:'image/jpeg',jpeg:'image/jpeg',jfif:'image/jpeg',png:'image/png',webp:'image/webp',gif:'image/gif',tif:'image/tiff',tiff:'image/tiff',bmp:'image/bmp',heic:'image/heic',heif:'image/heif',avif:'image/avif',psd:'image/vnd.adobe.photoshop'};
export const ACCEPT = Object.keys(MIME).map(ext=>'.'+ext).join(',')+',image/*';
export type FileItem = {id:string; name:string; mime:string; size:number; sha256:string; thumbnail?:string};
export type FileBatch = {id:string; files:FileItem[]; caption:string; sent_at:string; expires_at:string};
export type TransferProgress = {label:string; done:number; total:number};
export function bytes(n:number){return n>=1e9?(n/1e9).toFixed(2)+' GB':n>=1e6?(n/1e6).toFixed(1)+' MB':n>=1e3?(n/1e3).toFixed(1)+' KB':n+' B';}
export const totalBytes = (files:readonly {size:number}[])=>files.reduce((sum,f)=>sum+f.size,0);
export const fileTitle = (files: FileItem[])=>files.length===1 ? files[0].name : files.length+' images';
export function fileMime(f:File){return MIME[f.name.split('.').pop()?.toLowerCase()??''] ?? (Object.values(MIME).includes(f.type)?f.type:'');}
export function validateFiles(files: File[]){for(const f of files){if(!fileMime(f))return 'Unsupported image format: '+f.name;if(f.size<1||f.size>MAX_FILE)return 'Each file must be between 1 byte and 50 MB: '+f.name;if(Array.from(f.name).length>255)return 'Filename too long: '+f.name;}return totalBytes(files)>MAX_BATCH?'This selection exceeds 1 GB. Send a smaller group.':'';}
export async function sha256(blob:Blob){const hash=await crypto.subtle.digest('SHA-256',await blob.arrayBuffer());return Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('');}
function path(uid:string,batch:string,file:string){return uid+'/'+batch+'/'+file;}
export async function thumbnail(file:File):Promise<string|undefined>{
  if(!['image/jpeg','image/png','image/webp','image/avif','image/gif'].includes(fileMime(file))||file.size>12_000_000)return;
  try{const img=await createImageBitmap(file,{resizeWidth:96,resizeQuality:'medium'});try{const c=document.createElement('canvas');c.width=96;c.height=96;const ctx=c.getContext('2d');if(!ctx)return;const ratio=Math.max(96/img.width,96/img.height),w=img.width*ratio,h=img.height*ratio;ctx.drawImage(img,(96-w)/2,(96-h)/2,w,h);const value=c.toDataURL('image/jpeg',0.65);return value.length<=16000?value:undefined;}finally{img.close();}}catch{return;}
}
async function upload(client:SupabaseClient,uid:string,batch:string,item:FileItem,file:File,onProgress:(done:number)=>void){
  const filename=path(uid,batch,item.id);
  if(file.size<=6*1024*1024){const result=await client.storage.from(BUCKET).upload(filename,file,{contentType:item.mime,upsert:false});if(result.error)throw result.error;onProgress(file.size);return;}
  const {data:{session}}=await client.auth.getSession();if(!session)throw new Error('Sign in again to upload.');
  const url = new URL(import.meta.env.VITE_SUPABASE_URL);
  const endpoint = url.hostname.endsWith('.supabase.co') ? 'https://'+url.hostname.replace('.supabase.co','.storage.supabase.co')+'/storage/v1/upload/resumable' : url.origin+'/storage/v1/upload/resumable';
  await new Promise<void>((resolve,reject)=>new Upload(file,{endpoint,headers:{authorization:'Bearer '+session.access_token,apikey:import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY},metadata:{bucketName:BUCKET,objectName:filename,contentType:item.mime,cacheControl:'3600'},chunkSize:6*1024*1024,uploadDataDuringCreation:true,retryDelays:[0,1000,3000,5000,10000],storeFingerprintForResuming:false,removeFingerprintOnSuccess:true,onProgress:done=>onProgress(done),onError:reject,onSuccess:()=>resolve()}).start());
}
export async function removeOriginals(client:SupabaseClient,uid:string,batch:string,files:FileItem[]){
  const paths=files.map(f=>path(uid,batch,f.id));for(let i=0;i<paths.length;i+=100){const res=await client.storage.from(BUCKET).remove(paths.slice(i,i+100));if(res.error)throw res.error;}
  const res=await client.from('file_batches').delete().eq('user_id',uid).eq('id',batch).select('id').single();if(res.error)throw res.error;
}
export async function sendBatch(client:SupabaseClient,uid:string,files:File[],caption:string,progress:(p:TransferProgress)=>void):Promise<FileBatch>{
  const invalid=validateFiles(files);if(invalid||!files.length)throw new Error(invalid||'Attach at least one image.');
  const id=crypto.randomUUID(), items:FileItem[]=[],total=totalBytes(files);
  for(let i=0;i<files.length;i++){progress({label:'Preparing '+(i+1)+' of '+files.length,done:0,total});const f=files[i];const thumb=await thumbnail(f);items.push({id:crypto.randomUUID(),name:f.name,size:f.size,mime:fileMime(f),sha256:await sha256(f),...(thumb?{thumbnail:thumb}:{})});}
  const create=await client.from('file_batches').insert({id,user_id:uid,files:items,caption});if(create.error)throw create.error;
  try{
    let done=0;
    for(let i=0;i<files.length;i++){const label='Uploading '+(i+1)+' of '+files.length;progress({label,done,total});await upload(client,uid,id,items[i],files[i],part=>progress({label,done:done+part,total}));done+=files[i].size;}
    progress({label:'Finalizing transfer',done:total,total});
    const result=await client.from('file_batches').update({status:'ready'}).eq('id',id).select('id,files,caption,sent_at,expires_at').single();
    if(result.error||!result.data)throw result.error??new Error('Transfer not saved');
    return result.data as FileBatch;
  }catch(error){try{const result=await client.from('file_batches').select('id,status,files,caption,sent_at,expires_at').eq('id',id).maybeSingle();if(result.data?.status==='ready')return result.data as FileBatch;if(result.data?.status==='pending')await removeOriginals(client,uid,id,items);}catch{/* background expiry cleanup handles abandoned uploads */}throw error;}
}
export async function getOriginal(client:SupabaseClient,uid:string,batch:string,file:FileItem){
  const {data,error}=await client.storage.from(BUCKET).download(path(uid,batch,file.id));if(error||!data)throw error??new Error('Missing original file');
  if(data.size!==file.size||await sha256(data)!==file.sha256)throw new Error('Integrity check failed: '+file.name);
  return data;
}
function save(blob:Blob,name:string){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}
export async function downloadFiles(client:SupabaseClient,uid:string,batch:string,items:FileItem[],progress:(p:TransferProgress)=>void){
  if(!items.length)return;
  const total=totalBytes(items), originals:{name:string;blob:Blob}[]=[];let done=0;
  for(let i=0;i<items.length;i++){const item=items[i],label='Downloading '+(i+1)+' of '+items.length;progress({label,done,total});const blob=await getOriginal(client,uid,batch,item);originals.push({name:item.name,blob});done+=item.size;progress({label,done,total});}
  if(originals.length===1){save(originals[0].blob,originals[0].name);return;}
  progress({label:'Preparing ZIP',done:total,total});
  // Split only at the ZIP-format record limit, not a selection-count limit.
  const groups=Math.ceil(originals.length/65535);for(let i=0;i<groups;i++){const zip=await zipOriginals(originals.slice(i*65535,(i+1)*65535));save(zip,'ClipBridge-'+batch.slice(0,8)+(groups>1?'-'+(i+1):'')+'.zip');}
}
