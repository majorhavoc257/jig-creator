import * as THREE from 'three';
import { basePocket, circlePts, clean, cutoutPolygon, itemPolygon, miterOffset, pocketPolygon, roundedRectPts, signedArea, stepPolygon } from './shapes';
import { textShapes } from './text';
import type { Layout, Placement, Pt } from './types';

/**
 * Two frames are used here.
 * - Jig frame: X right, Y toward the front (down on screen), Z up.
 * - Three.js frame: X right, Y up, Z toward the front. Jig (x, y, z) maps to three (x, z, y).
 * Shapes for ExtrudeGeometry use (x, -y); extruding along +Z and turning -90 degrees
 * about X lands them in the three.js frame.
 */

export interface JigBuildOptions {
  floorThickness: number;
  screwHoleDiameter: number;
  screwHeadDiameter: number;
  seatThickness: number;
  edgeStyle: 'none' | 'chamfer' | 'round';
  floorCutouts: boolean;
  cutoutLedge: number;
  textHeight: number;
}

const toV2 = (pts: Pt[]) => pts.map(([x, y]) => new THREE.Vector2(x, -y));

/**
 * ExtrudeGeometry only fixes hole winding when it has to flip the outline, so
 * wind the outline counter-clockwise and holes clockwise ourselves; otherwise
 * hole walls face the wrong way and vanish from inside the pocket.
 */
function wound(pts: Pt[], clockwise: boolean): THREE.Vector2[] {
  const v = toV2(pts);
  return THREE.ShapeUtils.isClockWise(v) === clockwise ? v : v.reverse();
}
const outlineShape = (pts: Pt[]) => new THREE.Shape(wound(pts, false));
const holePath = (pts: Pt[]) => new THREE.Path(wound(pts, true));

function extrude(shape: THREE.Shape, depth: number, z0: number): THREE.BufferGeometry {
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 12 });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, z0, 0);
  return geo;
}

/** The jig's outline (rounded rectangle), inset by k. Same point count for any k when rounded. */
function plateRing(layout: Layout, k: number): Pt[] {
  const r = layout.cornerRadius;
  return roundedRectPts(layout.plateWidth / 2, layout.plateDepth / 2, layout.plateWidth - 2 * k, layout.plateDepth - 2 * k, Math.max(r - k, 0), 10, r > 0);
}

type V3 = [number, number, number];

function finish(pos: number[]): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  // Built in (x, -y, z); a -90 degree turn about X gives three (x, z, y).
  geo.rotateX(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/** Counter-clockwise in the Y-up frame used for building. */
function ccw(ring: Pt[]): Pt[] {
  return signedArea(ring.map(([x, y]) => [x, -y] as Pt)) >= 0 ? ring : [...ring].reverse();
}

/**
 * Builds a closed solid from rings stacked in Z. `outer(z)` gives the outside
 * ring and `holes(z)` the hole rings; every call must return the same point
 * counts. Rings are in jig coordinates (Y down).
 */
function loftSolid(levels: number[], outer: (z: number) => Pt[], holes: (z: number) => Pt[][]): THREE.BufferGeometry {
  const pos: number[] = [];
  const v = ([x, y]: Pt, z: number): V3 => [x, -y, z];
  const tri = (a: V3, b: V3, c: V3) => pos.push(...a, ...b, ...c);
  const rings = levels.map((z) => ({ z, outer: ccw(outer(z)), holes: holes(z).map(ccw) }));

  const wall = (lo: Pt[], hi: Pt[], z0: number, z1: number, inward: boolean) => {
    const n = lo.length;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const a0 = v(lo[i], z0), b0 = v(lo[j], z0), a1 = v(hi[i], z1), b1 = v(hi[j], z1);
      if (!inward) {
        tri(a0, b0, b1);
        tri(a0, b1, a1);
      } else {
        tri(a0, b1, b0);
        tri(a0, a1, b1);
      }
    }
  };
  for (let k = 0; k < rings.length - 1; k++) {
    const r0 = rings[k], r1 = rings[k + 1];
    wall(r0.outer, r1.outer, r0.z, r1.z, false);
    r0.holes.forEach((h, i) => wall(h, r1.holes[i], r0.z, r1.z, true));
  }
  const cap = (r: (typeof rings)[number], up: boolean) => {
    const contour = r.outer.map(([x, y]) => new THREE.Vector2(x, -y));
    const hs = r.holes.map((h) => h.map(([x, y]) => new THREE.Vector2(x, -y)));
    const all = [...contour, ...hs.flat()];
    for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(contour, hs)) {
      const a = all[i], b = all[j], c = all[k];
      const area = (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y);
      const [p, q] = area > 0 === up ? [b, c] : [c, b];
      tri([a.x, a.y, r.z], [p.x, p.y, r.z], [q.x, q.y, r.z]);
    }
  };
  cap(rings[0], false);
  cap(rings[rings.length - 1], true);
  return finish(pos);
}

