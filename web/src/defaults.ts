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
    },
    items: [itemFromPreset(PRESETS[0], 4)],
  };
}
