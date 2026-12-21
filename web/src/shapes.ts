import ClipperLib from 'clipper-lib';
import type { Placement, Pt } from './types';

/** 2D polygon helpers. Polygons are arrays of [x, y] in jig coordinates (Y down) unless noted. */

const SCALE = 1000;
export const CIRCLE_SEGMENTS = 72;
const CORNER_SEGMENTS = 10;

export function signedArea(pts: Pt[]): number {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    a += x1 * y2 - x2 * y1;
  }
  return a / 2;
}

export function bounds(pts: Pt[]): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of pts) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return { minX, minY, maxX, maxY };
}

export function circlePts(cx: number, cy: number, r: number, segments = CIRCLE_SEGMENTS): Pt[] {
  const pts: Pt[] = [];
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return pts;
}

/**
 * Rounded rectangle with a fixed point count for a given radius > 0 (so rings
 * at different offsets can be lofted). Radius 0 gives four corners.
 */
export function roundedRectPts(cx: number, cy: number, w: number, d: number, r: number, segments = CORNER_SEGMENTS, forceRound = false): Pt[] {
  const radius = Math.max(0, Math.min(r, w / 2, d / 2));
  const x0 = cx - w / 2, x1 = cx + w / 2, y0 = cy - d / 2, y1 = cy + d / 2;
  if (radius < 1e-4 && !forceRound) return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  const rr = Math.max(radius, 1e-4);
  const corners: Array<[number, number, number]> = [
    [x0 + rr, y0 + rr, Math.PI],
    [x1 - rr, y0 + rr, -Math.PI / 2],
    [x1 - rr, y1 - rr, 0],
    [x0 + rr, y1 - rr, Math.PI / 2],
  ];
  const pts: Pt[] = [];
  for (const [ccx, ccy, start] of corners) {
    for (let i = 0; i <= segments; i++) {
      const a = start + (i / segments) * (Math.PI / 2);
      pts.push([ccx + rr * Math.cos(a), ccy + rr * Math.sin(a)]);
    }
  }
  return pts;
}

function toPath(pts: Pt[]): ClipperLib.IntPoint[] {
  return pts.map(([x, y]) => ({ X: Math.round(x * SCALE), Y: Math.round(y * SCALE) }));
}

function fromPath(path: ClipperLib.IntPoint[]): Pt[] {
  return path.map((p) => [p.X / SCALE, p.Y / SCALE] as Pt);
}

function largest(paths: ClipperLib.Paths): Pt[] {
  let best: ClipperLib.Path | null = null;
  let bestArea = 0;
  for (const p of paths) {
    const a = Math.abs(ClipperLib.Clipper.Area(p));
    if (a > bestArea) {
      bestArea = a;
      best = p;
    }
  }
  return best ? fromPath(best) : [];
}

/** Grows (delta > 0) or shrinks a polygon with round joins. Returns the largest resulting outline. */
export function offsetPolygon(pts: Pt[], delta: number): Pt[] {
  if (Math.abs(delta) < 1e-6) return pts;
  const co = new ClipperLib.ClipperOffset(2, 0.02 * SCALE);
  co.AddPath(toPath(pts), ClipperLib.JoinType.jtRound, ClipperLib.EndType.etClosedPolygon);
  const out: ClipperLib.Paths = [];
  co.Execute(out, delta * SCALE);
  return largest(out);
}

/** Union of polygons. Returns the largest outline. */
export function unionPolygons(polys: Pt[][]): Pt[] {
  if (polys.length === 1) return polys[0];
  const c = new ClipperLib.Clipper();
  for (const p of polys) c.AddPath(toPath(p), ClipperLib.PolyType.ptSubject, true);
  const out: ClipperLib.Paths = [];
  c.Execute(ClipperLib.ClipType.ctUnion, out, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
  return largest(out);
}

/** Removes near-duplicate neighbours, which upset triangulation. */
export function clean(pts: Pt[], tol = 1e-3): Pt[] {
  const out: Pt[] = [];
  for (const p of pts) {
    const last = out[out.length - 1];
    if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) > tol) out.push(p);
  }
  while (out.length > 2 && Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) <= tol) out.pop();
  return out;
}

/**
 * Moves every vertex outward by k along its corner bisector. Keeps the point
 * count, so rings can be lofted; good for small k.
 */
export function miterOffset(pts: Pt[], k: number): Pt[] {
  if (Math.abs(k) < 1e-9) return pts.map((p) => [p[0], p[1]] as Pt);
  // Outward means away from the interior; in Y-down coordinates a positive signed area is clockwise on screen.
  const sign = signedArea(pts) > 0 ? -1 : 1;
  const n = pts.length;
  return pts.map((p, i) => {
    const a = pts[(i - 1 + n) % n];
    const b = pts[(i + 1) % n];
    const e1 = norm([p[0] - a[0], p[1] - a[1]]);
    const e2 = norm([b[0] - p[0], b[1] - p[1]]);
    // Left normals of the two edges.
    const n1: Pt = [-e1[1] * sign, e1[0] * sign];
    const n2: Pt = [-e2[1] * sign, e2[0] * sign];
    const m = norm([n1[0] + n2[0], n1[1] + n2[1]]);
    const cos = Math.max(0.35, m[0] * n1[0] + m[1] * n1[1]);
    return [p[0] + (m[0] * k) / cos, p[1] + (m[1] * k) / cos] as Pt;
  });
}

