import React, { useEffect, useRef, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { MAX_LENGTH, characterCount, validateText } from './text';
import './style.css';

type Clip = { content: string; updated_at: string };
type Connection = 'connecting' | 'live' | 'polling';

function Icon({ name }: { name: 'copy' | 'send' | 'trash' | 'clipboard' | 'logout' | 'check' }) {
  const paths = {
    copy: <><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></>,
    send: <><path d="m22 2-7 20-4-9-9-4 20-7ZM22 2 11 13"/></>,
    trash: <><path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5"/></>,
    clipboard: <><rect x="8" y="2" width="8" height="5" rx="1"/><path d="M8 5H6a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2M8 12h8m-8 4h6"/></>,
    logout: <><path d="M10 17l5-5-5-5m5 5H3m11-8h5a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-5"/></>,
    check: <path d="m5 12 4 4L19 6"/>,
  };
  return <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}

function Brand() {
  return <div className="brand"><div className="mark"><Icon name="clipboard"/></div><span>ClipBridge</span></div>;
}

function Login({ client }: { client: SupabaseClient }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function login(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      const { error } = await client.auth.signInWithPassword({ email, password });
      if (error) setError(error.message);
    } catch { setError('Unable to connect. Please try again.'); }
    finally { setBusy(false); }
  }
  return <section className="auth-card">
    <div className="auth-icon"><Icon name="clipboard"/></div>
    <h1>Sign in</h1>
    <p className="muted">Use the same account on your phone and computer.</p>
    <form className="auth-form" onSubmit={login}>
      <label>Email<input type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} required /></label>
      <label>Password<input type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} required /></label>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="primary" disabled={busy} type="submit">{busy ? 'Signing in…' : 'Sign in'}</button>
    </form>
  </section>;
}

