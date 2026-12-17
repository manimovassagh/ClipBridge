import React, { useEffect, useMemo, useState, type RefObject } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Icon } from './icon';
import { bytes, fileTitle, totalBytes, removeOriginals, type FileItem } from './files';
import { characterCount } from './text';

export type Entry = { id: string; content: string; created_at: string; is_favorite: boolean; kind?: 'text'|'files'; files?: FileItem[]|null; expires_at?: string|null };
const PAGE_SIZE = 10;
const timeFormat = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });
export function timeLabel(value: string) { return timeFormat.format(new Date(value)); }
export function dayLabel(value: string) {
  const date = new Date(value), today = new Date(), yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return 'Today';
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' }).format(date);
}
function snippet(value: string) {
  const lines = value.trim().split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  const first = lines[0] || 'Saved text';
  const title = Array.from(first).slice(0, 47).join('');
  const rest = Array.from(first).slice(47).join('').trim() || lines.slice(1).join(' ');
  return { title: title + (characterCount(first) > 47 ? '…' : ''), preview: Array.from(rest).slice(0, 120).join('') };
}

// Keep the sidebar loaded on the current screen; reload immediately after a new
// transfer and on focus, with a slower background reconciliation for favorites.
export function useHistory(client: SupabaseClient, uid: string, revision: string | undefined) {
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
    let active = true;
    let request = 0;
    async function load() {
      const current = ++request;
      try {
        let query = client.from('clipbridge_history').select('id,content,created_at,is_favorite,kind,files,expires_at').eq('user_id', uid);
        if (filter === 'favorites') query = query.eq('is_favorite', true);
        if (search.trim()) query = query.ilike('search_text', '%' + search.trim().replace(/[\\%_]/g, '\\$&') + '%');
        const { data, error } = await query.order('created_at', { ascending: false }).order('id', { ascending: false }).range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE);
        if (!active || current !== request) return;
        if (error) throw error;
        const entries = (data ?? []) as Entry[];
        if (!entries.length && page > 0) { setPage(p => p - 1); return; }
        setRows(entries.slice(0, PAGE_SIZE)); setHasMore(entries.length > PAGE_SIZE); setError('');
      } catch { if (active && current === request) setError('Could not load history.'); }
      finally { if (active && current === request) setLoading(false); }
    }
    const timer = window.setTimeout(load, search.trim() ? 200 : 0);
    const interval = window.setInterval(() => { if (!document.hidden) void load(); }, 30000);
    const focus = () => { if (!document.hidden) void load(); };
    window.addEventListener('focus', focus);
    document.addEventListener('visibilitychange', focus);
    return () => { active = false; window.clearTimeout(timer); window.clearInterval(interval); window.removeEventListener('focus', focus); document.removeEventListener('visibilitychange', focus); };
  }, [client, uid, filter, search, page, revision, refreshKey]);
  function updateSearch(value: string) { setLoading(true); setSearch(value); setPage(0); }
  function updateFilter(value: 'all' | 'favorites') { if (value !== filter || page !== 0) { setLoading(true); setFilter(value); setPage(0); } }
  function goToPage(value: number) { setLoading(true); setPage(value); }
  async function favorite(entry: Entry): Promise<Entry | null> {
    if (busy) return null;
    setBusy(true); setError('');
    try {
      const { data, error } = await client.from('clipboard_history').update({ is_favorite: !entry.is_favorite }).eq('user_id', uid).eq('id', entry.id).select('id,is_favorite').single();
      if (error || !data) throw error ?? new Error('Missing history item');
      const updated = { ...entry, is_favorite: data.is_favorite };
      setRows(current => current.map(item => item.id === entry.id ? updated : item).filter(item => filter !== 'favorites' || item.is_favorite));
      setRefreshKey(key => key + 1);
      return updated;
    } catch { setError('Could not update favorites.'); return null; }
    finally { setBusy(false); }
  }
  async function remove(entry: Entry): Promise<boolean> {
    if (busy || !window.confirm(entry.kind==='files'?'Delete these original images? This cannot be undone.':'Delete this saved text from history? This cannot be undone.')) return false;
    setBusy(true); setError('');
    try {
      if(entry.kind==='files' && entry.files){await removeOriginals(client,uid,entry.id,entry.files);setRows(current=>current.filter(item=>item.id!==entry.id));setRefreshKey(key=>key+1);return true;}
      const { data, error } = await client.from('clipboard_history').delete().eq('user_id', uid).eq('id', entry.id).select('id').single();
      if (error || !data) throw error ?? new Error('Missing history item');
      setRows(current => current.filter(item => item.id !== entry.id)); setRefreshKey(key => key + 1); return true;
    } catch { setError('Could not delete the transfer.'); return false; }
    finally { setBusy(false); }
  }
  return { rows, filter, search, page, hasMore, loading, error, busy, updateSearch, updateFilter, goToPage, favorite, remove, retry: () => setRefreshKey(key => key + 1) };
}
export type HistoryState = ReturnType<typeof useHistory>;