/** Pocket floor that slopes up toward +X (right) or +Y (front). */
function rampSolid(p: Placement, z0: number): THREE.BufferGeometry {
  const ring = ccw(clean(basePocket(p)));
  let minX = Infinity, minY = Infinity;
  for (const [x, y] of ring) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
  }
  const t = Math.tan((p.tilt * Math.PI) / 180);
  const top = ([x, y]: Pt) => z0 + 0.4 + t * (p.tiltAxis === 'x' ? x - minX : y - minY);
  const pos: number[] = [];
  const v = ([x, y]: Pt, z: number): V3 => [x, -y, z];
  const tri = (a: V3, b: V3, c: V3) => pos.push(...a, ...b, ...c);
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const a = ring[i], c = ring[(i + 1) % n];
    tri(v(a, z0), v(c, z0), v(c, top(c)));
    tri(v(a, z0), v(c, top(c)), v(a, top(a)));
  }
  const contour = ring.map(([x, y]) => new THREE.Vector2(x, -y));
  for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(contour, [])) {
    const area = (contour[j].x - contour[i].x) * (contour[k].y - contour[i].y) - (contour[k].x - contour[i].x) * (contour[j].y - contour[i].y);
    const [P, Q] = area > 0 ? [ring[j], ring[k]] : [ring[k], ring[j]];
    const A = ring[i];
    tri(v(A, top(A)), v(P, top(P)), v(Q, top(Q)));
    tri(v(A, z0), v(Q, z0), v(P, z0));
  }
  return finish(pos);
}

/**
 * The whole jig as separate closed solids: stacked slabs for everything below
 * the finishing band, a lofted band for edge and pocket chamfers, ramps for
 * tilted pockets, and raised text.
 */
export function buildJigGeometry(layout: Layout, o: JigBuildOptions): THREE.BufferGeometry[] {
  const H = layout.height;
  const holes = layout.mountHoles;
  const headR = o.screwHeadDiameter / 2;
  const shankR = o.screwHoleDiameter / 2;
  const seat = Math.min(Math.max(0.6, o.seatThickness), H);
  const e = layout.edgeSize;
  const pc = layout.pocketChamfer;
  const band = Math.min(Math.max(e, pc), Math.max(0, H - (holes.length ? seat : 0) - 0.01));
  const zBand = H - band;

  const pocketRings = layout.placements.map((p) => pocketPolygon(p));
  const stepRings = layout.placements.map((p) => (p.stepWidth > 0 ? stepPolygon(p) : null));
  const cutRings = layout.placements.map((p) => (o.floorCutouts && p.tilt === 0 ? cutoutPolygon(p, o.cutoutLedge) : []));

  const cuts = new Set<number>([0, zBand]);
  if (holes.length && seat < zBand) cuts.add(seat);
  layout.placements.forEach((p) => {
    const bottom = H - p.depth;
    if (bottom > 0 && bottom < zBand) cuts.add(bottom);
    if (p.stepWidth > 0 && p.stepHeight > 0 && bottom + p.stepHeight < zBand) cuts.add(bottom + p.stepHeight);
  });
  const levels = [...cuts].filter((z) => z >= 0 && z <= zBand + 1e-9).sort((a, b) => a - b);

  const solids: THREE.BufferGeometry[] = [];
  const outline = plateRing(layout, 0);
  for (let i = 0; i < levels.length - 1; i++) {
    const z0 = levels[i], z1 = levels[i + 1];
    if (z1 - z0 < 1e-4) continue;
    const shape = outlineShape(outline);
    layout.placements.forEach((p, k) => {
      const bottom = H - p.depth;
      const stepTop = bottom + (p.stepWidth > 0 ? p.stepHeight : 0);
      let ring: Pt[] | null = null;
      if (z0 >= stepTop - 1e-6) ring = pocketRings[k];
      else if (z0 >= bottom - 1e-6) ring = stepRings[k] ?? pocketRings[k];
      else if (cutRings[k].length) ring = cutRings[k];
      if (ring && ring.length >= 3) shape.holes.push(holePath(ring));
    });
    for (const h of holes) shape.holes.push(holePath(circlePts(h.x, h.y, z0 >= seat - 1e-6 ? headR : shankR, 40)));
    solids.push(extrude(shape, z1 - z0, z0));
  }

  // Finishing band: outer edge chamfer or round, pocket chamfers.
  if (band > 1e-3) {
    const zs = new Set<number>([zBand, H]);
    if (e > 0 && o.edgeStyle === 'round') for (let i = 1; i < 8; i++) zs.add(H - e + e * Math.sin((i / 8) * (Math.PI / 2)));
    if (e > 0) zs.add(H - e);
    if (pc > 0) zs.add(H - pc);
    const bandLevels = [...zs].filter((z) => z >= zBand - 1e-9 && z <= H + 1e-9).sort((a, b) => a - b);
    const outerInset = (z: number) => {
      if (e <= 0 || z <= H - e) return 0;
      const t = Math.min(1, (z - (H - e)) / e);
      return o.edgeStyle === 'round' ? e - e * Math.cos(Math.asin(t)) : e * t;
    };
    const pocketGrow = (z: number) => (pc <= 0 || z <= H - pc ? 0 : z - (H - pc));
    solids.push(
      loftSolid(
        bandLevels,
        (z) => plateRing(layout, outerInset(z)),
        (z) => [...pocketRings.map((r) => miterOffset(r, pocketGrow(z))), ...holes.map((h) => circlePts(h.x, h.y, headR, 40))],
      ),
    );
  }

  layout.placements.forEach((p) => {
    if (p.tilt > 0) solids.push(rampSolid(p, H - p.depth));
  });

  for (const t of layout.texts) {
    const box = textShapes(t.text, t.size);
    if (!box.shapes.length) continue;
    const geo = new THREE.ExtrudeGeometry(box.shapes, { depth: Math.max(0.2, o.textHeight), bevelEnabled: false, curveSegments: 4 });
    // Font frame is Y up; put the text box's top-left at (t.x, t.y) in jig coordinates.
    geo.translate(t.x - box.minX, -t.y - box.maxY, 0);
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, H, 0);
    solids.push(geo);
  }
  return solids;
}

