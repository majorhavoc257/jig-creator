import * as THREE from 'three';
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js';
import { strToU8, zipSync } from 'fflate';
import type { JigItem, Layout, LaserProfile, Placement } from './types';
import { buildJigGeometry, buildTestRing, type JigBuildOptions } from './geometry';
import { itemPolygon } from './shapes';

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

/** One indexed mesh (vertices welded) per solid, in Z-up millimetres. */
function meshXml(geo: THREE.BufferGeometry): string {
  const g = toZUp(geo);
  const pos = g.getAttribute('position');
  const index = g.getIndex();
  const map = new Map<string, number>();
  const verts: string[] = [];
  const tris: string[] = [];
  const vid = (i: number) => {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const key = `${x.toFixed(4)},${y.toFixed(4)},${z.toFixed(4)}`;
    let id = map.get(key);
    if (id === undefined) {
      id = verts.length;
      map.set(key, id);
      verts.push(`<vertex x="${fmt(x)}" y="${fmt(y)}" z="${fmt(z)}"/>`);
    }
    return id;
  };
  const count = index ? index.count : pos.count;
  for (let t = 0; t + 2 < count; t += 3) {
    const a = vid(index ? index.getX(t) : t), b = vid(index ? index.getX(t + 1) : t + 1), c = vid(index ? index.getX(t + 2) : t + 2);
    if (a === b || b === c || a === c) continue;
    tris.push(`<triangle v1="${a}" v2="${b}" v3="${c}"/>`);
  }
  return `<mesh><vertices>${verts.join('')}</vertices><triangles>${tris.join('')}</triangles></mesh>`;
}

export interface ThreeMfMeta {
  title: string;
  description: string;
}

/**
 * A 3MF package with the jig as one object made of several parts, placed on
 * the plate's centre. Bambu Studio and other slicers open it as one object.
 */
export function jig3mf(layout: Layout, options: JigBuildOptions, meta: ThreeMfMeta, plate = { w: 256, d: 256 }): Uint8Array {
  const solids = buildJigGeometry(layout, options);
  const parts = solids.map((g, i) => `<object id="${i + 1}" type="model">${meshXml(g)}</object>`);
  const groupId = solids.length + 1;
  const components = solids.map((_, i) => `<component objectid="${i + 1}"/>`).join('');
  // Jig spans x 0..W and y -D..0 after toZUp; move its centre to the plate centre.
  const tx = plate.w / 2 - layout.plateWidth / 2;
  const ty = plate.d / 2 + layout.plateDepth / 2;
  const model = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
  <metadata name="Title">${escapeXml(meta.title)}</metadata>
  <metadata name="Designer">Jig Creator</metadata>
  <metadata name="Description">${escapeXml(meta.description)}</metadata>
  <metadata name="Application">Jig Creator</metadata>
  <resources>
    ${parts.join('\n    ')}
    <object id="${groupId}" name="${escapeXml(meta.title)}" type="model"><components>${components}</components></object>
  </resources>
  <build><item objectid="${groupId}" transform="1 0 0 0 1 0 0 0 1 ${fmt(tx)} ${fmt(ty)} 0"/></build>
</model>`;
  const files = {
    '[Content_Types].xml': strToU8(`<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>
</Types>`),
    '_rels/.rels': strToU8(`<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>
</Relationships>`),
    '3D/3dmodel.model': strToU8(model),
  };
  return zipSync(files, { level: 6 });
}

export function exportJig3mf(layout: Layout, options: JigBuildOptions, meta: ThreeMfMeta, plate: { w: number; d: number }) {
  const data = jig3mf(layout, options, meta, plate);
  download(`${safeName(meta.title)}.3mf`, data.buffer as ArrayBuffer, 'model/3mf');
}

function itemOutlineSvg(p: Placement, ox: number, oy: number): string {
  const cx = p.cx + ox, cy = p.cy + oy;
  if (p.shape === 'circle') return `<circle cx="${fmt(cx)}" cy="${fmt(cy)}" r="${fmt(p.itemW / 2)}"/>`;
  if (p.shape === 'custom') {
    const pts = itemPolygon(p).map(([x, y]) => `${fmt(x + ox)},${fmt(y + oy)}`).join(' ');
    return `<polygon points="${pts}"/>`;
  }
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
    <rect x="${fmt(ox)}" y="${fmt(oy)}" width="${fmt(layout.plateWidth)}" height="${fmt(layout.plateDepth)}" rx="${fmt(layout.cornerRadius)}"/>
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
