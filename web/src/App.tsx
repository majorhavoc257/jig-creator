import { useCallback, useEffect, useMemo, useState } from 'react';
import { deleteProject, getProject, listProjects, loadProfiles, saveProfiles, saveProject, type ProjectSummary } from './api';
import { DEFAULT_PROFILES, defaultProject, upgradeProject } from './defaults';
import { download, exportJig3mf, exportJigStl, exportTestRingStl, holeGridSvg, placementSvg, safeName } from './exporters';
import { buildOptionsFrom } from './geometry';
import { ITEM_COLOURS, Jig3D, type Theme, type ViewMode } from './Jig3D';
import { computeLayout, maxQuantity } from './layout';
import { Library } from './Library';
import { FinishTab, ItemsTab, JigTab, MachineTab } from './Panel';
import { ProfileEditor } from './ProfileEditor';
import type { JigItem, JigProject, JigSettings, Profiles } from './types';
import { Icon } from './ui/icons';
import { Menu } from './ui/Menu';

const STORAGE_KEY = 'jig-creator:current';
const THEME_KEY = 'jig-creator:theme';

type ThemePref = 'system' | 'light' | 'dark';
type Tab = 'items' | 'jig' | 'finish' | 'machine';
interface Toast {
  id: number;
  text: string;
  tone: 'ok' | 'error' | 'info';
}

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

function useTheme(): [Theme, ThemePref, (t: ThemePref) => void] {
  const [pref, setPref] = useState<ThemePref>(() => (localStorage.getItem(THEME_KEY) as ThemePref) || 'system');
  const [system, setSystem] = useState<Theme>(() => (window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark'));
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: light)');
    if (!mq) return;
    const on = () => setSystem(mq.matches ? 'light' : 'dark');
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  const theme = pref === 'system' ? system : pref;
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem(THEME_KEY, pref);
  }, [theme, pref]);
  return [theme, pref, setPref];
}

const TABS: Array<{ id: Tab; label: string; icon: (p: { width?: number; height?: number }) => JSX.Element }> = [
  { id: 'items', label: 'Items', icon: Icon.Items },
  { id: 'jig', label: 'Jig', icon: Icon.Layers },
  { id: 'finish', label: 'Finish', icon: Icon.Brush },
  { id: 'machine', label: 'Machine', icon: Icon.Printer },
];

