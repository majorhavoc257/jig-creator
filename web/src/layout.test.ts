import { describe, expect, it } from 'vitest';
import { DEFAULT_PROFILES, defaultProject, itemFromPreset, PRESETS } from './defaults';
import { computeLayout, maxQuantity } from './layout';
import type { JigProject, Placement } from './types';

const profiles = DEFAULT_PROFILES;

function project(items: JigProject['items'], plateMode: 'fit' | 'max' = 'fit'): JigProject {
  const p = defaultProject();
  return { ...p, settings: { ...p.settings, plateMode }, items };
}

function overlaps(a: Placement, b: Placement, gap: number): boolean {
  return (
    Math.abs(a.cx - b.cx) < (a.pocketW + b.pocketW) / 2 + gap - 1e-6 &&
    Math.abs(a.cy - b.cy) < (a.pocketD + b.pocketD) / 2 + gap - 1e-6
  );
}

function circlesOverlap(a: Placement, b: Placement, gap: number): boolean {
  return Math.hypot(a.cx - b.cx, a.cy - b.cy) < (a.pocketW + b.pocketW) / 2 + gap - 1e-6;
}

function assertValid(p: JigProject) {
  const layout = computeLayout(p, profiles);
  const wall = p.settings.wall;
  expect(layout.plateWidth).toBeLessThanOrEqual(layout.maxWidth + 1e-6);
  expect(layout.plateDepth).toBeLessThanOrEqual(layout.maxDepth + 1e-6);
  for (const pl of layout.placements) {
    expect(pl.cx - pl.pocketW / 2).toBeGreaterThanOrEqual(wall - 1e-6);
    expect(pl.cy - pl.pocketD / 2).toBeGreaterThanOrEqual(wall - 1e-6);
    expect(pl.cx + pl.pocketW / 2).toBeLessThanOrEqual(layout.plateWidth - wall + 1e-6);
    expect(pl.cy + pl.pocketD / 2).toBeLessThanOrEqual(layout.plateDepth - wall + 1e-6);
  }
  const ps = layout.placements;
  for (let i = 0; i < ps.length; i++)
    for (let j = i + 1; j < ps.length; j++) {
      const both = ps[i].shape === 'circle' && ps[j].shape === 'circle';
      expect(both ? circlesOverlap(ps[i], ps[j], wall) : overlaps(ps[i], ps[j], wall)).toBe(false);
    }
  return layout;
}

describe('computeLayout', () => {
  it('pockets a 60 mm tin at 60.6 mm with PLA clearance', () => {
    const layout = assertValid(project([itemFromPreset(PRESETS[0], 1)]));
    expect(layout.placements[0].pocketW).toBeCloseTo(60.6);
    expect(layout.plateWidth).toBeCloseTo(68.6);
  });

  it('fits nine 60 mm tins on the F1 Ultra in a 3 x 3 grid', () => {
    const tin = itemFromPreset(PRESETS[0], 9);
    const layout = assertValid(project([tin]));
    expect(layout.placements).toHaveLength(9);
    expect(layout.strategy).toBe('grid');
    expect(maxQuantity(project([tin]), profiles, tin.id)).toBe(9);
  });

  it('keeps four tins in a compact 2 x 2 block', () => {
    const layout = assertValid(project([itemFromPreset(PRESETS[0], 4)]));
    expect(layout.plateWidth).toBeCloseTo(layout.plateDepth);
    expect(layout.plateWidth).toBeCloseTo(2 * 60.6 + 3 * 4);
  });

  it('switches to hex packing when it fits more circles', () => {
    const small = { ...itemFromPreset(PRESETS[0], 60), diameter: 25 };
    const layout = assertValid(project([small]));
    expect(layout.strategy).toBe('hex');
    expect(layout.placements.length).toBeGreaterThan(36);
  });

  it('reports overflow when items do not fit', () => {
    const tin = itemFromPreset(PRESETS[0], 12);
    const layout = assertValid(project([tin]));
    expect(layout.placements).toHaveLength(9);
    expect(layout.overflow[tin.id]).toBe(3);
    expect(layout.warnings.some((w) => w.includes('3 of 12'))).toBe(true);
  });

  it('packs mixed items without overlap', () => {
    const items = [itemFromPreset(PRESETS[0], 3), itemFromPreset(PRESETS[4], 2), itemFromPreset(PRESETS[3], 1)];
    const layout = assertValid(project(items));
    expect(layout.strategy).toBe('mixed');
    expect(layout.placements).toHaveLength(6);
  });

  it('rotates a phone case to fit', () => {
    const layout = assertValid(project([itemFromPreset(PRESETS[5], 2)]));
    expect(layout.placements).toHaveLength(2);
  });

  it('uses the full allowed size in max mode', () => {
    const layout = assertValid(project([itemFromPreset(PRESETS[0], 2)], 'max'));
    expect(layout.plateWidth).toBe(210);
    expect(layout.plateDepth).toBe(210);
  });

  it('is limited by the smaller of laser bed and print plate', () => {
    const p = project([itemFromPreset(PRESETS[0], 1)], 'max');
    p.settings.printerId = 'generic-220';
    expect(computeLayout(p, profiles).plateWidth).toBe(210);
    p.settings.laserId = 'xtool-f1';
    expect(computeLayout(p, profiles).plateWidth).toBe(109);
  });
});