export function History({ history, activeId, onSelect, onCopy, onFavorite, onDownload, onCollapse, searchRef, shortcut }: {
  history: HistoryState; activeId?: string; onSelect: (entry: Entry) => void; onCopy: (entry: Entry) => void;
  onFavorite: (entry: Entry) => void; onDownload: (entry:Entry)=>void; onCollapse: () => void; searchRef: RefObject<HTMLInputElement | null>; shortcut: string;
}) {
  const groups = useMemo(() => history.rows.reduce<{ label: string; entries: Entry[] }[]>((acc, item) => {
    const label = dayLabel(item.created_at), last = acc[acc.length - 1];
    if (last?.label === label) last.entries.push(item); else acc.push({ label, entries: [item] });
    return acc;
  }, []), [history.rows]);
  return <aside className="history-pane" aria-label="Transfer history">
    <div className="history-controls">
      <div className="history-heading"><h2><Icon name="history"/>History</h2><div className="head-actions"><button className="icon-btn" type="button" title="Refresh history" aria-label="Refresh history" onClick={history.retry}><Icon name="refresh"/></button><button className="icon-btn desktop-only" type="button" title="Collapse history" aria-label="Collapse history" onClick={onCollapse}><Icon name="sidebar"/></button></div></div>
      <label className="search-box"><Icon name="search"/><input ref={searchRef} type="search" aria-label="Search history" placeholder="Search history" value={history.search} onChange={e => history.updateSearch(e.target.value)}/><kbd>{shortcut} K</kbd></label>
      <div className="history-filters" aria-label="Filter history"><button type="button" aria-pressed={history.filter === 'all'} className={history.filter === 'all' ? 'filter active' : 'filter'} onClick={() => history.updateFilter('all')}>All</button><button type="button" aria-pressed={history.filter === 'favorites'} className={history.filter === 'favorites' ? 'filter active' : 'filter'} onClick={() => history.updateFilter('favorites')}><Icon name="star"/>Favorites</button></div>
    </div>
    <div className="history-scroll" aria-busy={history.loading}>
      {history.error && <div className="history-error" role="alert">{history.error}<button className="secondary" type="button" onClick={history.retry}>Retry</button></div>}
      {history.loading ? <p className="history-loading" role="status">Loading history…</p> : !history.error && history.rows.length === 0 ? <div className="history-empty"><Icon name={history.filter === 'favorites' ? 'star' : 'history'}/><h3>{history.search.trim() ? 'No matching transfers' : history.filter === 'favorites' ? 'No favorites yet' : 'No saved transfers yet'}</h3><p>{history.search.trim() ? 'Try another search.' : history.filter === 'favorites' ? 'Star any saved text.' : 'Sent texts and images appear here.'}</p></div> : groups.map(group => <section key={group.label} className="history-group"><h3>{group.label}</h3>{group.entries.map(entry => {
        const { title, preview } = snippet(entry.content);
        if(entry.kind==='files' && entry.files?.length) return <article className={'history-row file-history'+(entry.id===activeId?' selected':'')} key={entry.id} data-history-id={entry.id}>
          <button type="button" className="history-select" aria-label={'Preview images: '+fileTitle(entry.files)} onClick={()=>onSelect(entry)}>
            <span className="file-history-title"><span className="history-file-icon"><Icon name="image"/></span><span className="history-title">{fileTitle(entry.files)}</span></span>
            <span className="history-preview">{entry.files.map(file=>file.name).join(', ')}</span><span className="history-meta"><time>{timeLabel(entry.created_at)}</time><span className="meta-dot"/>{bytes(totalBytes(entry.files))}</span>
          </button><div className="history-actions"><button className="icon-btn" type="button" title="Download original images" aria-label="Download images" onClick={()=>onDownload(entry)}><Icon name="download"/></button></div>
        </article>;
        return <article className={'history-row'+(entry.id === activeId ? ' selected' : '')} key={entry.id} data-history-id={entry.id}>
          <button type="button" className="history-select" aria-label={'Preview saved text: ' + title} aria-current={entry.id === activeId ? 'true' : undefined} onClick={() => onSelect(entry)}>
            <span className="history-title" dir="auto">{title}</span>{preview && <span className="history-preview" dir="auto">{preview}</span>}
            <span className="history-meta"><time dateTime={entry.created_at}>{timeLabel(entry.created_at)}</time><span className="meta-dot"/>{characterCount(entry.content).toLocaleString()} chars</span>
          </button>
          <div className="history-actions"><button type="button" className={'icon-btn favorite-btn'+(entry.is_favorite ? ' favorited' : '')} aria-label={entry.is_favorite ? 'Remove from favorites' : 'Add to favorites'} aria-pressed={entry.is_favorite} disabled={history.busy} title={entry.is_favorite ? 'Remove from favorites' : 'Add to favorites'} onClick={() => onFavorite(entry)}><Icon name="star"/></button><button type="button" className="icon-btn" aria-label="Copy saved text" title="Copy full saved text" onClick={() => onCopy(entry)}><Icon name="copy"/></button></div>
        </article>;
      })}</section>)}
      {!history.loading && (history.page > 0 || history.hasMore) && <div className="pagination"><button className="secondary" type="button" disabled={history.page === 0} onClick={() => history.goToPage(history.page-1)}>Previous</button><span>{history.page+1}</span><button className="secondary" type="button" disabled={!history.hasMore} onClick={() => history.goToPage(history.page+1)}>Next</button></div>}
    </div>
    <div className="history-footer"><span><Icon name="lock"/>Private to your account</span></div>
  </aside>;
}
