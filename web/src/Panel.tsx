import { useRef, useState } from 'react';
import { PRESETS, itemFromPreset, type Preset } from './defaults';
import { importOutline } from './importer';
import type { EdgeStyle, FilamentProfile, ItemShape, JigItem, JigSettings, LaserProfile, NotchSide, Profiles } from './types';
import { Collapse, Field, Group, Segmented, Slider, Stepper, Toggle } from './ui/controls';
import { Icon } from './ui/icons';

type SettingsChange = (patch: Partial<JigSettings>) => void;

const SHAPE_OPTIONS: Array<{ id: ItemShape; label: string }> = [
  { id: 'circle', label: 'Circle' },
  { id: 'rect', label: 'Rectangle' },
  { id: 'rounded', label: 'Rounded' },
];

const NOTCH_OPTIONS: Array<{ id: NotchSide; label: string; title: string }> = [
  { id: 'none', label: 'None', title: 'No finger notch' },
  { id: 'left', label: 'Left', title: 'Notch on the left' },
  { id: 'right', label: 'Right', title: 'Notch on the right' },
  { id: 'top', label: 'Back', title: 'Notch at the back' },
  { id: 'bottom', label: 'Front', title: 'Notch at the front' },
  { id: 'sides', label: 'Both', title: 'Notches on the left and right' },
];

function ShapeGlyph({ item, colour }: { item: Pick<JigItem, 'shape' | 'cornerRadius' | 'width' | 'depth' | 'outline'>; colour: string }) {
  if (item.shape === 'circle') return <svg viewBox="0 0 24 24" className="glyph"><circle cx="12" cy="12" r="9" fill={colour} /></svg>;
  if (item.shape === 'custom' && item.outline?.length) {
    const xs = item.outline.map((p) => p[0]), ys = item.outline.map((p) => p[1]);
    const minX = Math.min(...xs), minY = Math.min(...ys), w = Math.max(...xs) - minX, h = Math.max(...ys) - minY;
    const s = 18 / Math.max(w, h, 1e-6);
    const pts = item.outline.map(([x, y]) => `${(12 + (x - minX - w / 2) * s).toFixed(2)},${(12 + (y - minY - h / 2) * s).toFixed(2)}`).join(' ');
    return <svg viewBox="0 0 24 24" className="glyph"><polygon points={pts} fill={colour} /></svg>;
  }
  const ar = item.width / Math.max(item.depth, 1e-6);
  const w = ar >= 1 ? 18 : 18 * ar, h = ar >= 1 ? 18 / ar : 18;
  const r = item.shape === 'rounded' ? Math.min(item.cornerRadius * (w / Math.max(item.width, 1e-6)), w / 2, h / 2) : 1;
  return <svg viewBox="0 0 24 24" className="glyph"><rect x={12 - w / 2} y={12 - h / 2} width={w} height={h} rx={r} fill={colour} /></svg>;
}

function sizeText(item: JigItem): string {
  if (item.shape === 'circle') return `⌀ ${item.diameter} mm`;
  return `${+item.width.toFixed(1)} × ${+item.depth.toFixed(1)} mm`;
}

