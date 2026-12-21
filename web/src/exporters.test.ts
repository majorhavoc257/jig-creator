import { describe, expect, it } from 'vitest';
import { DEFAULT_PROFILES, defaultProject, itemFromPreset, PRESETS } from './defaults';
import { jig3mf, jigStl, placementSvg } from './exporters';
import { buildOptionsFrom } from './geometry';
import { unzipSync, strFromU8 } from 'fflate';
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
    const { count, size, min } = stlBounds(jigStl(layout, buildOptionsFrom(project.settings)));
    expect(count).toBeGreaterThan(100);
    expect(size[0]).toBeCloseTo(layout.plateWidth, 2);
    expect(size[1]).toBeCloseTo(layout.plateDepth, 2);
    expect(size[2]).toBeCloseTo(layout.height, 2);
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
    const opts = buildOptionsFrom(p.settings);
    const { size, count } = stlBounds(jigStl(layout, opts));
    expect(size[0]).toBeCloseTo(layout.plateWidth, 2);
    expect(size[1]).toBeCloseTo(layout.plateDepth, 2);
    expect(size[2]).toBeCloseTo(layout.height, 2);
    expect(count).toBeGreaterThan(stlBounds(jigStl({ ...layout, mountHoles: [] }, opts)).count);
  });
});

describe('finishing and extras', () => {
  const base = () => {
    const p = defaultProject();
    p.items = [itemFromPreset(PRESETS[0], 4)];
    return p;
  };

  it('keeps the outer size with a rounded edge, notches, labels and cut-outs', () => {
    const p = base();
    p.settings.edgeStyle = 'round';
    p.settings.edgeSize = 1.5;
    p.settings.floorCutouts = true;
    p.settings.slotNumbers = true;
    p.settings.labelText = 'TINS';
    p.items[0].notch = 'sides';
    const layout = computeLayout(p, DEFAULT_PROFILES);
    expect(layout.texts.length).toBeGreaterThan(0);
    const { size, min } = stlBounds(jigStl(layout, buildOptionsFrom(p.settings)));
    expect(size[0]).toBeCloseTo(layout.plateWidth, 1);
    expect(size[1]).toBeCloseTo(layout.plateDepth, 1);
    expect(size[2]).toBeCloseTo(layout.height + p.settings.textHeight, 1);
    expect(min[2]).toBeCloseTo(0, 3);
  });

  it('uses each item\'s own pocket depth for the jig height', () => {
    const p = base();
    p.items[0].pocketDepth = 9;
    const layout = computeLayout(p, DEFAULT_PROFILES);
    expect(layout.height).toBeCloseTo(p.settings.floorThickness + 9, 3);
  });

  it('writes a 3MF package with the model and title', () => {
    const p = base();
    const layout = computeLayout(p, DEFAULT_PROFILES);
    const zip = unzipSync(jig3mf(layout, buildOptionsFrom(p.settings), { title: 'Tin & lid', description: 'test' }));
    const model = strFromU8(zip['3D/3dmodel.model']);
    expect(zip['[Content_Types].xml']).toBeTruthy();
    expect(model).toContain('Tin &amp; lid');
    expect((model.match(/<triangle /g) ?? []).length).toBeGreaterThan(100);
  });
});

describe('pocket walls', () => {
  it('face into every pocket so they show from inside', async () => {
    const THREE = await import('three');
    const { buildJigGeometry } = await import('./geometry');
    for (const floorCutouts of [false, true]) {
      const p = defaultProject();
      p.items = [itemFromPreset(PRESETS[0], 4)];
      p.settings.floorCutouts = floorCutouts;
      p.settings.mountHoles = true;
      const layout = computeLayout(p, DEFAULT_PROFILES);
      let wrong = 0, checked = 0;
      const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
      for (const g of buildJigGeometry(layout, buildOptionsFrom(p.settings))) {
        const pos = g.getAttribute('position');
        for (let t = 0; t + 2 < pos.count; t += 3) {
          a.fromBufferAttribute(pos, t);
          b.fromBufferAttribute(pos, t + 1);
          c.fromBufferAttribute(pos, t + 2);
          const n = new THREE.Vector3().crossVectors(b.clone().sub(a), c.clone().sub(a)).normalize();
          if (Math.abs(n.y) > 0.5) continue; // floors and tops
          // Three.js frame: jig x -> x, jig y -> z.
          const mx = (a.x + b.x + c.x) / 3, mz = (a.z + b.z + c.z) / 3;
          for (const pl of layout.placements) {
            const d = Math.hypot(mx - pl.cx, mz - pl.cy);
            if (d > pl.pocketW / 2 + 0.05 || d < 20) continue;
            checked++;
            if (n.x * (pl.cx - mx) + n.z * (pl.cy - mz) <= 0) wrong++;
          }
        }
      }
      expect(checked).toBeGreaterThan(100);
      expect(wrong).toBe(0);
    }
  });
});
