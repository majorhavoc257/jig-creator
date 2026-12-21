import * as THREE from 'three';
import { SVGLoader } from 'three/examples/jsm/loaders/SVGLoader.js';
import DxfParser from 'dxf-parser';
import { bounds, clean, signedArea } from './shapes';
import type { Pt } from './types';

/**
 * Turns an SVG or DXF file into one closed outline, in millimetres, centred
 * on 0,0, Y down. Uses the largest closed shape in the file.
 */
export interface ImportedOutline {
  outline: Pt[];
  width: number;
  depth: number;
}

function centre(pts: Pt[]): ImportedOutline {
  const b = bounds(pts);
  const cx = (b.minX + b.maxX) / 2, cy = (b.minY + b.maxY) / 2;
  const outline = clean(pts.map(([x, y]) => [x - cx, y - cy] as Pt), 0.05);
  return { outline, width: b.maxX - b.minX, depth: b.maxY - b.minY };
}

function simplify(pts: Pt[], max = 400): Pt[] {
  if (pts.length <= max) return pts;
  const step = pts.length / max;
  const out: Pt[] = [];
  for (let i = 0; i < max; i++) out.push(pts[Math.floor(i * step)]);
  return out;
}

/** Millimetres per SVG user unit, from the root width attribute and viewBox. */
function svgScale(doc: Document): number {
  const svg = doc.documentElement;
  const width = svg.getAttribute('width') ?? '';
  const viewBox = (svg.getAttribute('viewBox') ?? '').split(/[\s,]+/).map(Number);
  const m = width.match(/^([\d.]+)\s*(mm|cm|in|px|pt)?$/);
  const unitMm: Record<string, number> = { mm: 1, cm: 10, in: 25.4, px: 25.4 / 96, pt: 25.4 / 72 };
  if (m && viewBox.length === 4 && viewBox[2] > 0) {
    const physical = Number(m[1]) * unitMm[m[2] ?? 'px'];
    return physical / viewBox[2];
  }
  // No physical size: assume CSS pixels.
  return 25.4 / 96;
}

export function parseSvg(text: string): ImportedOutline {
  const loader = new SVGLoader();
  const data = loader.parse(text);
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
  const scale = svgScale(doc);
  let best: Pt[] = [];
  let bestArea = 0;
  for (const path of data.paths) {
    for (const shape of SVGLoader.createShapes(path)) {
      const pts = shape.getPoints(24).map((p: THREE.Vector2) => [p.x * scale, p.y * scale] as Pt);
      const area = Math.abs(signedArea(pts));
      if (area > bestArea) {
        bestArea = area;
        best = pts;
      }
    }
  }
  if (best.length < 3) throw new Error('No closed shape found in the SVG.');
  return centre(simplify(best));
}

interface DxfVertex {
  x: number;
  y: number;
  bulge?: number;
}

interface DxfEntity {
  type: string;
  vertices?: DxfVertex[];
  shape?: boolean;
  closed?: boolean;
  center?: { x: number; y: number };
  radius?: number;
  majorAxisEndPoint?: { x: number; y: number };
  axisRatio?: number;
  controlPoints?: DxfVertex[];
}

/** Points along a DXF bulge arc from a to b (exclusive). Bulge = tan(sweep / 4), positive is counter-clockwise. */
function bulgeArc(a: DxfVertex, b: DxfVertex, bulge: number, out: Pt[]) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const chord = Math.hypot(dx, dy);
  if (chord < 1e-9) return;
  const sweep = 4 * Math.atan(bulge);
  // Centre sits on the chord's left normal at this distance from its midpoint.
  const h = (chord * (1 - bulge * bulge)) / (4 * bulge);
  const cx = (a.x + b.x) / 2 - (dy / chord) * h;
  const cy = (a.y + b.y) / 2 + (dx / chord) * h;
  const r = Math.hypot(a.x - cx, a.y - cy);
  const a0 = Math.atan2(a.y - cy, a.x - cx);
  const steps = Math.max(4, Math.ceil(Math.abs(sweep) / (Math.PI / 24)));
  for (let i = 1; i < steps; i++) {
    const t = a0 + (sweep * i) / steps;
    out.push([cx + r * Math.cos(t), cy + r * Math.sin(t)]);
  }
}

export function parseDxf(text: string): ImportedOutline {
  const parser = new DxfParser();
  const dxf = parser.parseSync(text) as unknown as { entities: DxfEntity[] } | null;
  if (!dxf) throw new Error('Could not read the DXF file.');
  const candidates: Pt[][] = [];
  for (const e of dxf.entities) {
    if ((e.type === 'LWPOLYLINE' || e.type === 'POLYLINE') && e.vertices && e.vertices.length >= 3) {
      const pts: Pt[] = [];
      const v = e.vertices;
      for (let i = 0; i < v.length; i++) {
        pts.push([v[i].x, v[i].y]);
        const next = v[(i + 1) % v.length];
        if (v[i].bulge && (i < v.length - 1 || e.shape || e.closed)) bulgeArc(v[i], next, v[i].bulge as number, pts);
      }
      candidates.push(pts);
    } else if (e.type === 'CIRCLE' && e.center && e.radius) {
      const pts: Pt[] = [];
      for (let i = 0; i < 72; i++) {
        const a = (i / 72) * Math.PI * 2;
        pts.push([e.center.x + e.radius * Math.cos(a), e.center.y + e.radius * Math.sin(a)]);
      }
      candidates.push(pts);
    } else if (e.type === 'ELLIPSE' && e.center && e.majorAxisEndPoint && e.axisRatio) {
      const mx = e.majorAxisEndPoint.x, my = e.majorAxisEndPoint.y;
      const ra = Math.hypot(mx, my), rb = ra * e.axisRatio, rot = Math.atan2(my, mx);
      const pts: Pt[] = [];
      for (let i = 0; i < 72; i++) {
        const a = (i / 72) * Math.PI * 2;
        const x = ra * Math.cos(a), y = rb * Math.sin(a);
        pts.push([e.center.x + x * Math.cos(rot) - y * Math.sin(rot), e.center.y + x * Math.sin(rot) + y * Math.cos(rot)]);
      }
      candidates.push(pts);
    } else if (e.type === 'SPLINE' && e.controlPoints && e.controlPoints.length >= 3) {
      candidates.push(e.controlPoints.map((p) => [p.x, p.y] as Pt));
    }
  }
  let best: Pt[] = [];
  let bestArea = 0;
  for (const c of candidates) {
    const a = Math.abs(signedArea(c));
    if (a > bestArea) {
      bestArea = a;
      best = c;
    }
  }
  if (best.length < 3) throw new Error('No closed polyline, circle or ellipse found in the DXF. Join the outline into one closed polyline and try again.');
  // DXF is Y up; flip to Y down.
  return centre(simplify(best.map(([x, y]) => [x, -y] as Pt)));
}

export async function importOutline(file: File): Promise<ImportedOutline> {
  const text = await file.text();
  if (/\.dxf$/i.test(file.name)) return parseDxf(text);
  return parseSvg(text);
}