function norm(v: Pt): Pt {
  const l = Math.hypot(v[0], v[1]) || 1;
  return [v[0] / l, v[1] / l];
}

/** Rotates a point a quarter turn clockwise on screen (Y down): right becomes down. */
export function rotateCW([x, y]: Pt): Pt {
  return [-y, x];
}

/** The pocket outline without notches: item shape grown by its clearance. */
export function basePocket(p: Placement, extra = 0): Pt[] {
  const c = p.clearance + extra;
  switch (p.shape) {
    case 'circle':
      return circlePts(p.cx, p.cy, p.itemW / 2 + c);
    case 'rect':
      return roundedRectPts(p.cx, p.cy, p.itemW + 2 * c, p.itemD + 2 * c, 0);
    case 'rounded':
      return roundedRectPts(p.cx, p.cy, p.itemW + 2 * c, p.itemD + 2 * c, p.itemCornerRadius + c);
    case 'custom': {
      const moved = (p.outline ?? []).map(([x, y]) => [x + p.cx, y + p.cy] as Pt);
      return c > 0 ? offsetPolygon(moved, c) : moved;
    }
  }
}

/** Centres of the notch circles, on the pocket edge. */
export function notchCentres(p: Placement): Pt[] {
  const hw = p.pocketW / 2, hd = p.pocketD / 2;
  switch (p.notch) {
    case 'left':
      return [[p.cx - hw, p.cy]];
    case 'right':
      return [[p.cx + hw, p.cy]];
    case 'top':
      return [[p.cx, p.cy - hd]];
    case 'bottom':
      return [[p.cx, p.cy + hd]];
    case 'sides':
      return [[p.cx - hw, p.cy], [p.cx + hw, p.cy]];
    default:
      return [];
  }
}

/** Full pocket outline: base pocket plus finger notches, grown by `extra`. */
export function pocketPolygon(p: Placement, extra = 0): Pt[] {
  const base = basePocket(p, extra);
  const notches = notchCentres(p).map(([x, y]) => circlePts(x, y, p.notchRadius + extra, 48));
  return clean(notches.length ? unionPolygons([base, ...notches]) : base);
}

/** Outline inside the ledge of a stepped pocket, plus notches. */
export function stepPolygon(p: Placement): Pt[] {
  const inner = offsetPolygon(basePocket(p), -p.stepWidth);
  if (inner.length < 3) return pocketPolygon(p);
  const notches = notchCentres(p).map(([x, y]) => circlePts(x, y, p.notchRadius, 48));
  return clean(notches.length ? unionPolygons([inner, ...notches]) : inner);
}

/** Floor cut-out under a pocket, leaving a ledge of `ledge` mm. Empty when too small. */
export function cutoutPolygon(p: Placement, ledge: number): Pt[] {
  const support = p.stepWidth > 0 ? offsetPolygon(basePocket(p), -p.stepWidth) : basePocket(p);
  const cut = offsetPolygon(support, -ledge);
  if (cut.length < 3) return [];
  const b = bounds(cut);
  if (b.maxX - b.minX < 6 || b.maxY - b.minY < 6) return [];
  return clean(cut);
}

/** The item's own outline (no clearance), for drawings. */
export function itemPolygon(p: Placement): Pt[] {
  return basePocket(p, -p.clearance);
}

/** Smallest distance from a point to the pocket (with notches), negative if inside. */
export function distanceToPocket(x: number, y: number, p: Placement): number {
  let d: number;
  if (p.shape === 'circle') d = Math.hypot(x - p.cx, y - p.cy) - p.pocketW / 2;
  else {
    const dx = Math.max(Math.abs(x - p.cx) - p.pocketW / 2, 0);
    const dy = Math.max(Math.abs(y - p.cy) - p.pocketD / 2, 0);
    d = dx === 0 && dy === 0 ? -1 : Math.hypot(dx, dy);
  }
  for (const [nx, ny] of notchCentres(p)) d = Math.min(d, Math.hypot(x - nx, y - ny) - p.notchRadius);
  return d;
}

/** Axis-aligned box around the pocket and its notches. */
export function pocketBox(p: Placement): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = p.cx - p.pocketW / 2, maxX = p.cx + p.pocketW / 2, minY = p.cy - p.pocketD / 2, maxY = p.cy + p.pocketD / 2;
  for (const [nx, ny] of notchCentres(p)) {
    minX = Math.min(minX, nx - p.notchRadius);
    maxX = Math.max(maxX, nx + p.notchRadius);
    minY = Math.min(minY, ny - p.notchRadius);
    maxY = Math.max(maxY, ny + p.notchRadius);
  }
  return { minX, minY, maxX, maxY };
}

/** Is a point at least `margin` inside a rounded rectangle? */
export function insideRoundedRect(x: number, y: number, L: number, T: number, R: number, B: number, r: number, margin: number): boolean {
  if (x < L + margin || x > R - margin || y < T + margin || y > B - margin) return false;
  // Insetting by margin leaves a rounded rectangle with radius r - margin.
  if (r <= margin) return true;
  const cx = Math.min(Math.max(x, L + r), R - r);
  const cy = Math.min(Math.max(y, T + r), B - r);
  return Math.hypot(x - cx, y - cy) <= r - margin + 1e-9;
}
