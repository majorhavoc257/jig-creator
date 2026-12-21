import { useState } from 'react';
import { DEFAULT_PROFILES, newId } from './defaults';
import type { FilamentProfile, LaserProfile, PrinterProfile, Profiles } from './types';
import { Field, Modal, Segmented, Toggle } from './ui/controls';
import { Icon } from './ui/icons';

type Kind = 'lasers' | 'printers' | 'filaments';

function Num({ label, value, onChange, step = 0.1, unit = 'mm' }: { label: string; value: number; onChange: (v: number) => void; step?: number; unit?: string }) {
  return (
    <Field label={label}>
      <span className="num-input">
        <input type="number" step={step} value={value} onChange={(e) => onChange(Number(e.target.value) || 0)} />
        {unit && <span className="unit">{unit}</span>}
      </span>
    </Field>
  );
}

function LaserForm({ p, set }: { p: LaserProfile; set: (patch: Partial<LaserProfile>) => void }) {
  const g = p.mountGrid;
  return (
    <div className="form-grid">
      <Field label="Name">
        <input value={p.name} onChange={(e) => set({ name: e.target.value })} />
      </Field>
      <Num label="Work area width" value={p.bedWidth} onChange={(bedWidth) => set({ bedWidth })} />
      <Num label="Work area depth" value={p.bedDepth} onChange={(bedDepth) => set({ bedDepth })} />
      <Num label="Max item height" value={p.maxHeight} onChange={(maxHeight) => set({ maxHeight })} />
      <Num label="Edge margin" value={p.margin} onChange={(margin) => set({ margin })} />
      <div className="span-2">
        <Toggle label="Bed has tapped screw holes" checked={!!g} onChange={(on) => set({ mountGrid: on ? { pitch: 35, originX: p.bedWidth / 2, originY: p.bedDepth / 2, thread: 'M4' } : undefined })} />
      </div>
      {g && (
        <>
          <Num label="Hole spacing" value={g.pitch} onChange={(pitch) => set({ mountGrid: { ...g, pitch } })} />
          <Field label="Thread">
            <input value={g.thread} onChange={(e) => set({ mountGrid: { ...g, thread: e.target.value } })} />
          </Field>
          <Num label="One hole at X" value={g.originX} onChange={(originX) => set({ mountGrid: { ...g, originX } })} />
          <Num label="One hole at Y" value={g.originY} onChange={(originY) => set({ mountGrid: { ...g, originY } })} />
        </>
      )}
      <div className="span-2">
        <Field label="Notes">
          <textarea rows={2} value={p.notes ?? ''} onChange={(e) => set({ notes: e.target.value })} />
        </Field>
      </div>
    </div>
  );
}

function PrinterForm({ p, set }: { p: PrinterProfile; set: (patch: Partial<PrinterProfile>) => void }) {
  return (
    <div className="form-grid">
      <Field label="Name">
        <input value={p.name} onChange={(e) => set({ name: e.target.value })} />
      </Field>
      <Num label="Plate width" value={p.plateWidth} onChange={(plateWidth) => set({ plateWidth })} />
      <Num label="Plate depth" value={p.plateDepth} onChange={(plateDepth) => set({ plateDepth })} />
      <Num label="Max height" value={p.maxHeight} onChange={(maxHeight) => set({ maxHeight })} />
      <Num label="Edge margin" value={p.margin} onChange={(margin) => set({ margin })} />
      <div className="span-2">
        <Field label="Notes">
          <textarea rows={2} value={p.notes ?? ''} onChange={(e) => set({ notes: e.target.value })} />
        </Field>
      </div>
    </div>
  );
}

function FilamentForm({ p, set }: { p: FilamentProfile; set: (patch: Partial<FilamentProfile>) => void }) {
  return (
    <div className="form-grid">
      <Field label="Name">
        <input value={p.name} onChange={(e) => set({ name: e.target.value })} />
      </Field>
      <Num label="Clearance per side" value={p.clearance} step={0.05} onChange={(clearance) => set({ clearance })} />
    </div>
  );
}

