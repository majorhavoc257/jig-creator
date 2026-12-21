import { describe, expect, it } from 'vitest';
import { DEFAULT_PROFILES, defaultProject, itemFromPreset, PRESETS } from './defaults';
import { jigStl, placementSvg } from './exporters';
import { computeLayout } from './layout';

function stlBounds(view: DataView) {
  const count = view.getUint32(80, true);
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let t = 0; t < count; t++) {
    const base = 84 + t * 50 + 12;
    for (let v = 0; v < 3; v++)
      for (let a = 0; a < 3; a++) {
        const val = view.getFloat32(base + v * 12 + a * 4, true);
        min[a] = Math.min(min[a], val);
        max[a] = Math.max(max[a], val);
      }
  }
  return { count, size: max.map((m, i) => m - min[i]), min };
}

describe('exports', () => {
  const project = defaultProject();
  project.items = [itemFromPreset(PRESETS[0], 4)];
  const layout = computeLayout(project, DEFAULT_PROFILES);

  it('writes a Z-up STL the size of the jig', () => {
    const { count, size, min } = stlBounds(jigStl(layout, { floorThickness: 2, pocketDepth: 5, screwHoleDiameter: 4.5, screwHeadDiameter: 8.5, seatThickness: 3 }));
    expect(count).toBeGreaterThan(100);
    expect(size[0]).toBeCloseTo(layout.plateWidth, 2);
    expect(size[1]).toBeCloseTo(layout.plateDepth, 2);
    expect(size[2]).toBeCloseTo(7, 2);
    expect(min[2]).toBeCloseTo(0, 3);
  });

  it('writes a millimetre placement SVG the size of the work area', () => {
    const svg = placementSvg(layout, DEFAULT_PROFILES.lasers[0], project.items);
    expect(svg).toContain('width="220mm"');
    expect(svg.match(/<circle /g)).toHaveLength(4);
  });
});

describe('mounted jig STL', () => {
  it('keeps the same outer size with screw holes cut', () => {
    const p = defaultProject();
    p.items = [itemFromPreset(PRESETS[0], 4)];
    p.settings.mountHoles = true;
    const layout = computeLayout(p, DEFAULT_PROFILES);
    const opts = { floorThickness: 2, pocketDepth: 5, screwHoleDiameter: 4.5, screwHeadDiameter: 8.5, seatThickness: 3 };
    const { size, count } = stlBounds(jigStl(layout, opts));
    expect(size[0]).toBeCloseTo(layout.plateWidth, 2);
    expect(size[1]).toBeCloseTo(layout.plateDepth, 2);
    expect(size[2]).toBeCloseTo(7, 2);
    expect(count).toBeGreaterThan(stlBounds(jigStl({ ...layout, mountHoles: [] }, opts)).count);
  });
});