function ItemCard({
  item,
  colour,
  filament,
  defaultDepth,
  overflow,
  open,
  onToggle,
  onChange,
  onRemove,
  onDuplicate,
  onFill,
  onTestRing,
}: {
  item: JigItem;
  colour: string;
  filament: FilamentProfile;
  defaultDepth: number;
  overflow: number;
  open: boolean;
  onToggle: () => void;
  onChange: (patch: Partial<JigItem>) => void;
  onRemove: () => void;
  onDuplicate: () => void;
  onFill: () => void;
  onTestRing: () => void;
}) {
  const [more, setMore] = useState(false);
  const scaleCustom = (w: number) => {
    if (!item.outline || item.width <= 0) return;
    const k = w / item.width;
    onChange({ width: w, depth: item.depth * k, outline: item.outline.map(([x, y]) => [x * k, y * k]) });
  };
  const shapeOptions = item.shape === 'custom' ? [...SHAPE_OPTIONS, { id: 'custom' as ItemShape, label: 'Custom' }] : SHAPE_OPTIONS;
  return (
    <article className={`item-card${open ? ' open' : ''}${overflow ? ' overflow' : ''}`} style={{ ['--item' as string]: colour }}>
      <div className="item-head">
        <button type="button" className="item-summary" onClick={onToggle} aria-expanded={open}>
          <ShapeGlyph item={item} colour={colour} />
          <span className="item-title">
            <b>{item.name || 'Item'}</b>
            <small>
              {sizeText(item)}
              {overflow > 0 && <em> · {overflow} don’t fit</em>}
            </small>
          </span>
          <Icon.Chevron className="chev" />
        </button>
        <Stepper value={item.quantity} min={0} onChange={(q) => onChange({ quantity: q })} />
      </div>
      <Collapse open={open}>
        <div className="item-body">
          <Field label="Name">
            <input value={item.name} onChange={(e) => onChange({ name: e.target.value })} />
          </Field>
          {item.shape !== 'custom' && <Segmented size="sm" label="Shape" value={item.shape} options={shapeOptions} onChange={(shape) => onChange({ shape })} />}
          {item.shape === 'circle' && <Slider label="Diameter" value={item.diameter} min={5} max={250} step={0.1} onChange={(v) => onChange({ diameter: v })} />}
          {(item.shape === 'rect' || item.shape === 'rounded') && (
            <>
              <Slider label="Width" value={item.width} min={5} max={250} step={0.1} onChange={(v) => onChange({ width: v })} />
              <Slider label="Depth" value={item.depth} min={5} max={250} step={0.1} onChange={(v) => onChange({ depth: v })} />
              {item.shape === 'rounded' && <Slider label="Corner radius" value={item.cornerRadius} min={0} max={50} step={0.5} onChange={(v) => onChange({ cornerRadius: v })} />}
            </>
          )}
          {item.shape === 'custom' && (
            <>
              <Slider label="Width (scales the shape)" value={item.width} min={5} max={250} step={0.1} onChange={scaleCustom} />
              <p className="hint">Depth follows at {+item.depth.toFixed(1)} mm.</p>
            </>
          )}
          <Slider label="Item height" value={item.height} min={0.2} max={150} step={0.1} onChange={(v) => onChange({ height: v })} />

          <div className="pill-row">
            <button type="button" className="pill" onClick={onFill} title="Set the quantity to as many as fit">
              <Icon.Fill width={15} height={15} /> Fill the jig
            </button>
            <button type="button" className="pill" onClick={onTestRing} title="Print one pocket as a thin ring to check the fit first">
              <Icon.Ring width={15} height={15} /> Test-fit ring
            </button>
            <button type="button" className="pill" onClick={onDuplicate} title="Duplicate this item">
              <Icon.Copy width={15} height={15} /> Duplicate
            </button>
            <button type="button" className="pill danger" onClick={onRemove} title="Remove this item">
              <Icon.Trash width={15} height={15} /> Remove
            </button>
          </div>

          <button type="button" className={`more-toggle${more ? ' open' : ''}`} onClick={() => setMore((m) => !m)} aria-expanded={more}>
            Pocket options <Icon.Chevron className="chev" />
          </button>
          <Collapse open={more}>
            <div className="sub-options">
              <Toggle label="Own pocket depth" checked={item.pocketDepth !== null} onChange={(on) => onChange({ pocketDepth: on ? defaultDepth : null })} />
              {item.pocketDepth !== null && <Slider label="Pocket depth" value={item.pocketDepth} min={1} max={80} step={0.5} onChange={(v) => onChange({ pocketDepth: v })} />}
              <Slider
                label="Clearance"
                value={item.clearance ?? filament.clearance}
                min={0}
                max={2}
                step={0.05}
                hint={`Gap on every side. ${filament.name} default is ${filament.clearance} mm.`}
                onChange={(v) => onChange({ clearance: v })}
              />
              {item.clearance !== null && (
                <button type="button" className="link-btn" onClick={() => onChange({ clearance: null })}>
                  Use the {filament.name} default ({filament.clearance} mm)
                </button>
              )}
              <div className="mini-label">Finger notch</div>
              <Segmented size="sm" label="Finger notch" value={item.notch} options={NOTCH_OPTIONS} onChange={(notch) => onChange({ notch })} />
              {item.notch !== 'none' && <Slider label="Notch radius" value={item.notchRadius} min={4} max={25} step={0.5} onChange={(v) => onChange({ notchRadius: v })} />}
              <div className="mini-label">Ledge (for lids that rest on a rim)</div>
              <Slider label="Ledge width" value={item.stepWidth} min={0} max={20} step={0.5} hint="0 turns the ledge off" onChange={(v) => onChange({ stepWidth: v, tilt: v > 0 ? 0 : item.tilt })} />
              {item.stepWidth > 0 && <Slider label="Ledge height" value={item.stepHeight} min={0.4} max={30} step={0.2} onChange={(v) => onChange({ stepHeight: v })} />}
              <div className="mini-label">Tilted floor (levels curved items)</div>
              <Slider label="Tilt" value={item.tilt} min={0} max={30} step={0.5} unit="°" onChange={(v) => onChange({ tilt: v, stepWidth: v > 0 ? 0 : item.stepWidth })} />
              {item.tilt > 0 && (
                <Segmented
                  size="sm"
                  label="Tilt direction"
                  value={item.tiltAxis}
                  options={[
                    { id: 'x', label: 'Rises to the right' },
                    { id: 'y', label: 'Rises to the front' },
                  ]}
                  onChange={(tiltAxis) => onChange({ tiltAxis })}
                />
              )}
            </div>
          </Collapse>
        </div>
      </Collapse>
    </article>
  );
}

