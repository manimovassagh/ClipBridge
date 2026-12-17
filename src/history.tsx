import React, { useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Icon } from './icon';
import { copyAll } from './copy';
import { characterCount } from './text';

type Entry = { id: string; content: string; created_at: string; is_favorite: boolean };
const PAGE_SIZE = 10;

function HistoryItem({ entry, busy, onFavorite, onDelete, onReuse }: {
  entry: Entry; busy: boolean; onFavorite: () => void; onDelete: () => void; onReuse: () => void;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [notice, setNotice] = useState('');
  const [copyError, setCopyError] = useState(false);
  const date = new Date(entry.created_at);
  async function copy() {
    setCopyError(false);
    try { setNotice(await copyAll(entry.content, field.current)); }
    catch { setCopyError(true); setNotice('Could not copy. Please try again.'); }
  }
  return <article className="history-item">
    <div className="history-item-top">
      <div className="entry-meta"><time dateTime={entry.created_at}>{date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })} · {date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time><span>{characterCount(entry.content).toLocaleString()} characters</span></div>
      <div className="entry-tools">
        <button type="button" className={'icon-btn favorite-btn ' + (entry.is_favorite ? 'favorited' : '')} disabled={busy} aria-label={entry.is_favorite ? 'Remove from favorites' : 'Add to favorites'} aria-pressed={entry.is_favorite} title={entry.is_favorite ? 'Remove from favorites' : 'Add to favorites'} onClick={onFavorite}><Icon name="star"/></button>
        <button type="button" className="icon-btn delete-btn" disabled={busy} aria-label="Delete history item" title="Delete history item" onClick={onDelete}><Icon name="trash"/></button>
      </div>
    </div>
    <textarea ref={field} aria-label="History text" readOnly value={entry.content} dir="auto" spellCheck={false} className={'history-text ' + (expanded ? 'expanded' : '')}/>
    <div className="history-actions">
      <button className="primary compact" type="button" onClick={copy}><Icon name="copy"/>Copy text</button>
      <button className="secondary" type="button" onClick={onReuse}>Use as draft</button>
      <button className="text-button expand-btn" type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? 'Collapse' : 'Expand'} <Icon name="expand"/></button>
    </div>
    {notice && <p className={copyError ? 'error history-feedback' : 'notice history-feedback'} role="status">{notice}</p>}
  </article>;
}

export function History({ client, uid, onReuse }: { client: SupabaseClient; uid: string; onReuse: (content: string) => void }) {
  const [filter, setFilter] = useState<'all' | 'favorites'>('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [rows, setRows] = useState<Entry[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  useEffect(() => {
    let alive = true;
    let request = 0;
    async function load() {
      const current = ++request;
      try {
        let query = client.from('clipboard_history').select('id,content,created_at,is_favorite').eq('user_id', uid);
        if (filter === 'favorites') query = query.eq('is_favorite', true);
        if (search.trim()) query = query.ilike('content', '%' + search.trim().replace(/[\\%_]/g, '\\$&') + '%');
        const { data, error } = await query.order('created_at', { ascending: false }).order('id', { ascending: false }).range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE);
        if (!alive || request !== current) return;
        if (error) throw error;
        const entries = (data ?? []) as Entry[];
        if (entries.length === 0 && page > 0) { setPage(p => p - 1); return; }
        setRows(entries.slice(0, PAGE_SIZE));
        setHasMore(entries.length > PAGE_SIZE);
        setError('');
      } catch {
        if (alive && request === current) setError('Could not load history. Please retry.');
      } finally { if (alive && request === current) setLoading(false); }
    }
    setLoading(true);
    const timer = window.setTimeout(load, search.trim() ? 250 : 0);
    const interval = window.setInterval(() => { if (!document.hidden) void load(); }, 15000);
    const focus = () => { if (!document.hidden) void load(); };
    window.addEventListener('focus', focus);
    document.addEventListener('visibilitychange', focus);
    return () => { alive = false; window.clearTimeout(timer); window.clearInterval(interval); window.removeEventListener('focus', focus); document.removeEventListener('visibilitychange', focus); };
  }, [client, uid, search, filter, page, refreshKey]);

  async function favorite(entry: Entry) {
    setBusy(true); setError('');
    try {
      const { data, error } = await client.from('clipboard_history').update({ is_favorite: !entry.is_favorite }).eq('user_id', uid).eq('id', entry.id).select('id,is_favorite').single();
      if (error || !data) throw error ?? new Error('Missing history item');
      setRows(current => current.map(item => item.id === entry.id ? { ...item, is_favorite: data.is_favorite } : item));
      setRefreshKey(key => key + 1);
    } catch { setError('Could not update favorites. Please retry.'); }
    finally { setBusy(false); }
  }
  async function remove(entry: Entry) {
    if (!window.confirm('Delete this saved text from history? This cannot be undone.')) return;
    setBusy(true); setError('');
    try {
      const { data, error } = await client.from('clipboard_history').delete().eq('user_id', uid).eq('id', entry.id).select('id').single();
      if (error || !data) throw error ?? new Error('Missing history item');
      setRows(current => current.filter(item => item.id !== entry.id));
      setRefreshKey(key => key + 1);
    } catch { setError('Could not delete the text. Please retry.'); }
    finally { setBusy(false); }
  }
  return <section className="history-panel" aria-label="Text history">
    <div className="history-toolbar">
      <div className="history-filters" aria-label="Filter history">
        <button type="button" aria-pressed={filter === 'all'} className={filter === 'all' ? 'filter active' : 'filter'} onClick={() => {setFilter('all'); setPage(0);}}>All texts</button>
        <button type="button" aria-pressed={filter === 'favorites'} className={filter === 'favorites' ? 'filter active' : 'filter'} onClick={() => {setFilter('favorites'); setPage(0);}}><Icon name="star"/>Favorites</button>
      </div>
      <label className="search-box"><Icon name="search"/><input type="search" aria-label="Search history" placeholder="Search your texts…" value={search} onChange={e => {setSearch(e.target.value); setPage(0);}}/></label>
    </div>
    {error && <div className="history-error" role="alert"><span>{error}</span><button className="secondary" type="button" onClick={() => setRefreshKey(key => key + 1)}>Retry</button></div>}
    {loading && <p className="history-loading" role="status">Loading history…</p>}
    {!loading && !error && rows.length === 0 && <div className="history-empty"><div className="panel-icon"><Icon name={filter === 'favorites' ? 'star' : 'history'}/></div><h2>{search.trim() ? 'No matching texts' : filter === 'favorites' ? 'No favorites yet' : 'No saved texts yet'}</h2><p>{search.trim() ? 'Try another search.' : filter === 'favorites' ? 'Star a text to find it here.' : 'Your sent texts will appear here automatically.'}</p></div>}
    {!loading && <div className="history-list">{rows.map(entry => <HistoryItem key={entry.id} entry={entry} busy={busy} onFavorite={() => void favorite(entry)} onDelete={() => void remove(entry)} onReuse={() => onReuse(entry.content)}/>)}</div>}
    {!loading && (page > 0 || hasMore) && <div className="pagination"><button type="button" className="secondary" disabled={page === 0} onClick={() => setPage(p => p-1)}>Previous</button><span>Page {page + 1}</span><button type="button" className="secondary" disabled={!hasMore} onClick={() => setPage(p => p+1)}>Next</button></div>}
    <p className="privacy-note history-privacy">History is private to your account. Delete saved texts here when you no longer need them.</p>
  </section>;
}
