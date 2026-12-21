import * as THREE from 'three';
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js';
import type { JigItem, Layout, LaserProfile, Placement } from './types';
import { buildJigGeometry, buildTestRing, type JigBuildOptions } from './geometry';

export function download(name: string, data: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function safeName(name: string): string {
  return name.trim().replace(/[^a-z0-9-_]+/gi, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'jig';
}

/**
 * Converts three.js Y-up geometry to Z-up for slicers. A +90 degree turn about X
 * maps (x, up, jigY) to (x, -jigY, up), so the slicer's top view matches the
 * app's top view with the jig's back edge at the top.
 */
function toZUp(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = geo.clone();
  g.rotateX(Math.PI / 2);
  g.computeVertexNormals();
  return g;
}

function stlFrom(geometries: THREE.BufferGeometry[]): DataView {
  const group = new THREE.Group();
  for (const g of geometries) group.add(new THREE.Mesh(toZUp(g)));
  group.updateMatrixWorld(true);
  return new STLExporter().parse(group, { binary: true }) as DataView;
}

export function jigStl(layout: Layout, options: JigBuildOptions): DataView {
  return stlFrom(buildJigGeometry(layout, options));
}

export function exportJigStl(layout: Layout, options: JigBuildOptions, name: string) {
  const data = jigStl(layout, options);
  download(`${safeName(name)}.stl`, data.buffer as ArrayBuffer, 'model/stl');
}

export function exportTestRingStl(p: Placement, itemName: string) {
  const data = stlFrom([buildTestRing(p)]);
  download(`${safeName(itemName)}-test-ring.stl`, data.buffer as ArrayBuffer, 'model/stl');
}

function fmt(v: number): string {
  return (Math.round(v * 1000) / 1000).toString();
}

function escapeXml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!);
}

function itemOutlineSvg(p: Placement, ox: number, oy: number): string {
  const cx = p.cx + ox, cy = p.cy + oy;
  if (p.shape === 'circle') return `<circle cx="${fmt(cx)}" cy="${fmt(cy)}" r="${fmt(p.itemW / 2)}"/>`;
  const r = p.shape === 'rounded' ? p.itemCornerRadius : 0;
  return `<rect x="${fmt(cx - p.itemW / 2)}" y="${fmt(cy - p.itemD / 2)}" width="${fmt(p.itemW)}" height="${fmt(p.itemD)}" rx="${fmt(r)}"/>`;
}

/**
 * A work-area sized SVG in millimetres, with the jig where the app placed it
 * on the bed (screwed down, or pushed into the top-left corner at the margin).
 */
export function placementSvg(layout: Layout, laser: LaserProfile, items: JigItem[]): string {
  const ox = layout.offsetX, oy = layout.offsetY;
  const names = new Map(items.map((i) => [i.id, i.name]));
  const outlines = layout.placements.map((p) => itemOutlineSvg(p, ox, oy)).join('\n    ');
  const crosses = layout.placements
    .map((p) => {
      const cx = p.cx + ox, cy = p.cy + oy, s = 3;
      return `<path d="M${fmt(cx - s)} ${fmt(cy)}H${fmt(cx + s)}M${fmt(cx)} ${fmt(cy - s)}V${fmt(cy + s)}"/>`;
    })
    .join('\n    ');
  const labels = layout.placements
    .map((p, i) => `<!-- ${i + 1}: ${escapeXml(names.get(p.itemId) ?? 'item')} at (${fmt(p.cx + ox)}, ${fmt(p.cy + oy)}) mm -->`)
    .join('\n  ');
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${laser.bedWidth}mm" height="${laser.bedDepth}mm" viewBox="0 0 ${laser.bedWidth} ${laser.bedDepth}">
  <!-- Jig Creator placement template for ${escapeXml(laser.name)}. Delete the jig outline and centre marks before engraving. -->
  ${labels}
  <g id="jig-outline" fill="none" stroke="#888888" stroke-width="0.2">
    <rect x="${fmt(ox)}" y="${fmt(oy)}" width="${fmt(layout.plateWidth)}" height="${fmt(layout.plateDepth)}"/>
  </g>
  <g id="item-outlines" fill="none" stroke="#0066ff" stroke-width="0.2">
    ${outlines}
  </g>
  <g id="centre-marks" fill="none" stroke="#ff0000" stroke-width="0.2">
    ${crosses}
  </g>
</svg>
`;
}

/**
 * The bed's screw hole grid as a work-area sized SVG. Frame or engrave it at
 * low power on paper to check that the grid in the app matches the real holes.
 */
export function holeGridSvg(laser: LaserProfile, shiftX: number, shiftY: number): string {
  const g = laser.mountGrid;
  if (!g) return '';
  const ox = g.originX + shiftX, oy = g.originY + shiftY;
  const marks: string[] = [];
  const first = (o: number) => o - Math.floor(o / g.pitch) * g.pitch;
  for (let x = first(ox); x <= laser.bedWidth + 1e-6; x += g.pitch)
    for (let y = first(oy); y <= laser.bedDepth + 1e-6; y += g.pitch) {
      marks.push(`<circle cx="${fmt(x)}" cy="${fmt(y)}" r="2"/><path d="M${fmt(x - 4)} ${fmt(y)}H${fmt(x + 4)}M${fmt(x)} ${fmt(y - 4)}V${fmt(y + 4)}"/>`);
    }
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${laser.bedWidth}mm" height="${laser.bedDepth}mm" viewBox="0 0 ${laser.bedWidth} ${laser.bedDepth}">
  <!-- Jig Creator hole grid check for ${escapeXml(laser.name)}: ${g.thread} holes on ${g.pitch} mm centres. Each cross should sit over a tapped hole. -->
  <g id="hole-grid" fill="none" stroke="#ff0000" stroke-width="0.2">
    ${marks.join('\n    ')}
  </g>
</svg>
`;
}