export function ItemsTab({
  items,
  colours,
  filament,
  defaultDepth,
  overflow,
  onAdd,
  onChange,
  onRemove,
  onFill,
  onTestRing,
  onError,
}: {
  items: JigItem[];
  colours: string[];
  filament: FilamentProfile;
  defaultDepth: number;
  overflow: Record<string, number>;
  onAdd: (item: JigItem) => void;
  onChange: (id: string, patch: Partial<JigItem>) => void;
  onRemove: (id: string) => void;
  onFill: (id: string) => void;
  onTestRing: (id: string) => void;
  onError: (msg: string) => void;
}) {
  const [openId, setOpenId] = useState<string | null>(items[0]?.id ?? null);
  const [picker, setPicker] = useState(items.length === 0);
  const fileRef = useRef<HTMLInputElement>(null);

  const add = (item: JigItem) => {
    onAdd(item);
    setOpenId(item.id);
    setPicker(false);
  };

  const custom: Preset[] = [
    { name: 'Custom circle', shape: 'circle', diameter: 50, width: 50, depth: 50, cornerRadius: 0, height: 10 },
    { name: 'Custom rectangle', shape: 'rect', diameter: 50, width: 80, depth: 50, cornerRadius: 0, height: 10 },
    { name: 'Custom rounded', shape: 'rounded', diameter: 50, width: 80, depth: 50, cornerRadius: 6, height: 10 },
  ];

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const o = await importOutline(file);
      add(
        itemFromPreset({
          name: file.name.replace(/\.(svg|dxf)$/i, ''),
          shape: 'custom',
          diameter: Math.max(o.width, o.depth),
          width: o.width,
          depth: o.depth,
          cornerRadius: 0,
          height: 5,
          outline: o.outline,
        }),
      );
    } catch (e) {
      onError(`Could not read ${file.name}: ${(e as Error).message}`);
    }
  };

  return (
    <div className="tab-pane">
      <div className="pane-head">
        <h2>Items</h2>
        <button type="button" className={`btn primary sm${picker ? ' active' : ''}`} onClick={() => setPicker((p) => !p)}>
          <Icon.Plus width={16} height={16} /> Add item
        </button>
      </div>
      <Collapse open={picker}>
        <div className="picker">
          <div className="mini-label">Presets (measure yours to be sure)</div>
          <div className="preset-grid">
            {PRESETS.map((p, i) => (
              <button type="button" key={p.name} className="preset" onClick={() => add(itemFromPreset(p))}>
                <ShapeGlyph item={{ ...p, outline: undefined }} colour={colours[i % colours.length]} />
                <span>{p.name}</span>
              </button>
            ))}
          </div>
          <div className="mini-label">Your own</div>
          <div className="preset-grid">
            {custom.map((p, i) => (
              <button type="button" key={p.name} className="preset" onClick={() => add(itemFromPreset(p))}>
                <ShapeGlyph item={{ ...p, outline: undefined }} colour={colours[(i + 3) % colours.length]} />
                <span>{p.name}</span>
              </button>
            ))}
            <button type="button" className="preset import" onClick={() => fileRef.current?.click()}>
              <Icon.Shape width={22} height={22} />
              <span>Import SVG or DXF shape</span>
            </button>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept=".svg,.dxf,image/svg+xml"
            hidden
            onChange={(e) => {
              onFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </div>
      </Collapse>
      {items.length === 0 && !picker && <p className="empty">No items yet. Press Add item to start.</p>}
      <div className="item-list">
        {items.map((item, i) => (
          <ItemCard
            key={item.id}
            item={item}
            colour={colours[i % colours.length]}
            filament={filament}
            defaultDepth={defaultDepth}
            overflow={overflow[item.id] ?? 0}
            open={openId === item.id}
            onToggle={() => setOpenId((o) => (o === item.id ? null : item.id))}
            onChange={(patch) => onChange(item.id, patch)}
            onRemove={() => onRemove(item.id)}
            onDuplicate={() => add({ ...item, id: itemFromPreset(item).id, name: `${item.name} copy` })}
            onFill={() => onFill(item.id)}
            onTestRing={() => onTestRing(item.id)}
          />
        ))}
      </div>
    </div>
  );
}

export function JigTab({ settings, laser, onChange }: { settings: JigSettings; laser: LaserProfile; onChange: SettingsChange }) {
  const grid = laser.mountGrid;
  const half = grid ? grid.pitch / 2 : 10;
  return (
    <div className="tab-pane">
      <div className="pane-head">
        <h2>Jig</h2>
      </div>
      <Group title="Size">
        <Segmented
          label="Jig size"
          value={settings.plateMode}
          options={[
            { id: 'fit', label: 'Fit to items', title: 'Smallest jig around the pockets' },
            { id: 'max', label: 'Full size', title: 'Largest jig both machines allow' },
          ]}
          onChange={(plateMode) => onChange({ plateMode })}
        />
        <Slider label="Floor thickness" value={settings.floorThickness} min={0.6} max={10} step={0.2} hint="Solid plastic under the deepest pocket" onChange={(v) => onChange({ floorThickness: v })} />
        <Slider label="Pocket depth" value={settings.pocketDepth} min={1} max={60} step={0.5} hint="Items can set their own depth" onChange={(v) => onChange({ pocketDepth: v })} />
        <Slider label="Wall between pockets" value={settings.wall} min={1.2} max={20} step={0.2} onChange={(v) => onChange({ wall: v })} />
      </Group>
      <Group title="Labels">
        <Field label="Label text">
          <input value={settings.labelText} placeholder="e.g. TINS 60" maxLength={40} onChange={(e) => onChange({ labelText: e.target.value })} />
        </Field>
        {settings.labelText.trim() && <Slider label="Label size" value={settings.labelSize} min={3} max={20} step={0.5} onChange={(v) => onChange({ labelSize: v })} />}
        <Toggle label="Number each pocket" checked={settings.slotNumbers} onChange={(slotNumbers) => onChange({ slotNumbers })} />
        {(settings.slotNumbers || settings.labelText.trim()) && <Slider label="Text height" value={settings.textHeight} min={0.2} max={3} step={0.1} hint="How far the text stands up" onChange={(v) => onChange({ textHeight: v })} />}
      </Group>
      <Group title="Save filament" defaultOpen={settings.floorCutouts}>
        <Toggle label="Open the floor under pockets" hint="Cuts through the floor and leaves a ledge for the item to sit on" checked={settings.floorCutouts} onChange={(floorCutouts) => onChange({ floorCutouts })} />
        {settings.floorCutouts && <Slider label="Ledge left under item" value={settings.cutoutLedge} min={2} max={20} step={0.5} onChange={(v) => onChange({ cutoutLedge: v })} />}
      </Group>
      <Group title="Screw down" defaultOpen={settings.mountHoles}>
        {grid ? (
          <>
            <Toggle label={`${grid.thread} screw holes (${grid.pitch} mm grid)`} checked={settings.mountHoles} onChange={(mountHoles) => onChange({ mountHoles })} />
            {settings.mountHoles && (
              <>
                <Slider label="Head diameter" value={settings.screwHeadDiameter} min={5} max={14} step={0.1} onChange={(v) => onChange({ screwHeadDiameter: v })} />
                <Slider label="Shank hole" value={settings.screwHoleDiameter} min={2} max={8} step={0.1} onChange={(v) => onChange({ screwHoleDiameter: v })} />
                <Slider label="Under the head" value={settings.seatThickness} min={1} max={8} step={0.2} onChange={(v) => onChange({ seatThickness: v })} />
                <Slider label="Grid shift X" value={settings.gridShiftX} min={-half} max={half} step={0.1} onChange={(v) => onChange({ gridShiftX: v })} />
                <Slider label="Grid shift Y" value={settings.gridShiftY} min={-half} max={half} step={0.1} onChange={(v) => onChange({ gridShiftY: v })} />
                {grid.notes && <p className="hint">{grid.notes}</p>}
              </>
            )}
          </>
        ) : (
          <p className="hint">{laser.name} has no screw hole grid. Add one under Machine → Edit machines.</p>
        )}
      </Group>
    </div>
  );
}

const JIG_COLOURS = ['#e8eaee', '#2b2f36', '#f4d35e', '#ee6c4d', '#3d84f5', '#43aa8b', '#9b5de5', '#f15bb5'];

export function FinishTab({ settings, onChange }: { settings: JigSettings; onChange: SettingsChange }) {
  return (
    <div className="tab-pane">
      <div className="pane-head">
        <h2>Finish</h2>
      </div>
      <Group title="Outside edges">
        <Slider label="Corner radius" value={settings.cornerRadius} min={0} max={30} step={0.5} hint="Rounds the four vertical corners" onChange={(v) => onChange({ cornerRadius: v })} />
        <div className="mini-label">Top edge</div>
        <Segmented<EdgeStyle>
          label="Top edge"
          value={settings.edgeStyle}
          options={[
            { id: 'none', label: 'Sharp' },
            { id: 'chamfer', label: 'Chamfer' },
            { id: 'round', label: 'Rounded' },
          ]}
          onChange={(edgeStyle) => onChange({ edgeStyle })}
        />
        {settings.edgeStyle !== 'none' && <Slider label="Edge size" value={settings.edgeSize} min={0.2} max={5} step={0.1} onChange={(v) => onChange({ edgeSize: v })} />}
      </Group>
      <Group title="Pockets">
        <Slider label="Lead-in chamfer" value={settings.pocketChamfer} min={0} max={2} step={0.1} hint="Bevels each pocket's top edge so items drop in easily" onChange={(v) => onChange({ pocketChamfer: v })} />
      </Group>
      <Group title="Preview colour">
        <div className="swatches">
          {JIG_COLOURS.map((c) => (
            <button type="button" key={c} className={`swatch-btn${settings.colour === c ? ' on' : ''}`} style={{ background: c }} aria-label={`Colour ${c}`} onClick={() => onChange({ colour: c })} />
          ))}
          <label className="swatch-btn custom" title="Pick any colour">
            <input type="color" value={settings.colour} onChange={(e) => onChange({ colour: e.target.value })} />
          </label>
        </div>
      </Group>
    </div>
  );
}

function BrandOptions({ list }: { list: Array<{ id: string; name: string; brand?: string }> }) {
  const groups = new Map<string, typeof list>();
  for (const p of list) {
    const b = p.brand ?? 'Your own';
    groups.set(b, [...(groups.get(b) ?? []), p]);
  }
  return (
    <>
      {[...groups].map(([brand, ps]) => (
        <optgroup key={brand} label={brand}>
          {ps.map((p) => (
            <option key={p.id} value={p.id}>
              {p.brand && p.name.startsWith(p.brand + ' ') ? p.name.slice(p.brand.length + 1) : p.name}
            </option>
          ))}
        </optgroup>
      ))}
    </>
  );
}

export function MachineTab({ settings, profiles, onChange, onEdit }: { settings: JigSettings; profiles: Profiles; onChange: SettingsChange; onEdit: () => void }) {
  const laser = profiles.lasers.find((l) => l.id === settings.laserId) ?? profiles.lasers[0];
  const printer = profiles.printers.find((p) => p.id === settings.printerId) ?? profiles.printers[0];
  const filament = profiles.filaments.find((f) => f.id === settings.filamentId) ?? profiles.filaments[0];
  return (
    <div className="tab-pane">
      <div className="pane-head">
        <h2>Machine</h2>
        <button type="button" className="btn sm" onClick={onEdit}>
          <Icon.Settings width={16} height={16} /> Edit machines
        </button>
      </div>
      <div className="machine-card">
        <Field label="Laser">
          <select value={settings.laserId} onChange={(e) => onChange({ laserId: e.target.value })}>
            <BrandOptions list={profiles.lasers} />
          </select>
        </Field>
        <p className="spec">
          {laser.bedWidth} × {laser.bedDepth} mm work area · {laser.maxHeight} mm tall · {laser.margin} mm margin
          {laser.mountGrid ? ` · ${laser.mountGrid.thread} holes every ${laser.mountGrid.pitch} mm` : ''}
        </p>
      </div>
      <div className="machine-card">
        <Field label="3D printer">
          <select value={settings.printerId} onChange={(e) => onChange({ printerId: e.target.value })}>
            <BrandOptions list={profiles.printers} />
          </select>
        </Field>
        <p className="spec">
          {printer.plateWidth} × {printer.plateDepth} × {printer.maxHeight} mm build volume
        </p>
      </div>
      <div className="machine-card">
        <Field label="Filament">
          <select value={settings.filamentId} onChange={(e) => onChange({ filamentId: e.target.value })}>
            {profiles.filaments.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </Field>
        <p className="spec">{filament.clearance} mm clearance around each item</p>
      </div>
    </div>
  );
}