function Clipboard({ client, session }: { client: SupabaseClient; session: Session }) {
  const uid = session.user.id;
  const [draft, setDraft] = useState('');
  const [clip, setClip] = useState<Clip | null>(null);
  const [connection, setConnection] = useState<Connection>('connecting');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [readError, setReadError] = useState('');
  const received = useRef<HTMLTextAreaElement>(null);
  const draftCount = characterCount(draft);
  const receivedCount = characterCount(clip?.content ?? '');
  const reload = useRef<() => Promise<void>>(async () => {});

  useEffect(() => {
    let active = true;
    let request = 0;
    async function refresh() {
      const id = ++request;
      try {
        const { data, error } = await client.from('clipboards').select('content,updated_at').eq('user_id', uid).maybeSingle();
        if (!active || id !== request) return;
        if (error) setReadError('Could not fetch the clipboard. Retrying…');
        else { setClip(data); setReadError(''); }
      } catch {
        if (active && id === request) setReadError('Could not fetch the clipboard. Retrying…');
      } finally {
        if (active && id === request) setLoading(false);
      }
    }
    reload.current = refresh;
    const channel = client.channel('clipboard:' + uid)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'clipboards', filter: 'user_id=eq.' + uid }, refresh)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'clipboards', filter: 'user_id=eq.' + uid }, refresh)
      .subscribe(status => {
        if (!active) return;
        if (status === 'SUBSCRIBED') { setConnection('live'); void refresh(); }
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') setConnection('polling');
      });
    void refresh();
    // Keeps working if a corporate firewall blocks WebSockets, and reconciles missed changes.
    const interval = window.setInterval(() => { if (!document.hidden) void refresh(); }, 5000);
    const focus = () => { void refresh(); };
    window.addEventListener('focus', focus);
    document.addEventListener('visibilitychange', focus);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener('focus', focus);
      document.removeEventListener('visibilitychange', focus);
      void client.removeChannel(channel);
    };
  }, [client, uid]);

  async function publish(content: string) {
    setBusy(true); setError(''); setNotice('');
    try {
      const { data, error } = await client.from('clipboards').upsert({ user_id: uid, content }, { onConflict: 'user_id' }).select('content,updated_at').single();
      if (error) throw error;
      if (data?.content !== content) {
        setError('The stored text does not match your original. Your draft has been kept.');
        return false;
      }
      setClip(data);
      await reload.current();
      setNotice(content ? 'Sent all ' + characterCount(content).toLocaleString() + ' characters.' : 'Clipboard cleared.');
      return true;
    } catch { setError('Could not save your clipboard. Please try again.'); return false; }
    finally { setBusy(false); }
  }
  async function send(e: FormEvent) {
    e.preventDefault();
    const message = validateText(draft);
    if (message) { setError(message); return; }
    const original = draft;
    if (await publish(original)) setDraft(current => current === original ? '' : current);
  }
  async function copy() {
    const content = clip?.content;
    if (!content) return;
    setError(''); setNotice('');
    const count = characterCount(content).toLocaleString();
    const copied = () => setNotice('Copied all ' + count + ' characters.');
    // Use the entire stored value, never the currently visible or selected portion.
    try {
      await navigator.clipboard.writeText(content);
      copied();
      return;
    } catch {
      // Older browsers and managed devices can deny Clipboard API access.
      // Select the full readonly field explicitly and try the legacy copy action.
      const field = received.current;
      if (field && field.value === content) {
        field.focus({ preventScroll: true });
        field.select();
        field.setSelectionRange(0, field.value.length);
        try {
          if (document.execCommand('copy')) {
            copied();
            return;
          }
        } catch { /* Leave the whole text selected for the user's Copy command. */ }
        setNotice('All ' + count + ' characters selected. Use your device’s Copy command.');
      } else {
        setError('Could not copy. Please try again.');
      }
    }
  }
  async function signOut() {
    setError('');
    const { error } = await client.auth.signOut({ scope: 'local' });
    if (error) setError('Unable to sign out. Please try again.');
  }

  return <>
    <div className="topline">
      <div className="connection" role="status"><span className={'dot ' + (readError ? 'offline' : connection === 'live' ? 'live' : 'polling')}/>{readError ? 'Connection interrupted' : connection === 'live' ? 'Live sync' : 'Auto sync'}</div>
      <div className="account"><span title={session.user.email}>{session.user.email}</span><button className="icon-btn" type="button" onClick={signOut} title="Sign out" aria-label="Sign out"><Icon name="logout"/></button></div>
    </div>
    <div className="intro"><h1>Your shared clipboard.</h1><p>Paste on one device. Copy on the other.</p></div>
    <div className="workspace">
      <section className="panel">
        <form onSubmit={send} className="panel-form">
          <div className="panel-header"><div><h2>Send text</h2><p>Share with your other devices.</p></div><div className="panel-icon"><Icon name="send"/></div></div>
          <label htmlFor="draft" className="sr-only">Text to send</label>
          <textarea id="draft" value={draft} dir="auto" placeholder="Paste your text here…" onChange={e => { setDraft(e.target.value); setError(''); }} spellCheck={false} />
          <div className="field-footer"><span className={draftCount > MAX_LENGTH ? 'error' : undefined}>{draftCount.toLocaleString()} characters{draftCount > MAX_LENGTH ? ' · over 100,000 limit' : ''}</span><button className="text-button" type="button" onClick={() => setDraft('')} disabled={!draft}>Reset</button></div>
          <button type="submit" className="primary" disabled={busy || !draft.trim() || draftCount > MAX_LENGTH}><Icon name="send"/>{busy ? 'Saving…' : 'Send text'}</button>
        </form>
      </section>
      <section className="panel">
        <div className="panel-header"><div><h2>Received text</h2><p>{clip?.content ? 'Ready to copy.' : 'Your latest text appears here.'}</p></div><div className="panel-icon"><Icon name="copy"/></div></div>
        <label htmlFor="received" className="sr-only">Received text</label>
        <textarea id="received" ref={received} value={clip?.content ?? ''} readOnly dir="auto" placeholder={loading ? 'Loading…' : 'Nothing received yet.'} className="received" spellCheck={false} />
        <div className="field-footer"><span>{clip?.content ? receivedCount.toLocaleString() + ' characters · ' + new Date(clip.updated_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Empty clipboard'}</span><button className="text-button" type="button" disabled={busy || !clip?.content} onClick={() => void publish('')}><Icon name="trash"/> Clear</button></div>
        <button type="button" className="primary" disabled={!clip?.content} onClick={copy}><Icon name="copy"/>Copy all text</button>
      </section>
    </div>
    <div className="feedback" aria-live="polite">
      {error || readError ? <p className="error" role="alert">{error || readError}</p> : notice ? <p className="notice"><Icon name="check"/>{notice}</p> : null}
    </div>
    <p className="privacy-note">Only the latest text is stored in your account. Clear it when you’re done.</p>
  </>;
}

function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    if (!supabase) { setLoading(false); return; }
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, current) => {
      setSession(current); setLoading(false);
    });
    return () => subscription.unsubscribe();
  }, []);
  return <div className="app"><header><Brand/></header><main>
    {!supabase ? <section className="auth-card"><h1>Setup required</h1><p className="muted">Connect a Supabase project using the environment variables in the README, then redeploy.</p></section>
      : loading ? <p className="muted" role="status">Loading…</p>
      : session ? <Clipboard key={session.user.id} client={supabase} session={session}/>
      : <Login client={supabase}/>}
  </main><footer>ClipBridge</footer></div>;
}

createRoot(document.getElementById('root')!).render(<React.StrictMode><App/></React.StrictMode>);
