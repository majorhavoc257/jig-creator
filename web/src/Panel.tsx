import type { ReactNode } from 'react';
import { PRESETS, itemFromPreset } from './defaults';
import type { FilamentProfile, ItemShape, JigItem, JigSettings, MountGrid, Profiles } from './types';

export function Slider({
  label,
  value,
  min,
  max,
  step,
  unit = 'mm',
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit?: string;
  onChange: (v: number) => void;
}) {
  return (
    <label className="slider">
      <span className="slider-label">{label}</span>
      <input type="range" min={min} max={max} step={step} value={Math.min(max, Math.max(min, value))} onChange={(e) => onChange(Number(e.target.value))} />
      <span className="slider-value">
        <input
          type="number"
          min={min}
          step={step}
          value={value}
          onChange={(e) => {
            const v = Number(e.target.value);
            if (Number.isFinite(v)) onChange(v);
          }}
        />
        {unit && <span className="unit">{unit}</span>}
      </span>
    </label>
  );
}

function Section({ title, children, actions }: { title: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="section">
      <header>
        <h2>{title}</h2>
        {actions}
      </header>
      {children}
    </section>
  );
}

export function SettingsPanel({
  settings,
  profiles,
  onChange,
}: {
  settings: JigSettings;
  profiles: Profiles;
  onChange: (patch: Partial<JigSettings>) => void;
}) {
  return (
    <Section title="Machines">
      <label className="field">
        <span>Laser</span>
        <select value={settings.laserId} onChange={(e) => onChange({ laserId: e.target.value })}>
          {profiles.lasers.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name} ({l.bedWidth} x {l.bedDepth} mm)
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>3D printer</span>
        <select value={settings.printerId} onChange={(e) => onChange({ printerId: e.target.value })}>
          {profiles.printers.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} ({p.plateWidth} x {p.plateDepth} x {p.maxHeight} mm)
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Filament</span>
        <select value={settings.filamentId} onChange={(e) => onChange({ filamentId: e.target.value })}>
          {profiles.filaments.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name} (clearance {f.clearance} mm)
            </option>
          ))}
        </select>
      </label>
      <Slider label="Floor" value={settings.floorThickness} min={0.6} max={10} step={0.2} onChange={(v) => onChange({ floorThickness: v })} />
      <Slider label="Pocket depth" value={settings.pocketDepth} min={1} max={60} step={0.5} onChange={(v) => onChange({ pocketDepth: v })} />
      <Slider label="Wall" value={settings.wall} min={1.2} max={20} step={0.2} onChange={(v) => onChange({ wall: v })} />
      <div className="segmented">
        <button className={settings.plateMode === 'fit' ? 'on' : ''} onClick={() => onChange({ plateMode: 'fit' })}>
          Fit to items
        </button>
        <button className={settings.plateMode === 'max' ? 'on' : ''} onClick={() => onChange({ plateMode: 'max' })}>
          Full size
        </button>
      </div>
    </Section>
  );
}

export function MountPanel({ settings, grid, onChange }: { settings: JigSettings; grid: MountGrid; onChange: (patch: Partial<JigSettings>) => void }) {
  const half = grid.pitch / 2;
  return (
    <Section title="Screw down">
      <label className="check">
        <input type="checkbox" checked={settings.mountHoles} onChange={(e) => onChange({ mountHoles: e.target.checked })} />
        Add {grid.thread} screw holes ({grid.pitch} mm grid)
      </label>
      {settings.mountHoles && (
        <>
          <Slider label="Head" value={settings.screwHeadDiameter} min={5} max={14} step={0.1} onChange={(v) => onChange({ screwHeadDiameter: v })} />
          <Slider label="Shank hole" value={settings.screwHoleDiameter} min={2} max={8} step={0.1} onChange={(v) => onChange({ screwHoleDiameter: v })} />
          <Slider label="Under head" value={settings.seatThickness} min={1} max={8} step={0.2} onChange={(v) => onChange({ seatThickness: v })} />
          <Slider label="Grid shift X" value={settings.gridShiftX} min={-half} max={half} step={0.1} onChange={(v) => onChange({ gridShiftX: v })} />
          <Slider label="Grid shift Y" value={settings.gridShiftY} min={-half} max={half} step={0.1} onChange={(v) => onChange({ gridShiftY: v })} />
          {grid.notes && <p className="muted small-text">{grid.notes}</p>}
        </>
      )}
    </Section>
  );
}

const SHAPES: Array<{ id: ItemShape; label: string }> = [
  { id: 'circle', label: 'Circle' },
  { id: 'rect', label: 'Rectangle' },
  { id: 'rounded', label: 'Rounded' },
];

