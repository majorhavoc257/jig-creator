import data from './defaults.json';
import type { JigItem, JigProject, JigSettings, Profiles } from './types';

export type Preset = Pick<JigItem, 'name' | 'shape' | 'diameter' | 'width' | 'depth' | 'cornerRadius' | 'height'> & Partial<JigItem>;

export const DEFAULT_PROFILES = data.profiles as Profiles;
export const PRESETS = data.presets as Preset[];

let counter = 0;
export function newId(): string {
  counter += 1;
  return `${Date.now().toString(36)}-${counter.toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
}

const ITEM_DEFAULTS: Omit<JigItem, 'id' | 'name' | 'shape' | 'diameter' | 'width' | 'depth' | 'cornerRadius' | 'height'> = {
  quantity: 1,
  clearance: null,
  pocketDepth: null,
  notch: 'none',
  notchRadius: 9,
  stepWidth: 0,
  stepHeight: 2,
  tilt: 0,
  tiltAxis: 'y',
};

export function itemFromPreset(preset: Preset, quantity = 1): JigItem {
  return { ...ITEM_DEFAULTS, ...preset, id: newId(), quantity };
}

export const DEFAULT_SETTINGS: JigSettings = {
  laserId: 'xtool-f1-ultra',
  printerId: 'bambu-p2s',
  filamentId: 'pla',
  floorThickness: 2,
  pocketDepth: 5,
  wall: 4,
  plateMode: 'fit',
  cornerRadius: 4,
  edgeStyle: 'chamfer',
  edgeSize: 1,
  pocketChamfer: 0.6,
  floorCutouts: false,
  cutoutLedge: 5,
  mountHoles: false,
  gridShiftX: 0,
  gridShiftY: 0,
  screwHoleDiameter: 4.5,
  screwHeadDiameter: 8.5,
  seatThickness: 3,
  labelText: '',
  labelSize: 6,
  slotNumbers: false,
  textHeight: 0.6,
  colour: '#e8eaee',
};

export function defaultProject(): JigProject {
  return {
    version: 1,
    name: 'Untitled jig',
    settings: { ...DEFAULT_SETTINGS },
    items: [itemFromPreset(PRESETS[0], 4)],
    manual: null,
  };
}

/** Fills in fields added in later versions so older saved jigs still open. */
export function upgradeProject(p: JigProject): JigProject {
  return {
    ...p,
    settings: { ...DEFAULT_SETTINGS, ...p.settings },
    items: (p.items ?? []).map((it) => ({ ...ITEM_DEFAULTS, ...it })),
    manual: p.manual ?? null,
  };
}
