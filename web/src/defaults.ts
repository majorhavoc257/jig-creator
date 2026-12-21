import data from './defaults.json';
import type { JigItem, JigProject, Profiles } from './types';

export type Preset = Omit<JigItem, 'id' | 'quantity' | 'clearance'>;

export const DEFAULT_PROFILES = data.profiles as Profiles;
export const PRESETS = data.presets as Preset[];

let counter = 0;
export function newId(): string {
  counter += 1;
  return `${Date.now().toString(36)}-${counter.toString(36)}`;
}

export function itemFromPreset(preset: Preset, quantity = 1): JigItem {
  return { ...preset, id: newId(), quantity, clearance: null };
}

export function defaultProject(): JigProject {
  return {
    version: 1,
    name: 'Untitled jig',
    settings: {
      laserId: 'xtool-f1-ultra',
      printerId: 'bambu-p2s',
      filamentId: 'pla',
      floorThickness: 2,
      pocketDepth: 5,
      wall: 4,
      plateMode: 'fit',
      mountHoles: false,
      gridShiftX: 0,
      gridShiftY: 0,
      screwHoleDiameter: 4.5,
      screwHeadDiameter: 8.5,
      seatThickness: 3,
    },
    items: [itemFromPreset(PRESETS[0], 4)],
  };
}

/** Fills in settings added in later versions so older saved jigs still open. */
export function upgradeProject(p: JigProject): JigProject {
  return { ...p, settings: { ...defaultProject().settings, ...p.settings } };
}
