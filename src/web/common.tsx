import { PackageOpen, Boxes, Moon, Sun, X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

export function Brand() {
  return <span className="brand"><span className="brand-icon"><Boxes aria-hidden="true" size={23} /></span>Stockroom</span>;
}

export function ThemeSwitch({ labelled = false }: { labelled?: boolean }) {
  const [dark, setDark] = useState(document.documentElement.dataset.theme === 'dark');
  const label = dark ? 'Switch to light mode' : 'Switch to dark mode';
  return <button type="button" className="icon-button" title={label} aria-label={label} onClick={() => {
    const next = dark ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    setDark(!dark);
    try { localStorage.setItem('stockroom.theme', next); } catch { /* Private browsing can block storage. */ }
  }}>{dark ? <Moon size={16}/> : <Sun size={16}/>}{labelled && (dark ? 'Dark' : 'Light')}</button>;
}

export function Notice({ children, error = false }: { children?: ReactNode; error?: boolean }) {
  return children ? <div className={`notice${error ? ' error' : ''}`} role={error ? 'alert' : 'status'}>{children}</div> : null;
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="empty"><PackageOpen size={24} aria-hidden="true" /><h2>{title}</h2><div>{children}</div></div>;
}

export function Dialog({ title, children, dismiss, busy, wide = false, footer }: { title: string; children: ReactNode; dismiss: () => void; busy: boolean; wide?: boolean; footer?: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => { dialog.close(); };
  }, []);
  return <dialog className={wide?'dialog-wide':undefined} ref={ref} aria-labelledby={titleId} onCancel={(event) => { event.preventDefault(); if (!busy) dismiss(); }}>
    <div className="dialog-layout">
    <div className="dialog-heading"><h2 id={titleId}>{title}</h2><button type="button" className="icon-button" aria-label="Close" disabled={busy} onClick={dismiss}><X size={18} /></button></div>
    <div className="dialog-body">{children}</div>
    {footer&&<div className="dialog-footer">{footer}</div>}
    </div>
  </dialog>;
}