function ItemCard({
  item,
  colour,
  filament,
  overflow,
  onChange,
  onRemove,
  onFill,
  onTestRing,
}: {
  item: JigItem;
  colour: string;
  filament: FilamentProfile;
  overflow: number;
  onChange: (patch: Partial<JigItem>) => void;
  onRemove: () => void;
  onFill: () => void;
  onTestRing: () => void;
}) {
  return (
    <div className={`item-card${overflow ? ' overflow' : ''}`}>
      <div className="item-head">
        <span className="swatch" style={{ background: colour }} />
        <input className="item-name" value={item.name} onChange={(e) => onChange({ name: e.target.value })} aria-label="Item name" />
        <button className="icon" title="Remove item" onClick={onRemove}>
          ×
        </button>
      </div>
      <div className="segmented small">
        {SHAPES.map((s) => (
          <button key={s.id} className={item.shape === s.id ? 'on' : ''} onClick={() => onChange({ shape: s.id })}>
            {s.label}
          </button>
        ))}
      </div>
      {item.shape === 'circle' ? (
        <Slider label="Diameter" value={item.diameter} min={5} max={250} step={0.1} onChange={(v) => onChange({ diameter: v })} />
      ) : (
        <>
          <Slider label="Width" value={item.width} min={5} max={250} step={0.1} onChange={(v) => onChange({ width: v })} />
          <Slider label="Depth" value={item.depth} min={5} max={250} step={0.1} onChange={(v) => onChange({ depth: v })} />
          {item.shape === 'rounded' && (
            <Slider label="Corner" value={item.cornerRadius} min={0} max={50} step={0.5} onChange={(v) => onChange({ cornerRadius: v })} />
          )}
        </>
      )}
      <Slider label="Height" value={item.height} min={0.2} max={150} step={0.1} onChange={(v) => onChange({ height: v })} />
      <Slider label="Quantity" value={item.quantity} min={1} max={60} step={1} unit="" onChange={(v) => onChange({ quantity: Math.max(0, Math.round(v)) })} />
      <Slider
        label="Clearance"
        value={item.clearance ?? filament.clearance}
        min={0}
        max={2}
        step={0.05}
        onChange={(v) => onChange({ clearance: v })}
      />
      {overflow > 0 && <p className="warn-text">{overflow} do not fit.</p>}
      <div className="row-buttons">
        <button onClick={onFill}>Fill the jig</button>
        <button onClick={onTestRing} title="Print one pocket as a ring to check the fit">
          Test-fit ring
        </button>
        {item.clearance !== null && <button onClick={() => onChange({ clearance: null })}>Reset clearance</button>}
      </div>
    </div>
  );
}

export function ItemsPanel({
  items,
  colours,
  filament,
  overflow,
  onAdd,
  onChange,
  onRemove,
  onFill,
  onTestRing,
}: {
  items: JigItem[];
  colours: string[];
  filament: FilamentProfile;
  overflow: Record<string, number>;
  onAdd: (item: JigItem) => void;
  onChange: (id: string, patch: Partial<JigItem>) => void;
  onRemove: (id: string) => void;
  onFill: (id: string) => void;
  onTestRing: (id: string) => void;
}) {
  return (
    <Section
      title="Items"
      actions={
        <select
          className="add-select"
          value=""
          onChange={(e) => {
            const v = e.target.value;
            if (v === '') return;
            if (v === 'custom-circle') onAdd(itemFromPreset({ name: 'Custom circle', shape: 'circle', diameter: 50, width: 50, depth: 50, cornerRadius: 0, height: 10 }));
            else if (v === 'custom-rect') onAdd(itemFromPreset({ name: 'Custom rectangle', shape: 'rect', diameter: 50, width: 80, depth: 50, cornerRadius: 0, height: 10 }));
            else onAdd(itemFromPreset(PRESETS[Number(v)]));
          }}
        >
          <option value="">+ Add item</option>
          <optgroup label="Presets (measure yours)">
            {PRESETS.map((p, i) => (
              <option key={p.name} value={i}>
                {p.name}
              </option>
            ))}
          </optgroup>
          <optgroup label="Custom">
            <option value="custom-circle">Custom circle</option>
            <option value="custom-rect">Custom rectangle</option>
          </optgroup>
        </select>
      }
    >
      {items.length === 0 && <p className="muted">Add an item to start the jig.</p>}
      {items.map((item, i) => (
        <ItemCard
          key={item.id}
          item={item}
          colour={colours[i % colours.length]}
          filament={filament}
          overflow={overflow[item.id] ?? 0}
          onChange={(patch) => onChange(item.id, patch)}
          onRemove={() => onRemove(item.id)}
          onFill={() => onFill(item.id)}
          onTestRing={() => onTestRing(item.id)}
        />
      ))}
    </Section>
  );
}
