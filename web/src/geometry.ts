import * as THREE from 'three';
import type { Layout, Placement } from './types';

/**
 * Jig coordinates: origin at the jig's top-left corner, X to the right, Y toward
 * the front of the bed, Z up. Three.js uses Y up, so jig (x, y, z) maps to
 * three (x, z, y). Shapes are built with Y negated and the extrusion is rotated
 * -90 degrees about X, which lands shape Y on +Z and the extrusion on +Y.
 */

const CIRCLE_SEGMENTS = 96;

function outlinePoints(shape: Placement['shape'], cx: number, cy: number, w: number, d: number, r: number): THREE.Vector2[] {
  const pts: THREE.Vector2[] = [];
  if (shape === 'circle') {
    const rad = w / 2;
    for (let i = 0; i < CIRCLE_SEGMENTS; i++) {
      const a = (i / CIRCLE_SEGMENTS) * Math.PI * 2;
      pts.push(new THREE.Vector2(cx + rad * Math.cos(a), -(cy + rad * Math.sin(a))));
    }
    return pts;
  }
  const radius = shape === 'rounded' ? Math.max(0, Math.min(r, w / 2, d / 2)) : 0;
  const x0 = cx - w / 2, x1 = cx + w / 2, y0 = cy - d / 2, y1 = cy + d / 2;
  if (radius < 0.01) {
    for (const [x, y] of [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]) pts.push(new THREE.Vector2(x, -y));
    return pts;
  }
  const corners: Array<[number, number, number]> = [
    [x1 - radius, y0 + radius, -Math.PI / 2],
    [x1 - radius, y1 - radius, 0],
    [x0 + radius, y1 - radius, Math.PI / 2],
    [x0 + radius, y0 + radius, Math.PI],
  ];
  const steps = 12;
  for (const [ccx, ccy, start] of corners) {
    for (let i = 0; i <= steps; i++) {
      const a = start + (i / steps) * (Math.PI / 2);
      pts.push(new THREE.Vector2(ccx + radius * Math.cos(a), -(ccy + radius * Math.sin(a))));
    }
  }
  return pts;
}

export function pocketPath(p: Placement, grow = 0): THREE.Vector2[] {
  return outlinePoints(p.shape, p.cx, p.cy, p.pocketW + 2 * grow, p.pocketD + 2 * grow, p.pocketCornerRadius + grow);
}

export function itemPath(p: Placement): THREE.Vector2[] {
  return outlinePoints(p.shape, p.cx, p.cy, p.itemW, p.itemD, p.itemCornerRadius);
}

function rectShape(w: number, d: number): THREE.Shape {
  return new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(w, 0), new THREE.Vector2(w, -d), new THREE.Vector2(0, -d)]);
}

function extrude(shape: THREE.Shape, depth: number, z0: number): THREE.BufferGeometry {
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 32 });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, z0, 0);
  return geo;
}

export interface JigBuildOptions {
  floorThickness: number;
  pocketDepth: number;
  screwHoleDiameter: number;
  screwHeadDiameter: number;
  seatThickness: number;
}

function circlePath(x: number, y: number, r: number): THREE.Path {
  const path = new THREE.Path();
  path.absarc(x, -y, r, 0, Math.PI * 2, false);
  return path;
}

/**
 * The jig as stacked slabs. Each slab is the plate outline extruded between two
 * heights, with pockets cut above the floor, screw clearance holes below the
 * seat and counterbores above it.
 */
export function buildJigGeometry(layout: Layout, o: JigBuildOptions): THREE.BufferGeometry[] {
  const floor = Math.max(0.2, o.floorThickness);
  const top = floor + Math.max(0, o.pocketDepth);
  const holes = layout.mountHoles;
  const seat = Math.min(Math.max(0.6, o.seatThickness), top);
  const cuts = new Set([0, floor, top]);
  if (holes.length && seat < top) cuts.add(seat);
  const levels = [...cuts].sort((a, b) => a - b);

  const slabs: THREE.BufferGeometry[] = [];
  for (let i = 0; i < levels.length - 1; i++) {
    const z0 = levels[i];
    const z1 = levels[i + 1];
    if (z1 - z0 < 1e-6) continue;
    const shape = rectShape(layout.plateWidth, layout.plateDepth);
    if (z0 >= floor - 1e-6) for (const p of layout.placements) shape.holes.push(new THREE.Path(pocketPath(p)));
    const r = z0 >= seat - 1e-6 ? o.screwHeadDiameter / 2 : o.screwHoleDiameter / 2;
    for (const h of holes) shape.holes.push(circlePath(h.x, h.y, r));
    slabs.push(extrude(shape, z1 - z0, z0));
  }
  return slabs;
}

/** A small open ring around one pocket, printed to check the fit before a full jig. */
export function buildTestRing(p: Placement, height = 4, ringWall = 3): THREE.BufferGeometry {
  const local: Placement = { ...p, cx: 0, cy: 0 };
  const outer = new THREE.Shape(pocketPath(local, ringWall));
  outer.holes.push(new THREE.Path(pocketPath(local)));
  return extrude(outer, height, 0);
}