describe('screw mounting', () => {
  function mounted(qty: number, plateMode: 'fit' | 'max' = 'fit') {
    const p = project([itemFromPreset(PRESETS[0], qty)], plateMode);
    p.settings.mountHoles = true;
    return { p, layout: computeLayout(p, profiles) };
  }

  it('puts four holes on the F1 Ultra grid, clear of the pockets', () => {
    const { p, layout } = mounted(4);
    const grid = profiles.lasers[0].mountGrid!;
    expect(layout.mountHoles).toHaveLength(4);
    for (const h of layout.mountHoles) {
      const bx = layout.offsetX + h.x;
      const by = layout.offsetY + h.y;
      expect(Math.abs(((bx - grid.originX) / grid.pitch) % 1)).toBeLessThan(1e-6);
      expect(Math.abs(((by - grid.originY) / grid.pitch) % 1)).toBeLessThan(1e-6);
      for (const pl of layout.placements) {
        expect(Math.hypot(h.x - pl.cx, h.y - pl.cy) - pl.pocketW / 2).toBeGreaterThanOrEqual(p.settings.screwHeadDiameter / 2);
      }
      expect(h.x).toBeGreaterThan(p.settings.screwHeadDiameter / 2);
      expect(h.y).toBeGreaterThan(p.settings.screwHeadDiameter / 2);
    }
    expect(layout.offsetX + layout.plateWidth).toBeLessThanOrEqual(220 - 5 + 1e-6);
    expect(layout.screwLength).toBe(8);
    expect(layout.warnings).toHaveLength(0);
  });

  it('keeps holes on the shifted grid', () => {
    const { p } = mounted(4);
    p.settings.gridShiftX = 3;
    p.settings.gridShiftY = -7;
    const layout = computeLayout(p, profiles);
    const grid = profiles.lasers[0].mountGrid!;
    expect(layout.mountHoles.length).toBeGreaterThanOrEqual(2);
    for (const h of layout.mountHoles) {
      expect(Math.abs((((layout.offsetX + h.x - grid.originX - 3) / grid.pitch) % 1 + 1) % 1)).toBeLessThan(1e-3);
      expect(Math.abs((((layout.offsetY + h.y - grid.originY + 7) / grid.pitch) % 1 + 1) % 1)).toBeLessThan(1e-3);
    }
  });

  it('still fits nine tins and finds holes between them', () => {
    const { p, layout } = mounted(9);
    expect(layout.placements).toHaveLength(9);
    expect(layout.mountHoles.length).toBeGreaterThanOrEqual(2);
    for (const h of layout.mountHoles)
      for (const pl of layout.placements)
        expect(Math.hypot(h.x - pl.cx, h.y - pl.cy) - pl.pocketW / 2).toBeGreaterThanOrEqual(p.settings.screwHeadDiameter / 2 + 1.2 - 1e-6);
  });

  it('adds no holes when the laser has no grid', () => {
    const { p } = mounted(1);
    p.settings.laserId = 'xtool-f1';
    const layout = computeLayout(p, profiles);
    expect(layout.mountHoles).toHaveLength(0);
    expect(layout.warnings.some((w) => w.includes('no screw hole grid'))).toBe(true);
  });

  it('finds holes in a full-size jig', () => {
    expect(mounted(2, 'max').layout.mountHoles.length).toBeGreaterThanOrEqual(2);
  });
});