const BLANK = {
  lasers: (): LaserProfile => ({ id: `laser-${newId()}`, name: 'New laser', bedWidth: 300, bedDepth: 300, maxHeight: 50, margin: 5 }),
  printers: (): PrinterProfile => ({ id: `printer-${newId()}`, name: 'New printer', plateWidth: 220, plateDepth: 220, maxHeight: 250, margin: 5 }),
  filaments: (): FilamentProfile => ({ id: `filament-${newId()}`, name: 'New filament', clearance: 0.3 }),
};

export function ProfileEditor({ profiles, onClose, onSave }: { profiles: Profiles; onClose: () => void; onSave: (p: Profiles) => Promise<void> }) {
  const [draft, setDraft] = useState<Profiles>(() => structuredClone(profiles));
  const [kind, setKind] = useState<Kind>('lasers');
  const [selected, setSelected] = useState<string>(profiles.lasers[0]?.id ?? '');
  const [busy, setBusy] = useState(false);
  const list = draft[kind] as Array<{ id: string; name: string }>;
  const current = list.find((p) => p.id === selected) ?? list[0];

  const switchKind = (k: Kind) => {
    setKind(k);
    setSelected((draft[k] as Array<{ id: string }>)[0]?.id ?? '');
  };
  const patch = (p: object) => setDraft((d) => ({ ...d, [kind]: (d[kind] as Array<{ id: string }>).map((x) => (x.id === current.id ? { ...x, ...p } : x)) }));
  const add = (copy?: object) => {
    const item = { ...BLANK[kind](), ...(copy ?? {}) };
    if (copy) Object.assign(item, { id: BLANK[kind]().id, name: `${(copy as { name: string }).name} copy` });
    setDraft((d) => ({ ...d, [kind]: [...d[kind], item] }));
    setSelected(item.id);
  };
  const remove = () => {
    if (list.length <= 1) return;
    const rest = list.filter((x) => x.id !== current.id);
    const builtIn = (DEFAULT_PROFILES[kind] as Array<{ id: string }>).some((x) => x.id === current.id);
    setDraft((d) => ({ ...d, [kind]: rest, hidden: builtIn ? [...new Set([...(d.hidden ?? []), current.id])] : d.hidden }));
    setSelected(rest[0].id);
  };

  return (
    <Modal
      title="Machines and filaments"
      wide
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn ghost" onClick={() => setDraft({ ...structuredClone(DEFAULT_PROFILES), hidden: [] })} title="Put back the built-in list">
            Restore defaults
          </button>
          <span className="spacer" />
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onSave(draft);
                onClose();
              } finally {
                setBusy(false);
              }
            }}
          >
            <Icon.Check width={16} height={16} /> Save
          </button>
        </>
      }
    >
      <Segmented
        label="Kind"
        value={kind}
        options={[
          { id: 'lasers', label: 'Lasers' },
          { id: 'printers', label: '3D printers' },
          { id: 'filaments', label: 'Filaments' },
        ]}
        onChange={switchKind}
      />
      <div className="editor">
        <ul className="editor-list">
          {list.map((p, i) => {
            const brand = (p as { brand?: string }).brand ?? 'Your own';
            const prev = i > 0 ? ((list[i - 1] as { brand?: string }).brand ?? 'Your own') : null;
            return (
              <li key={p.id}>
                {kind !== 'filaments' && brand !== prev && <div className="list-brand">{brand}</div>}
                <button type="button" className={p.id === current?.id ? 'on' : ''} onClick={() => setSelected(p.id)}>
                  {p.name}
                </button>
              </li>
            );
          })}
          <li className="editor-actions">
            <button type="button" className="btn sm" onClick={() => add()}>
              <Icon.Plus width={15} height={15} /> New
            </button>
            {current && (
              <button type="button" className="btn sm" onClick={() => add(current)}>
                <Icon.Copy width={15} height={15} /> Copy
              </button>
            )}
          </li>
        </ul>
        <div className="editor-form" key={`${kind}-${current?.id}`}>
          {current && kind === 'lasers' && <LaserForm p={current as LaserProfile} set={patch} />}
          {current && kind === 'printers' && <PrinterForm p={current as PrinterProfile} set={patch} />}
          {current && kind === 'filaments' && <FilamentForm p={current as FilamentProfile} set={patch} />}
          {current && list.length > 1 && (
            <button type="button" className="btn ghost danger sm" onClick={remove}>
              <Icon.Trash width={15} height={15} /> Delete {current.name}
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}
