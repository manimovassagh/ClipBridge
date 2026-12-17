import React from 'react';

export type IconName = 'bridge' | 'copy' | 'send' | 'trash' | 'clipboard' | 'logout' | 'check' | 'history' | 'star' | 'search' | 'expand' | 'sun' | 'moon' | 'x' | 'clock' | 'lock' | 'sidebar' | 'chevron' | 'arrow-left' | 'refresh' | 'draft' | 'image' | 'attach' | 'download';
export function Icon({ name }: { name: IconName }) {
  const paths: Record<IconName, React.ReactNode> = {
    bridge: <><rect x="3" y="4" width="13" height="13" rx="3"/><rect x="8" y="8" width="13" height="13" rx="3"/><path d="M10 12h7m-3-3 3 3-3 3"/></>,
    copy: <><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></>,
    send: <path d="m22 2-7 20-4-9-9-4 20-7ZM22 2 11 13"/>,
    trash: <path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5"/>,
    clipboard: <><rect x="8" y="2" width="8" height="5" rx="1"/><path d="M8 5H6a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2M8 12h8m-8 4h6"/></>,
    logout: <path d="M10 17l5-5-5-5m5 5H3m11-8h5a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-5"/>,
    history: <><path d="M3 12a9 9 0 1 1 3 6.7M3 5v7h7"/><path d="M12 7v5l3 2"/></>,
    star: <path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9L12 3Z"/>,
    search: <><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/></>,
    expand: <path d="M8 3H3v5m13-5h5v5M3 16v5h5m8 0h5v-5"/>,
    check: <path d="m5 12 4 4L19 6"/>,
    sun: <><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/></>,
    moon: <path d="M20.9 13A9 9 0 1 1 11 3.1a7 7 0 0 0 9.9 9.9Z"/>,
    x: <path d="m6 6 12 12M18 6 6 18"/>,
    clock: <><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></>,
    lock: <><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v3"/></>,
    sidebar: <><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/></>,
    chevron: <path d="m9 10 3 3 3-3"/>,
    'arrow-left': <path d="M19 12H5m7-7-7 7 7 7"/>,
    refresh: <path d="M20 7v5h-5M4 17v-5h5M5 8a8 8 0 0 1 15-1m-1 9a8 8 0 0 1-15 1"/>,
    image: <><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 16-6-6L5 20"/></>,
    attach: <path d="m21 11-9.2 9.2a5 5 0 0 1-7.1-7.1L15 2.8a3.5 3.5 0 0 1 5 5L9.7 18.1a2 2 0 0 1-2.8-2.8L16 6.2"/>,
    download: <path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>,
    draft: <><path d="M12 20H4V4h12v5M9 8h3m-3 4h3m1 8 7-7-3-3-7 7v3h3Z"/></>,
  };
  return <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}
