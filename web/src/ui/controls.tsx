import { useEffect, useId, useState, type ReactNode } from 'react';
import { Icon } from './icons';

export function Slider({
  label,
  value,
  min,
  max,
  step,
  unit = 'mm',
  hint,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit?: string;
  hint?: string;
  onChange: (v: number) => void;
}) {
  const id = useId();
  const clamped = Math.min(max, Math.max(min, value));
  const pct = max > min ? ((clamped - min) / (max - min)) * 100 : 0;
  return (
    <div className="slider" title={hint}>
      <div className="slider-top">
        <label htmlFor={id}>{label}</label>
        <span className="slider-value">
          <input
            type="number"
            min={min}
            step={step}
            value={Number.isFinite(value) ? Number(value.toFixed(3)) : 0}
            aria-label={`${label} value`}
            onChange={(e) => {
              const v = Number(e.target.value);
              if (Number.isFinite(v)) onChange(v);
            }}
          />
          {unit && <span className="unit">{unit}</span>}
        </span>
      </div>
      <input id={id} type="range" min={min} max={max} step={step} value={clamped} style={{ ['--pct' as string]: `${pct}%` }} onChange={(e) => onChange(Number(e.target.value))} />
    </div>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  size = 'md',
  label,
}: {
  value: T;
  options: Array<{ id: T; label: ReactNode; title?: string }>;
  onChange: (v: T) => void;
  size?: 'sm' | 'md';
  label?: string;
}) {
  const i = Math.max(0, options.findIndex((o) => o.id === value));
  return (
    <div className={`segmented ${size}`} role="radiogroup" aria-label={label} style={{ ['--n' as string]: options.length, ['--i' as string]: i }}>
      <span className="seg-thumb" aria-hidden />
      {options.map((o) => (
        <button key={o.id} type="button" role="radio" aria-checked={o.id === value} className={o.id === value ? 'on' : ''} title={o.title} onClick={() => onChange(o.id)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; hint?: string }) {
  return (
    <label className="toggle" title={hint}>
      <span className="toggle-label">{label}</span>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="toggle-track" aria-hidden>
        <span className="toggle-thumb" />
      </span>
    </label>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="field" title={hint}>
      <span>{label}</span>
      {children}
    </label>
  );
}

/** Animated open/close using a grid-rows transition. */
export function Collapse({ open, children }: { open: boolean; children: ReactNode }) {
  return (
    <div className={`collapse${open ? ' open' : ''}`} aria-hidden={!open}>
      <div className="collapse-inner">{children}</div>
    </div>
  );
}

export function Group({ title, children, defaultOpen = true, aside, icon }: { title: string; children: ReactNode; defaultOpen?: boolean; aside?: ReactNode; icon?: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className={`group${open ? ' open' : ''}`}>
      <header>
        <button type="button" className="group-toggle" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          {icon}
          <h3>{title}</h3>
          <Icon.Chevron className="chev" />
        </button>
        {aside}
      </header>
      <Collapse open={open}>
        <div className="group-body">{children}</div>
      </Collapse>
    </section>
  );
}

export function Stepper({ value, min = 0, max = 999, onChange }: { value: number; min?: number; max?: number; onChange: (v: number) => void }) {
  return (
    <div className="stepper">
      <button type="button" aria-label="Fewer" onClick={() => onChange(Math.max(min, value - 1))}>
        <Icon.Minus width={14} height={14} />
      </button>
      <input type="number" value={value} min={min} max={max} aria-label="Quantity" onChange={(e) => onChange(Math.max(min, Math.min(max, Math.round(Number(e.target.value) || 0))))} />
      <button type="button" aria-label="More" onClick={() => onChange(Math.min(max, value + 1))}>
        <Icon.Plus width={14} height={14} />
      </button>
    </div>
  );
}

export function Modal({ title, onClose, children, wide = false, footer }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean; footer?: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div className={`modal${wide ? ' wide' : ''}`} role="dialog" aria-modal="true" aria-label={title} onMouseDown={(e) => e.stopPropagation()}>
        <header>
          <h2>{title}</h2>
          <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
            <Icon.X />
          </button>
        </header>
        <div className="modal-body">{children}</div>
        {footer && <footer>{footer}</footer>}
      </div>
    </div>
  );
}