export default function App() {
  const initial = useMemo(loadLocal, []);
  const [project, setProject] = useState<JigProject>(initial.project);
  const [projectId, setProjectId] = useState<string | null>(initial.id);
  const [profiles, setProfiles] = useState<Profiles>(DEFAULT_PROFILES);
  const [view, setView] = useState<ViewMode>('3d');
  const [frameKey, setFrameKey] = useState(0);
  const [showItems, setShowItems] = useState(true);
  const [arrange, setArrange] = useState(false);
  const [tab, setTab] = useState<Tab>('items');
  const [library, setLibrary] = useState<ProjectSummary[] | null>(null);
  const [editProfiles, setEditProfiles] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [notesOpen, setNotesOpen] = useState(true);
  const [theme, themePref, setThemePref] = useTheme();

  const toast = useCallback((text: string, tone: Toast['tone'] = 'ok') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-3), { id, text, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3800);
  }, []);

  useEffect(() => {
    loadProfiles().then(setProfiles);
  }, []);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ id: projectId, project }));
  }, [project, projectId]);

  const layout = useMemo(() => computeLayout(project, profiles), [project, profiles]);
  const { settings } = project;
  const laser = profiles.lasers.find((l) => l.id === settings.laserId) ?? profiles.lasers[0];
  const printer = profiles.printers.find((p) => p.id === settings.printerId) ?? profiles.printers[0];
  const filament = profiles.filaments.find((f) => f.id === settings.filamentId) ?? profiles.filaments[0];

  const build = useMemo(
    () => buildOptionsFrom(settings),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [settings.floorThickness, settings.screwHoleDiameter, settings.screwHeadDiameter, settings.seatThickness, settings.edgeStyle, settings.floorCutouts, settings.cutoutLedge, settings.textHeight],
  );
  const gridShift = useMemo<[number, number]>(() => [settings.gridShiftX, settings.gridShiftY], [settings.gridShiftX, settings.gridShiftY]);

  const updateSettings = (patch: Partial<JigSettings>) => setProject((p) => ({ ...p, settings: { ...p.settings, ...patch } }));
  const updateItem = (id: string, patch: Partial<JigItem>) => setProject((p) => ({ ...p, items: p.items.map((it) => (it.id === id ? { ...it, ...patch } : it)) }));

  const fillItem = (id: string) => {
    const n = maxQuantity(project, profiles, id);
    updateItem(id, { quantity: Math.max(1, n) });
    toast(n > 0 ? `${n} fit on this jig.` : 'No room for this item.', n > 0 ? 'ok' : 'error');
  };

  const testRing = (id: string) => {
    const item = project.items.find((it) => it.id === id);
    if (!item) return;
    const one = computeLayout({ ...project, manual: null, settings: { ...settings, mountHoles: false, labelText: '', slotNumbers: false }, items: [{ ...item, quantity: 1 }] }, profiles);
    const p = one.placements[0];
    if (!p) return toast('That item is too big for the jig.', 'error');
    exportTestRingStl(p, item.name);
    toast('Test ring downloaded. Print it and try your item in it.');
  };

  /** Turns the current auto layout into editable positions. */
  const manualFromLayout = () => Object.fromEntries(layout.placements.map((pl) => [pl.key, { x: pl.cx + layout.offsetX, y: pl.cy + layout.offsetY, rotated: pl.rotated }]));
  const movePocket = (key: string, x: number, y: number) =>
    setProject((p) => {
      const positions = { ...(p.manual?.positions ?? manualFromLayout()) };
      positions[key] = { ...(positions[key] ?? { rotated: false }), x, y };
      return { ...p, manual: { positions } };
    });
  const rotatePocket = (key: string) =>
    setProject((p) => {
      const positions = { ...(p.manual?.positions ?? manualFromLayout()) };
      const cur = positions[key];
      if (!cur) return p;
      positions[key] = { ...cur, rotated: !cur.rotated };
      return { ...p, manual: { positions } };
    });
  const autoArrange = () => {
    setProject((p) => ({ ...p, manual: null }));
    toast('Pockets arranged automatically.', 'info');
  };

  const saveAs = useCallback(
    async (mode: 'save' | 'copy' | 'template' = 'save') => {
      const fresh = (prefix = '') => `${prefix}${safeName(project.name)}-${Math.random().toString(36).slice(2, 6)}`;
      const id = mode === 'save' && projectId ? projectId : fresh(mode === 'template' ? 'tpl-' : '');
      const body: JigProject = mode === 'template' ? { ...project, template: true } : project;
      try {
        await saveProject(id, body);
        // A template is a separate file; keep editing the current jig.
        if (mode !== 'template') setProjectId(id);
        toast(mode === 'template' ? `Saved “${project.name}” as a template.` : mode === 'copy' ? 'Saved a copy. You are now editing the copy.' : 'Saved to your server.');
      } catch (e) {
        toast(`Save failed: ${(e as Error).message}`, 'error');
      }
    },
    [project, projectId, toast],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        saveAs();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [saveAs]);

  const openLibrary = async () => {
    try {
      setLibrary(await listProjects());
    } catch (e) {
      toast(`Could not load the library: ${(e as Error).message}`, 'error');
    }
  };

  const openProject = async (id: string, mode: 'open' | 'template' | 'copy' = 'open') => {
    try {
      const p = upgradeProject(await getProject(id));
      if (mode === 'open') {
        setProject(p);
        setProjectId(id);
      } else {
        setProject({ ...p, template: undefined, name: mode === 'copy' ? `${p.name} copy` : p.name });
        setProjectId(null);
      }
      setLibrary(null);
      toast(mode === 'template' ? `New jig from “${p.name}”.` : mode === 'copy' ? 'Duplicated. Save to keep the copy.' : `Opened “${p.name}”.`, 'info');
    } catch (e) {
      toast(`Could not open: ${(e as Error).message}`, 'error');
    }
  };

  const importFile = async (file: File) => {
    try {
      const p = JSON.parse(await file.text());
      if (p?.version !== 1 || !Array.isArray(p.items)) throw new Error('not a Jig Creator project file');
      setProject(upgradeProject(p));
      setProjectId(null);
      setLibrary(null);
      toast(`Imported “${p.name}”.`, 'info');
    } catch (e) {
      toast(`Could not import: ${(e as Error).message}`, 'error');
    }
  };

  const meta = () => ({
    title: project.name,
    description: `${layout.plateWidth} x ${layout.plateDepth} x ${layout.height} mm laser jig for ${laser.name}. Print flat in ${filament.name}, 0.2 mm layers, 3 walls, 15% infill, no supports.`,
  });

  const placed = layout.placements.length;
  const textOn = settings.slotNumbers || !!settings.labelText.trim();
  const totalHeight = layout.height + (textOn && layout.texts.length ? settings.textHeight : 0);

  const ThemeIcon = themePref === 'system' ? Icon.Monitor : themePref === 'light' ? Icon.Sun : Icon.Moon;
  const nextTheme: Record<ThemePref, ThemePref> = { system: 'light', light: 'dark', dark: 'system' };

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <img src="/icon.svg" alt="" width={30} height={30} />
          <span className="brand-name">Jig Creator</span>
        </div>
        <input className="project-name" value={project.name} onChange={(e) => setProject((p) => ({ ...p, name: e.target.value }))} aria-label="Jig name" />
        {project.template && <span className="badge">Template</span>}
        <div className="spacer" />
        <button
          type="button"
          className="btn ghost"
          onClick={() => {
            setProject(defaultProject());
            setProjectId(null);
            toast('Started a new jig.', 'info');
          }}
        >
          <Icon.File width={17} height={17} />
          <span className="btn-text">New</span>
        </button>
        <button type="button" className="btn ghost" onClick={openLibrary}>
          <Icon.Folder width={17} height={17} />
          <span className="btn-text">Library</span>
        </button>
        <Menu
          label="Save"
          icon={<Icon.Save width={17} height={17} />}
          items={[
            { label: 'Save', hint: 'Ctrl+S, to your server', icon: <Icon.Save />, onClick: () => saveAs() },
            { label: 'Save a copy', hint: 'Keeps this one as it was', icon: <Icon.Copy />, onClick: () => saveAs('copy') },
            { label: 'Save as template', hint: 'Start new jigs from it later', icon: <Icon.Template />, onClick: () => saveAs('template') },
            { label: 'Download project file', hint: '.json backup', icon: <Icon.Download />, onClick: () => download(`${safeName(project.name)}.json`, JSON.stringify(project, null, 2), 'application/json') },
          ]}
        />
        <Menu
          label="Export"
          primary
          icon={<Icon.Download width={17} height={17} />}
          items={[
            { label: '3MF for Bambu Studio', hint: 'Named, centred on the plate', icon: <Icon.Box />, disabled: !placed, onClick: () => exportJig3mf(layout, build, meta(), { w: printer.plateWidth, d: printer.plateDepth }) },
            { label: 'STL', hint: 'Any slicer', icon: <Icon.Box />, disabled: !placed, onClick: () => exportJigStl(layout, build, project.name) },
            {
              label: 'Placement SVG',
              hint: 'Line up artwork in xTool Creative Space',
              icon: <Icon.Top />,
              disabled: !placed,
              onClick: () => download(`${safeName(project.name)}-placement.svg`, placementSvg(layout, laser, project.items), 'image/svg+xml'),
            },
            ...(laser.mountGrid
              ? [
                  {
                    label: 'Hole grid SVG',
                    hint: 'Frame it on paper to check the screw grid',
                    icon: <Icon.Fill />,
                    onClick: () => download(`${safeName(laser.name)}-hole-grid.svg`, holeGridSvg(laser, settings.gridShiftX, settings.gridShiftY), 'image/svg+xml'),
                  },
                ]
              : []),
          ]}
        />
        <button type="button" className="icon-btn theme-btn" title={`Theme: ${themePref}. Click for ${nextTheme[themePref]}.`} onClick={() => setThemePref(nextTheme[themePref])}>
          <ThemeIcon key={themePref} className="spin-in" />
        </button>
      </header>

      <aside className="sidebar">
        <nav className="tabs" role="tablist">
          {TABS.map((t) => (
            <button type="button" role="tab" key={t.id} aria-selected={tab === t.id} className={tab === t.id ? 'on' : ''} onClick={() => setTab(t.id)}>
              <t.icon width={20} height={20} />
              <span>{t.label}</span>
              {t.id === 'items' && project.items.length > 0 && <i className="count">{project.items.length}</i>}
            </button>
          ))}
          <span className="tab-ink" style={{ ['--i' as string]: TABS.findIndex((t) => t.id === tab) }} aria-hidden />
        </nav>
        <div className="pane-scroll" key={tab}>
          {tab === 'items' && (
            <ItemsTab
              items={project.items}
              colours={ITEM_COLOURS}
              filament={filament}
              defaultDepth={settings.pocketDepth}
              overflow={layout.overflow}
              onAdd={(item) => setProject((p) => ({ ...p, items: [...p.items, item] }))}
              onChange={updateItem}
              onRemove={(id) => setProject((p) => ({ ...p, items: p.items.filter((it) => it.id !== id) }))}
              onFill={fillItem}
              onTestRing={testRing}
              onError={(m) => toast(m, 'error')}
            />
          )}
          {tab === 'jig' && <JigTab settings={settings} laser={laser} onChange={updateSettings} />}
          {tab === 'finish' && <FinishTab settings={settings} onChange={updateSettings} />}
          {tab === 'machine' && <MachineTab settings={settings} profiles={profiles} onChange={updateSettings} onEdit={() => setEditProfiles(true)} />}
        </div>
      </aside>

      <main className="viewport">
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
            frameKey={frameKey}
            theme={theme}
            jigColour={settings.colour}
            arrange={arrange}
            onMove={movePocket}
            onRotate={rotatePocket}
          />
        </div>

        <div className="float-bar top-left">
          <div className="segmented md glass" style={{ ['--n' as string]: 2, ['--i' as string]: view === '3d' ? 0 : 1 }}>
            <span className="seg-thumb" aria-hidden />
            <button type="button" className={view === '3d' ? 'on' : ''} onClick={() => setView('3d')}>
              <Icon.Box width={16} height={16} /> 3D
            </button>
            <button type="button" className={view === 'top' ? 'on' : ''} onClick={() => setView('top')}>
              <Icon.Top width={16} height={16} /> Top
            </button>
          </div>
          <button type="button" className="icon-btn glass" title="Re-centre the view" onClick={() => setFrameKey((k) => k + 1)}>
            <Icon.Rotate />
          </button>
          <button type="button" className={`icon-btn glass${showItems ? ' on' : ''}`} title={showItems ? 'Hide items' : 'Show items'} onClick={() => setShowItems((s) => !s)}>
            <Icon.Eye />
          </button>
        </div>

        <div className="float-bar top-right">
          <button
            type="button"
            className={`btn glass${arrange ? ' active' : ''}`}
            title="Drag pockets to move them. Double-click a pocket to turn it."
            onClick={() => {
              setArrange((a) => !a);
              if (!arrange) setView('top');
            }}
          >
            <Icon.Move width={16} height={16} /> {arrange ? 'Done moving' : 'Move pockets'}
          </button>
          {project.manual && (
            <button type="button" className="btn glass" title="Let the app arrange the pockets again" onClick={autoArrange}>
              <Icon.Wand width={16} height={16} /> Auto-arrange
            </button>
          )}
        </div>
        {arrange && <div className="arrange-tip">Drag a pocket to move it. Double-click to turn it 90°. Positions stay put until you press Auto-arrange.</div>}

        <div className="legend glass">
          <span><i className="dash area" /> {laser.name} work area</span>
          <span><i className="dash print" /> {printer.name} print limit</span>
        </div>

        <footer className="stats glass">
          <div className="stat">
            <small>Jig size</small>
            <b>
              {layout.plateWidth.toFixed(1)} × {layout.plateDepth.toFixed(1)} × {totalHeight.toFixed(1)} mm
            </b>
          </div>
          <div className="stat">
            <small>Pockets</small>
            <b>{placed}</b>
          </div>
          <div className="stat">
            <small>Layout</small>
            <b className={layout.strategy === 'manual' ? '' : 'cap'}>{layout.strategy === 'manual' ? 'Moved by you' : layout.strategy}</b>
          </div>
          <div className="stat">
            <small>On the bed at</small>
            <b>
              {layout.offsetX.toFixed(1)}, {layout.offsetY.toFixed(1)} mm
            </b>
          </div>
          {layout.screwLength !== null && (
            <div className="stat">
              <small>Screws</small>
              <b>
                {layout.mountHoles.length} × {laser.mountGrid?.thread ?? 'M4'} × {layout.screwLength} mm
              </b>
            </div>
          )}
        </footer>

        {layout.warnings.length > 0 && (
          <div className={`warnings${notesOpen ? ' open' : ''}`}>
            <button type="button" className="warn-pill glass" onClick={() => setNotesOpen((o) => !o)} aria-expanded={notesOpen}>
              <Icon.Alert width={15} height={15} /> {layout.warnings.length} {layout.warnings.length === 1 ? 'thing' : 'things'} to check
              <Icon.Chevron className="chev" width={15} height={15} />
            </button>
            {notesOpen && (
              <ul>
                {layout.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </main>

      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.tone}`}>
            {t.tone === 'error' ? <Icon.Alert width={16} height={16} /> : <Icon.Check width={16} height={16} />}
            {t.text}
          </div>
        ))}
      </div>

      {library && (
        <Library
          entries={library}
          currentId={projectId}
          onClose={() => setLibrary(null)}
          onOpen={(id) => openProject(id)}
          onUseTemplate={(id) => openProject(id, 'template')}
          onDuplicate={(id) => openProject(id, 'copy')}
          onDelete={async (id) => {
            await deleteProject(id);
            if (id === projectId) setProjectId(null);
            setLibrary(await listProjects());
            toast('Deleted.', 'info');
          }}
          onImportFile={importFile}
        />
      )}
      {editProfiles && (
        <ProfileEditor
          profiles={profiles}
          onClose={() => setEditProfiles(false)}
          onSave={async (p) => {
            try {
              await saveProfiles(p);
              setProfiles(p);
              toast('Machines saved.');
            } catch (e) {
              toast(`Could not save machines: ${(e as Error).message}`, 'error');
              throw e;
            }
          }}
        />
      )}
    </div>
  );
}
