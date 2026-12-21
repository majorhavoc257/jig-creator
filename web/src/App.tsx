import { useCallback, useEffect, useMemo, useState } from 'react';
import { deleteProject, getProject, listProjects, loadProfiles, saveProject, type ProjectSummary } from './api';
import { DEFAULT_PROFILES, defaultProject, upgradeProject } from './defaults';
import { download, exportJigStl, exportTestRingStl, holeGridSvg, placementSvg, safeName } from './exporters';
import type { JigBuildOptions } from './geometry';
import { ITEM_COLOURS, Jig3D, type ViewMode } from './Jig3D';
import { computeLayout, itemClearance, maxQuantity, pocketSize } from './layout';
import { ItemsPanel, MountPanel, SettingsPanel } from './Panel';
import type { JigItem, JigProject, JigSettings, Placement, Profiles } from './types';

const STORAGE_KEY = 'jig-creator:current';

function loadLocal(): { id: string | null; project: JigProject } {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.project?.version === 1) return { id: parsed.id ?? null, project: upgradeProject(parsed.project) };
    }
  } catch {
    /* ignore broken local state */
  }
  return { id: null, project: defaultProject() };
}

export default function App() {
  const initial = useMemo(loadLocal, []);
  const [project, setProject] = useState<JigProject>(initial.project);
  const [projectId, setProjectId] = useState<string | null>(initial.id);
  const [profiles, setProfiles] = useState<Profiles>(DEFAULT_PROFILES);
  const [view, setView] = useState<ViewMode>('3d');
  const [showItems, setShowItems] = useState(true);
  const [library, setLibrary] = useState<ProjectSummary[] | null>(null);
  const [status, setStatus] = useState<string>('');

  useEffect(() => {
    loadProfiles().then(setProfiles);
  }, []);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ id: projectId, project }));
  }, [project, projectId]);

  useEffect(() => {
    if (!status) return;
    const t = setTimeout(() => setStatus(''), 4000);
    return () => clearTimeout(t);
  }, [status]);

  const layout = useMemo(() => computeLayout(project, profiles), [project, profiles]);
  const { settings } = project;
  const laser = profiles.lasers.find((l) => l.id === settings.laserId) ?? profiles.lasers[0];
  const printer = profiles.printers.find((p) => p.id === settings.printerId) ?? profiles.printers[0];
  const filament = profiles.filaments.find((f) => f.id === settings.filamentId) ?? profiles.filaments[0];

  const build: JigBuildOptions = useMemo(
    () => ({
      floorThickness: settings.floorThickness,
      pocketDepth: settings.pocketDepth,
      screwHoleDiameter: settings.screwHoleDiameter,
      screwHeadDiameter: settings.screwHeadDiameter,
      seatThickness: settings.seatThickness,
    }),
    [settings.floorThickness, settings.pocketDepth, settings.screwHoleDiameter, settings.screwHeadDiameter, settings.seatThickness],
  );
  const gridShift = useMemo<[number, number]>(() => [settings.gridShiftX, settings.gridShiftY], [settings.gridShiftX, settings.gridShiftY]);

  const updateSettings = (patch: Partial<JigSettings>) => setProject((p) => ({ ...p, settings: { ...p.settings, ...patch } }));
  const updateItem = (id: string, patch: Partial<JigItem>) =>
    setProject((p) => ({ ...p, items: p.items.map((it) => (it.id === id ? { ...it, ...patch } : it)) }));

  const fillItem = (id: string) => {
    const n = maxQuantity(project, profiles, id);
    updateItem(id, { quantity: Math.max(1, n) });
    setStatus(n > 0 ? `Fits ${n}.` : 'No room for this item.');
  };

  const testRing = (id: string) => {
    const item = project.items.find((it) => it.id === id);
    if (!item) return;
    const clearance = itemClearance(item, filament.clearance);
    const { w, d } = pocketSize(item, clearance);
    const radius = item.shape === 'rounded' ? Math.min(item.cornerRadius, item.width / 2, item.depth / 2) : 0;
    const p: Placement = {
      itemId: item.id,
      copy: 0,
      shape: item.shape,
      cx: 0,
      cy: 0,
      pocketW: w,
      pocketD: d,
      itemW: item.shape === 'circle' ? item.diameter : item.width,
      itemD: item.shape === 'circle' ? item.diameter : item.depth,
      itemCornerRadius: radius,
      pocketCornerRadius: item.shape === 'rounded' ? radius + clearance : 0,
      rotated: false,
      height: item.height,
    };
    exportTestRingStl(p, item.name);
  };

  const save = useCallback(async () => {
    const id = projectId ?? `${safeName(project.name)}-${Math.random().toString(36).slice(2, 6)}`;
    try {
      await saveProject(id, project);
      setProjectId(id);
      setStatus('Saved to the server.');
    } catch (e) {
      setStatus(`Save failed: ${(e as Error).message}`);
    }
  }, [project, projectId]);

  const openLibrary = async () => {
    try {
      setLibrary(await listProjects());
    } catch (e) {
      setStatus(`Could not load the library: ${(e as Error).message}`);
    }
  };

  const openProject = async (id: string) => {
    try {
      setProject(upgradeProject(await getProject(id)));
      setProjectId(id);
      setLibrary(null);
    } catch (e) {
      setStatus(`Could not open: ${(e as Error).message}`);
    }
  };

  const removeProject = async (id: string) => {
    await deleteProject(id);
    if (id === projectId) setProjectId(null);
    setLibrary(await listProjects());
  };

  const newProject = () => {
    setProject(defaultProject());
    setProjectId(null);
  };

  const totalHeight = settings.floorThickness + settings.pocketDepth;
  const placed = layout.placements.length;

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <img src="/icon.svg" alt="" width={28} height={28} />
          <div>
            <h1>Jig Creator</h1>
            <input className="project-name" value={project.name} onChange={(e) => setProject((p) => ({ ...p, name: e.target.value }))} aria-label="Jig name" />
          </div>
        </div>
        <div className="row-buttons">
          <button onClick={newProject}>New</button>
          <button onClick={openLibrary}>Open</button>
          <button className="primary" onClick={save}>
            Save
          </button>
        </div>
        <SettingsPanel settings={settings} profiles={profiles} onChange={updateSettings} />
        {laser.mountGrid && <MountPanel settings={settings} grid={laser.mountGrid} onChange={updateSettings} />}
        <ItemsPanel
          items={project.items}
          colours={ITEM_COLOURS}
          filament={filament}
          overflow={layout.overflow}
          onAdd={(item) => setProject((p) => ({ ...p, items: [...p.items, item] }))}
          onChange={updateItem}
          onRemove={(id) => setProject((p) => ({ ...p, items: p.items.filter((it) => it.id !== id) }))}
          onFill={fillItem}
          onTestRing={testRing}
        />
      </aside>

      <main className="viewport">
        <div className="toolbar">
          <div className="segmented">
            <button className={view === '3d' ? 'on' : ''} onClick={() => setView('3d')}>
              3D
            </button>
            <button className={view === 'top' ? 'on' : ''} onClick={() => setView('top')}>
              Top
            </button>
          </div>
          <label className="check">
            <input type="checkbox" checked={showItems} onChange={(e) => setShowItems(e.target.checked)} /> Show items
          </label>
          <div className="spacer" />
          <button className="primary" disabled={!placed} onClick={() => exportJigStl(layout, build, project.name)}>
            Export STL
          </button>
          <button disabled={!placed} onClick={() => download(`${safeName(project.name)}-placement.svg`, placementSvg(layout, laser, project.items), 'image/svg+xml')}>
            Placement SVG
          </button>
          {laser.mountGrid && (
            <button
              title="Engrave or frame this on paper to check the screw hole grid lines up with your bed"
              onClick={() => download(`${safeName(laser.name)}-hole-grid.svg`, holeGridSvg(laser, settings.gridShiftX, settings.gridShiftY), 'image/svg+xml')}
            >
              Hole grid SVG
            </button>
          )}
          <button onClick={() => download(`${safeName(project.name)}.json`, JSON.stringify(project, null, 2), 'application/json')}>Project file</button>
        </div>

        <div className="canvas-wrap">
          <Jig3D
            layout={layout}
            laser={laser}
            printer={printer}
            items={project.items}
            build={build}
            gridShift={gridShift}
            showItems={showItems}
            view={view}
          />
          <div className="legend">
            <span><i className="dash blue" /> {laser.name} work area and margin</span>
            <span><i className="dash green" /> {printer.name} print limit</span>
          </div>
        </div>

        <footer className="stats">
          <span>
            Jig <b>{layout.plateWidth.toFixed(1)} x {layout.plateDepth.toFixed(1)} x {totalHeight.toFixed(1)} mm</b>
          </span>
          <span>
            Max <b>{layout.maxWidth} x {layout.maxDepth} mm</b>
          </span>
          <span>
            Pockets <b>{placed}</b>
          </span>
          <span>
            Layout <b>{layout.strategy}</b>
          </span>
          <span>
            On bed at <b>{layout.offsetX.toFixed(1)}, {layout.offsetY.toFixed(1)} mm</b>
          </span>
          {layout.screwLength !== null && (
            <span>
              Screws <b>{layout.mountHoles.length} x {laser.mountGrid?.thread ?? 'M4'} x {layout.screwLength} mm</b>
            </span>
          )}
          {status && <span className="status">{status}</span>}
        </footer>
        {layout.warnings.length > 0 && (
          <ul className="warnings">
            {layout.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        )}
      </main>

      {library && (
        <div className="modal-backdrop" onClick={() => setLibrary(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <header>
              <h2>Saved jigs</h2>
              <button className="icon" onClick={() => setLibrary(null)}>
                ×
              </button>
            </header>
            {library.length === 0 && <p className="muted">Nothing saved yet.</p>}
            <ul className="library">
              {library.map((p) => (
                <li key={p.id}>
                  <button className="link" onClick={() => openProject(p.id)}>
                    {p.name}
                  </button>
                  <span className="muted">{new Date(p.updatedAt).toLocaleString()}</span>
                  <button className="icon" title="Delete" onClick={() => removeProject(p.id)}>
                    ×
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