/** Height an item rests at in its pocket. */
export function restHeight(layout: Layout, p: Placement): number {
  const bottom = layout.height - p.depth;
  if (p.stepWidth > 0) return bottom + p.stepHeight;
  if (p.tilt > 0) {
    const span = p.tiltAxis === 'x' ? p.pocketW : p.pocketD;
    return bottom + 0.4 + (Math.tan((p.tilt * Math.PI) / 180) * span) / 2;
  }
  return bottom;
}

/** Item shape as an extruded solid sitting in its pocket, for the 3D view. */
export function buildItemGeometry(layout: Layout, p: Placement): THREE.BufferGeometry {
  const shape = outlineShape(clean(itemPolygon(p)));
  const geo = extrude(shape, Math.max(0.3, p.height), 0);
  if (p.tilt > 0) {
    // Tip the item to follow the pocket floor, about its own centre.
    geo.translate(-p.cx, 0, -p.cy);
    const a = (p.tilt * Math.PI) / 180;
    if (p.tiltAxis === 'x') geo.rotateZ(a);
    else geo.rotateX(-a);
    geo.translate(p.cx, 0, p.cy);
  }
  geo.translate(0, restHeight(layout, p), 0);
  return geo;
}

/** A small open ring around one pocket, printed to check the fit before a full jig. */
export function buildTestRing(p: Placement, height = 4, ringWall = 3): THREE.BufferGeometry {
  const local: Placement = { ...p, cx: 0, cy: 0, notch: 'none' };
  const inner = clean(basePocket(local));
  const outer = clean(basePocket(local, ringWall));
  const shape = outlineShape(outer);
  shape.holes.push(holePath(inner));
  return extrude(shape, height, 0);
}

export { pocketPolygon };

export function buildOptionsFrom(s: import('./types').JigSettings): JigBuildOptions {
  return {
    floorThickness: s.floorThickness,
    screwHoleDiameter: s.screwHoleDiameter,
    screwHeadDiameter: s.screwHeadDiameter,
    seatThickness: s.seatThickness,
    edgeStyle: s.edgeStyle,
    floorCutouts: s.floorCutouts,
    cutoutLedge: s.cutoutLedge,
    textHeight: s.textHeight,
  };
}
