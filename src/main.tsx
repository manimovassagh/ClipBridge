import React, { useEffect, useRef, useState, type FormEvent, type CSSProperties } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { MAX_LENGTH, characterCount, validateText } from './text';
import { copyAll } from './copy';
import { History, useHistory, timeLabel, dayLabel, type Entry } from './history';
import { Icon } from './icon';
import { ACCEPT, bytes, totalBytes, validateFiles, sendBatch, fileTitle, downloadFiles, type FileBatch, type TransferProgress, type FileItem } from './files';
import { FileRows, FileProgress } from './file-ui';
import { initialTheme, initialHistoryWidth, readPreference, savePreference, clampWidth, MIN_HISTORY_WIDTH, MAX_HISTORY_WIDTH, type Theme } from './preferences';
import './style.css';

type Clip = { content: string; updated_at: string };
type Connection = 'connecting' | 'live' | 'polling';
const shortcut = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl';
function Brand() { return <div className="brand"><div className="mark"><Icon name="bridge"/></div><span>ClipBridge</span></div>; }
function ThemeButton({ theme, onTheme }: { theme: Theme; onTheme: () => void }) {
  const label = theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme';
  return <button className="icon-btn theme-btn" type="button" title={label} aria-label={label} onClick={onTheme}><Icon name={theme === 'dark' ? 'sun' : 'moon'}/></button>;
}
function Login({ client }: { client: SupabaseClient }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function login(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError('');
    try { const { error } = await client.auth.signInWithPassword({ email, password }); if (error) setError(error.message); }
    catch { setError('Unable to connect. Please try again.'); }
    finally { setBusy(false); }
  }
  return <section className="auth-card">
    <div className="auth-icon"><Icon name="bridge"/></div><h1>Sign in</h1><p className="muted">Use the same account on your phone and computer.</p>
    <form className="auth-form" onSubmit={login}>
      <label>Email<input type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} required /></label>
      <label>Password<input type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} required /></label>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="primary" disabled={busy} type="submit">{busy ? 'Signing in…' : 'Sign in'}<Icon name="send"/></button>
    </form>
  </section>;
}
function Clipboard({ client, session, theme, onTheme }: { client: SupabaseClient; session: Session; theme: Theme; onTheme: () => void }) {
  const uid = session.user.id;
  const [draft, setDraft] = useState('');
  const [attachments,setAttachments]=useState<File[]>([]);
  const [latestFile,setLatestFile]=useState<Entry|null>(null);
  const [uploadProgress,setUploadProgress]=useState<TransferProgress|null>(null);
  const [downloadProgress,setDownloadProgress]=useState<TransferProgress|null>(null);
  const [isDropping,setIsDropping]=useState(false);
  const inputRef=useRef<HTMLInputElement>(null);
  const receivePanel=useRef<HTMLElement>(null);
  const downloadLock=useRef(false);
  const [clip, setClip] = useState<Clip | null>(null);
  const [preview, setPreview] = useState<Entry | null>(null);
  const [previewRevision, setPreviewRevision] = useState<string>();
  const [connection, setConnection] = useState<Connection>('connecting');
  const [lastSync, setLastSync] = useState<Date | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [readError, setReadError] = useState('');
  const [collapsed, setCollapsed] = useState(() => readPreference('historyCollapsed') === 'true');
  const [width, setWidth] = useState(initialHistoryWidth);
  const received = useRef<HTMLTextAreaElement>(null);
  const draftField = useRef<HTMLTextAreaElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const reload = useRef<() => Promise<void>>(async () => {});
  const drag = useRef<{ start: number; width: number } | null>(null);
  const revision=(clip?.updated_at??'')+'|'+(latestFile?.id??'');
  const history = useHistory(client, uid, revision);
  const activePreview = preview && (!preview.expires_at || new Date(preview.expires_at).getTime()>Date.now()) ? history.rows.find(item => item.id === preview.id) ?? preview : null;
  const latestIsFile=!!latestFile && (!clip || new Date(latestFile.created_at)>new Date(clip.updated_at));
  const latestEntry=latestIsFile?latestFile:clip?.content?history.rows.find(item=>item.kind!=='files'&&item.content===clip.content):undefined;
  const selectedEntry = activePreview ?? latestEntry;
  const displayedContent = activePreview?.content ?? (latestIsFile?latestFile?.content:clip?.content) ?? '';
  const shownFiles=selectedEntry?.kind==='files' ? selectedEntry.files??[] : [];
  const draftCount = characterCount(draft);
  const receivedCount = characterCount(displayedContent);
  const canSend = !busy && (!!draft.trim() || attachments.length>0) && draftCount <= MAX_LENGTH;
  const isMobile = () => window.matchMedia('(max-width: 820px)').matches;
  const statusText = readError ? 'Connection interrupted' : loading ? 'Syncing…' : connection === 'live' ? 'Live sync' : 'Auto sync';

  useEffect(() => { savePreference('historyCollapsed', String(collapsed)); }, [collapsed]);
  useEffect(() => { savePreference('historyWidth', String(width)); }, [width]);
  useEffect(() => {
    let active = true;
    let request = 0;
    async function refresh() {
      const id = ++request;
      try {
        const [{data,error},batch]=await Promise.all([
          client.from('clipboards').select('content,updated_at').eq('user_id',uid).maybeSingle(),
          client.from('file_batches').select('id,files,caption,sent_at,expires_at').eq('user_id',uid).eq('status','ready').gt('expires_at',new Date().toISOString()).order('sent_at',{ascending:false}).limit(1).maybeSingle()
        ]);
        if (!active || id !== request) return;
        if (error) setReadError('Could not fetch the clipboard. Retrying…');
        else { setClip(data); setReadError(batch.error?'Image sync interrupted. Retrying…':''); setLastSync(new Date()); }
        if(!batch.error)setLatestFile(batch.data?toEntry(batch.data as FileBatch):null);
      } catch { if (active && id === request) setReadError('Could not fetch the clipboard. Retrying…'); }
      finally { if (active && id === request) setLoading(false); }
    }
    reload.current = refresh;
    const channel = client.channel('clipboard:' + uid)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'clipboards', filter: 'user_id=eq.' + uid }, refresh)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'clipboards', filter: 'user_id=eq.' + uid }, refresh)
      .on('postgres_changes',{event:'*',schema:'public',table:'file_batches',filter:'user_id=eq.'+uid},refresh)
      .subscribe(status => {
        if (!active) return;
        if (status === 'SUBSCRIBED') { setConnection('live'); void refresh(); }
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') setConnection('polling');
      });
    void refresh();
    const interval = window.setInterval(() => { if (!document.hidden) void refresh(); }, 5000);
    const focus = () => { if (!document.hidden) void refresh(); };
    window.addEventListener('focus', focus); document.addEventListener('visibilitychange', focus);
    return () => { active = false; window.clearInterval(interval); window.removeEventListener('focus', focus); document.removeEventListener('visibilitychange', focus); void client.removeChannel(channel); };
  }, [client, uid]);

  async function publish(content: string) {
    if (busy) return false;
    setBusy(true); setError(''); setNotice('');
    try {
      const { data, error } = await client.from('clipboards').upsert({ user_id: uid, content }, { onConflict: 'user_id' }).select('content,updated_at').single();
      if (error) throw error;
      if (data?.content !== content) { setError('The stored text does not match your original. Your draft has been kept.'); return false; }
      setClip(data); setPreview(null); setLastSync(new Date());
      await reload.current();
      setNotice(content ? 'Sent all ' + characterCount(content).toLocaleString() + ' characters.' : 'Clipboard cleared.');
      return true;
    } catch { setError('Could not save your clipboard. Please try again.'); return false; }
    finally { setBusy(false); }
  }
  function toEntry(batch:FileBatch):Entry{return {id:batch.id,content:batch.caption,created_at:batch.sent_at,is_favorite:false,kind:'files',files:batch.files,expires_at:batch.expires_at};}
  function attach(files:File[]){
    if(busy||!files.length)return;
    const combined=[...attachments,...files],problem=validateFiles(combined);
    if(problem){setError(problem);return;}setAttachments(combined);setError('');setNotice('');
  }
  async function download(entry:Entry,only?:FileItem){
    if(downloadLock.current||!entry.files?.length)return;
    downloadLock.current=true;setNotice('');setError('');
    try{await downloadFiles(client,uid,entry.id,only?[only]:entry.files,setDownloadProgress);setNotice('Original files verified. Download started.');}
    catch(e){setError(e instanceof Error&&e.message.startsWith('Integrity check')?e.message:'Could not download originals. They may have expired. Please try again.');}
    finally{downloadLock.current=false;setDownloadProgress(null);}
  }
  async function send(e?: FormEvent) {
    e?.preventDefault(); if (busy) return;
    if(attachments.length){
      if(draftCount>MAX_LENGTH){setError('Caption exceeds 100,000 characters.');return;}
      setBusy(true);setError('');setNotice('');
      try{const batch=await sendBatch(client,uid,attachments,draft,setUploadProgress);setLatestFile(toEntry(batch));setPreview(null);setDraft('');setAttachments([]);setNotice(batch.files.length+' original image'+(batch.files.length===1?'':'s')+' sent.');await reload.current();history.retry();}
      catch{setError('Image transfer could not finish. Your selection is kept. Check your connection or storage space and retry.');}
      finally{setBusy(false);setUploadProgress(null);}return;
    }
    const message = validateText(draft); if (message) { setError(message); return; }
    const original = draft;
    if (await publish(original)) setDraft(current => current === original ? '' : current);
  }
  async function paste() {
    setError(''); setNotice('');
    if(navigator.clipboard.read){
      try{const items=await navigator.clipboard.read();const images:File[]=[];for(const item of items){const type=item.types.find(t=>t.startsWith('image/'));if(type){const blob=await item.getType(type);images.push(new File([blob],'Clipboard-'+Date.now()+'.'+type.split('/')[1],{type}));}}if(images.length){attach(images);setNotice('Clipboard image added. For exact original file bytes, attach the original file.');return;}}catch{/* text clipboard fallback */}
    }
    const original = draft, start = draftField.current?.selectionStart ?? draft.length, end = draftField.current?.selectionEnd ?? start;
    try {
      const text = await navigator.clipboard.readText();
      if (!text) { setNotice('Your device clipboard is empty.'); return; }
      setDraft(current => current === original ? current.slice(0, start) + text + current.slice(end) : current + text);
      draftField.current?.focus();
    } catch { draftField.current?.focus(); setNotice('Use your device’s Paste command to insert text.'); }
  }
  function selectEntry(entry: Entry, scroll = true) {
    setPreview(entry); setPreviewRevision(revision);
    if (scroll && isMobile()) requestAnimationFrame(() => receivePanel.current?.scrollIntoView({ block: 'start', behavior: 'instant' }));
  }
  async function copy(content = displayedContent, entry?: Entry) {
    if (!content) return;
    setError(''); setNotice('');
    try {
      setNotice(await copyAll(content, () => {
        // If a browser denies clipboard access, display the exact saved value and
        // expose a visible readonly field selected in its entirety for manual copy.
        if (entry && received.current?.value !== content) flushSync(() => selectEntry(entry, false));
        if (isMobile()) receivePanel.current?.scrollIntoView({ block: 'start', behavior: 'instant' });
        return received.current;
      }));
    } catch { setError('Could not copy. Please try again.'); }
  }
  async function toggleFavorite(entry: Entry) {
    const result = await history.favorite(entry);
    if (result) setPreview(current => current?.id === result.id ? result : current);
  }
  async function removePreview() {
    if (selectedEntry && await history.remove(selectedEntry)) { setPreview(null); if(selectedEntry.kind==='files'){setLatestFile(null);await reload.current();setNotice('Images deleted.');}else setNotice('Saved text deleted.'); }
  }
  function reuse() {
    if (!displayedContent || (draft && draft !== displayedContent && !window.confirm('Replace your unsent draft with this saved text?'))) return;
    setDraft(displayedContent); setNotice('Text loaded into your draft.'); setError('');
    draftField.current?.focus();
    if (isMobile()) draftField.current?.closest('.editor')?.scrollIntoView({ block: 'start', behavior: 'instant' });
  }
  async function signOut() {
    setError('');
    try { const { error } = await client.auth.signOut({ scope: 'local' }); if (error) throw error; }
    catch { setError('Unable to sign out. Please try again.'); }
  }
  // User-triggered keyboard shortcuts only; never read the clipboard automatically.
  useEffect(() => {
    function keydown(event: KeyboardEvent) {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.repeat) return;
      const key = event.key.toLowerCase();
      if (key === 'k') { event.preventDefault(); setCollapsed(false); requestAnimationFrame(() => searchRef.current?.focus()); }
      else if (key === 'enter' && event.shiftKey && displayedContent) { event.preventDefault(); void copy(); }
      else if (key === 'enter' && !event.shiftKey && canSend) { event.preventDefault(); void send(); }
    }
    window.addEventListener('keydown', keydown); return () => window.removeEventListener('keydown', keydown);
  });
  return <div className="app-shell">
    <header className="topbar"><div className="brand-group">{collapsed && <button className="icon-btn desktop-only" type="button" aria-label="Expand history" title="Expand history" onClick={() => setCollapsed(false)}><Icon name="sidebar"/></button>}<Brand/></div>
      <div className="top-right"><span className={'connection '+(readError?'offline':loading?'connecting':'synced')} role="status" title={lastSync ? 'Last synced ' + lastSync.toLocaleTimeString() : undefined}><span className="dot"/>{statusText}</span><div className="bar-divider"/><ThemeButton theme={theme} onTheme={onTheme}/><span className="account" title={session.user.email}><span className="avatar">{(session.user.email?.[0] ?? 'U').toUpperCase()}</span><span className="account-name">{session.user.email}</span></span><button className="icon-btn signout" type="button" aria-label="Sign out" title="Sign out" onClick={signOut}><Icon name="logout"/></button></div>
    </header>
    <div className={'layout'+(collapsed?' collapsed':'')} style={{ '--history-width': width + 'px' } as CSSProperties}>
      <History history={history} activeId={selectedEntry?.id} onSelect={entry => selectEntry(entry)} onCopy={entry => void copy(entry.content, entry)} onFavorite={entry => void toggleFavorite(entry)} onDownload={entry=>void download(entry)} onCollapse={() => setCollapsed(true)} searchRef={searchRef} shortcut={shortcut}/>
      {!collapsed && <div className="resize-handle desktop-only" tabIndex={0} role="separator" aria-label="Resize history sidebar" aria-orientation="vertical" aria-valuemin={MIN_HISTORY_WIDTH} aria-valuemax={MAX_HISTORY_WIDTH} aria-valuenow={width} onPointerDown={e => { drag.current = { start:e.clientX, width }; e.currentTarget.setPointerCapture(e.pointerId); }} onPointerMove={e => { if (drag.current) setWidth(clampWidth(drag.current.width + e.clientX - drag.current.start)); }} onPointerUp={() => { drag.current = null; }} onLostPointerCapture={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }} onKeyDown={e => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); setWidth(w => clampWidth(w + (e.key === 'ArrowRight' ? 16 : -16))); } else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); setWidth(e.key === 'Home' ? MIN_HISTORY_WIDTH : MAX_HISTORY_WIDTH); } }}/>} 
      <main className="main-workspace">
        <div className="transfer-stage">
          <form onSubmit={send} className={'editor send-editor'+(isDropping?' dropping':'')} onDragOver={e=>{if(Array.from(e.dataTransfer.types).includes('Files')){e.preventDefault();if(!busy)setIsDropping(true);}}} onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node))setIsDropping(false);}} onDrop={e=>{if(e.dataTransfer.files.length){e.preventDefault();setIsDropping(false);attach(Array.from(e.dataTransfer.files));}}}>
            <input ref={inputRef} className="sr-only" type="file" multiple accept={ACCEPT} aria-label="Choose images" onChange={e=>{attach(Array.from(e.target.files??[]));e.target.value='';}} disabled={busy}/>
            <div className="editor-head"><h2 className="panel-label"><span className="panel-label-icon"><Icon name="send"/></span>{attachments.length?'Send images':'Send text'}</h2><div className="head-actions"><button className="secondary paste-btn" type="button" onClick={paste} disabled={busy}><Icon name="clipboard"/>Paste</button><button className="icon-btn" type="button" aria-label="Reset" title="Clear draft" disabled={busy||(!draft&&!attachments.length)} onClick={() => {setDraft('');setAttachments([]);setError('');}}><Icon name="x"/></button></div></div>
            <div className={"editor-body"+(attachments.length?" has-files":"")}><label htmlFor="draft" className="sr-only">Text to send</label><textarea id="draft" ref={draftField} value={draft} dir="auto" placeholder={attachments.length?'Add an optional caption…':'Paste your text here…'} disabled={busy&&attachments.length>0} onPaste={e=>{const images=Array.from(e.clipboardData.files);if(images.length){e.preventDefault();attach(images);}}} onChange={e => {setDraft(e.target.value);setError('');setNotice('');}} spellCheck={false}/>
              {attachments.length>0&&<><div className="file-section-heading"><span><Icon name="image"/>{attachments.length} {attachments.length===1?'image':'images'} · {bytes(totalBytes(attachments))}</span><button type="button" className="secondary" disabled={busy} onClick={()=>inputRef.current?.click()}><Icon name="attach"/>Add more</button></div><FileRows files={attachments} busy={busy} action={i=>setAttachments(a=>a.filter((_,index)=>index!==i))}/></>}
              {!attachments.length&&<button type="button" className="attach-zone" onClick={()=>inputRef.current?.click()} disabled={busy}><span className="attach-icon"><Icon name="image"/></span><span><strong>Attach images</strong><small>Choose files or drop here · Original quality</small></span><Icon name="attach"/></button>}
              {uploadProgress&&<FileProgress progress={uploadProgress}/>}
            </div>
            <div className="editor-foot"><div className="field-meta"><span className={draftCount>MAX_LENGTH?'error':undefined}><strong>{draftCount.toLocaleString()}</strong> characters{draftCount>MAX_LENGTH?' · over 100,000 limit':''}</span><span>{attachments.length?'Max 50 MB per file':'Up to 100,000'}</span></div><button className="primary" type="submit" disabled={!canSend}><span><Icon name="send"/>{busy?(attachments.length?'Sending…':'Saving…'):attachments.length?'Send '+attachments.length+(attachments.length===1?' image':' images'):'Send text'}</span><kbd>{shortcut} ↵</kbd></button></div>
          </form>
          <section ref={receivePanel} className="editor received-editor" aria-label="Received clipboard">
            <div className="editor-head"><h2 className="panel-label"><span className="panel-label-icon"><Icon name={shownFiles.length?'image':'copy'}/></span>{activePreview?'History preview':shownFiles.length?'Received images':'Received text'}</h2><div className="head-actions">{activePreview ? <button className="secondary latest-btn" type="button" onClick={() => setPreview(null)} aria-label="Back to latest"><Icon name="arrow-left"/>Latest{revision !== previewRevision && <span className="new-dot" title="New text received"/>}</button> : <button className="icon-btn" type="button" aria-label="Clear" title="Clear current clipboard only" disabled={busy||(!clip?.content&&!shownFiles.length)} onClick={() => shownFiles.length?void removePreview():void publish('')}><Icon name="trash"/></button>}</div></div>
            <div className="editor-body"><div className="editor-context"><span><Icon name="clock"/>{activePreview ? dayLabel(activePreview.created_at)+' · '+timeLabel(activePreview.created_at) : latestIsFile&&latestFile?'Latest transfer · '+timeLabel(latestFile.created_at):clip?.content ? 'Latest transfer · '+timeLabel(clip.updated_at) : 'Latest transfer'}</span><div className="head-actions">{selectedEntry&&selectedEntry.kind!=='files'&&<button className={'icon-btn favorite-btn'+(selectedEntry.is_favorite?' favorited':'')} type="button" aria-label={selectedEntry.is_favorite?'Unstar displayed text':'Star displayed text'} title={selectedEntry.is_favorite?'Remove from favorites':'Add to favorites'} disabled={history.busy} onClick={() => void toggleFavorite(selectedEntry)}><Icon name="star"/></button>}{activePreview&&<>{!shownFiles.length&&<button className="icon-btn" type="button" aria-label="Use as draft" title="Use as draft" onClick={reuse}><Icon name="draft"/></button>}<button className="icon-btn" type="button" aria-label="Delete history item" title="Delete saved transfer" disabled={history.busy} onClick={() => void removePreview()}><Icon name="trash"/></button></>}</div></div>{shownFiles.length&&selectedEntry?<><div className="received-file-summary"><span className="attach-icon"><Icon name="image"/></span><div><strong>{fileTitle(shownFiles)}</strong><small>{bytes(totalBytes(shownFiles))} · Original files</small></div></div>{displayedContent&&<textarea id="received" aria-label="Received caption" className="file-caption" ref={received} value={displayedContent} readOnly dir="auto"/>}<FileRows files={shownFiles} busy={!!downloadProgress} action={i=>void download(selectedEntry,shownFiles[i])}/>{downloadProgress&&<FileProgress progress={downloadProgress}/>}</>:<><label htmlFor="received" className="sr-only">Received text</label><textarea id="received" ref={received} value={displayedContent} readOnly dir="auto" placeholder={loading?'Loading…':'Nothing received yet.'} spellCheck={false}/></>}</div>
            <div className="editor-foot">{shownFiles.length&&selectedEntry?<><div className="field-meta"><span><Icon name="lock"/> Private · Original quality</span><span title={selectedEntry.expires_at??''}>Expires after 48h</span></div><button className="primary copy-button download-button" type="button" disabled={!!downloadProgress} onClick={()=>void download(selectedEntry)}><Icon name="download"/>{downloadProgress?'Downloading…':shownFiles.length===1?'Download original':'Download all (ZIP)'}</button>{displayedContent&&<button type="button" className="secondary" onClick={()=>void copy()}>Copy caption</button>}</>:<><div className="field-meta"><span><strong>{receivedCount.toLocaleString()}</strong> characters</span><span>{displayedContent?'Ready to copy':'Empty clipboard'}</span></div><button className="primary copy-button" type="button" disabled={!displayedContent} onClick={() => void copy()}><span><Icon name="copy"/>Copy all text</span><kbd>{shortcut} ⇧ ↵</kbd></button></>}</div>
          </section>
        </div>
        <div className="statusline" aria-live="polite">{error || readError ? <p className="error" role="alert">{error||readError}</p> : notice ? <p className="notice"><Icon name="check"/>{notice}</p> : <span><Icon name="check"/>Texts and images appear in History. Images expire after 48 hours.</span>}</div>
      </main>
    </div>
  </div>;
}
function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [theme, setTheme] = useState<Theme>(initialTheme);
  useEffect(() => { document.documentElement.dataset.theme = theme; savePreference('theme', theme); document.querySelector('meta[name=theme-color]')?.setAttribute('content',theme==='dark'?'#111316':'#f4f6f7'); }, [theme]);
  useEffect(() => {
    if (!supabase) { setLoading(false); return; }
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, current) => { setSession(current);setLoading(false); });
    return () => subscription.unsubscribe();
  }, []);
  const toggleTheme = () => setTheme(t => t==='dark'?'light':'dark');
  if (supabase && session) return <Clipboard key={session.user.id} client={supabase} session={session} theme={theme} onTheme={toggleTheme}/>;
  return <div className="app-shell"><header className="topbar"><Brand/><ThemeButton theme={theme} onTheme={toggleTheme}/></header><main className="auth-page">{!supabase ? <section className="auth-card"><h1>Setup required</h1><p className="muted">Connect a Supabase project using the environment variables in the README, then redeploy.</p></section> : loading ? <p className="muted" role="status">Loading…</p> : <Login client={supabase}/>}</main></div>;
}
createRoot(document.getElementById('root')!).render(<React.StrictMode><App/></React.StrictMode>);