describe('moved pockets', () => {
  it('keeps a dragged pocket where it was put, in bed coordinates', () => {
    const p = defaultProject();
    p.items = [itemFromPreset(PRESETS[0], 2)];
    const auto = computeLayout(p, profiles);
    const [a, b] = auto.placements;
    p.manual = {
      positions: {
        [a.key]: { x: 60, y: 60, rotated: false },
        [b.key]: { x: 150, y: 140, rotated: false },
      },
    };
    const layout = computeLayout(p, profiles);
    expect(layout.strategy).toBe('manual');
    const moved = layout.placements.find((q) => q.key === b.key)!;
    expect(moved.cx + layout.offsetX).toBeCloseTo(150, 3);
    expect(moved.cy + layout.offsetY).toBeCloseTo(140, 3);
    expect(layout.warnings).toHaveLength(0);
  });

  it('places new copies in free space and warns about overlaps', () => {
    const p = defaultProject();
    p.items = [itemFromPreset(PRESETS[0], 3)];
    const first = computeLayout(p, profiles).placements[0];
    p.manual = { positions: { [first.key]: { x: 40, y: 40, rotated: false }, [`${first.itemId}:1`]: { x: 50, y: 50, rotated: false } } };
    const layout = computeLayout(p, profiles);
    expect(layout.placements).toHaveLength(3);
    expect(layout.warnings.some((w) => w.includes('closer than the wall'))).toBe(true);
  });
});

describe('notches and labels', () => {
  it('keeps notched pockets apart and adds room for a label', () => {
    const p = defaultProject();
    p.items = [{ ...itemFromPreset(PRESETS[0], 4), notch: 'sides' as const }];
    p.settings.labelText = 'TINS';
    const layout = computeLayout(p, profiles);
    expect(layout.placements).toHaveLength(4);
    expect(layout.texts.some((t) => t.text === 'TINS')).toBe(true);
    const ps = layout.placements;
    for (let i = 0; i < ps.length; i++)
      for (let j = i + 1; j < ps.length; j++) {
        const dx = Math.abs(ps[i].cx - ps[j].cx), dy = Math.abs(ps[i].cy - ps[j].cy);
        // Notches stick out sideways by the notch radius on both sides.
        const sideways = dy < ps[i].pocketD;
        expect(sideways ? dx : dy).toBeGreaterThanOrEqual((sideways ? ps[i].pocketW + 2 * ps[i].notchRadius : ps[i].pocketD) + p.settings.wall - 1e-6);
      }
  });
});

describe('even screw pattern', () => {
  for (const [q, mode] of [[9, 'fit'], [2, 'max'], [6, 'fit']] as const) {
    it(`uses four holes on a rectangle for ${q} tins (${mode})`, () => {
      const p = defaultProject();
      p.items = [itemFromPreset(PRESETS[0], q)];
      p.settings.mountHoles = true;
      p.settings.plateMode = mode;
      const holes = computeLayout(p, profiles).mountHoles;
      expect(holes).toHaveLength(4);
      expect(new Set(holes.map((h) => h.x)).size).toBe(2);
      expect(new Set(holes.map((h) => h.y)).size).toBe(2);
    });
  }
});
