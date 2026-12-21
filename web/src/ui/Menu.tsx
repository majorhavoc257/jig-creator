import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from './icons';

export interface MenuItem {
  label: string;
  hint?: string;
  icon?: ReactNode;
  disabled?: boolean;
  onClick: () => void;
}

export function Menu({ label, icon, items, primary = false, align = 'right' }: { label: string; icon?: ReactNode; items: MenuItem[]; primary?: boolean; align?: 'left' | 'right' }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  return (
    <div className={`menu${open ? ' open' : ''}`} ref={ref}>
      <button type="button" className={`btn${primary ? ' primary' : ''}`} onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open}>
        {icon}
        <span className="btn-text">{label}</span>
        <Icon.Chevron className="chev" width={15} height={15} />
      </button>
      <div className={`menu-pop ${align}`} role="menu">
        {items.map((it) => (
          <button
            type="button"
            role="menuitem"
            key={it.label}
            disabled={it.disabled}
            onClick={() => {
              setOpen(false);
              it.onClick();
            }}
          >
            {it.icon}
            <span>
              <b>{it.label}</b>
              {it.hint && <small>{it.hint}</small>}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
