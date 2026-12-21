import { bounds, distanceToPocket, insideRoundedRect, notchCentres, pocketBox, rotateCW } from './shapes';
import { measureText } from './text';
import type { JigItem, JigProject, Layout, MountHole, NotchSide, Placement, Profiles, Pt, TextMark } from './types';

/** A pocket waiting to be placed. `w`/`d` is its footprint, including notches. */
interface Pocket {
  item: JigItem;
  copy: number;
  w: number;
  d: number;
  /** Pocket size without notches, unrotated. */
  pw: number;
  pd: number;
  /** Pocket centre relative to the footprint centre, unrotated. */
  ox: number;
  oy: number;
  clearance: number;
}

interface Spot {
  pocket: Pocket;
  /** Footprint centre, relative to the top-left of the packing region. */
  cx: number;
  cy: number;
  rotated: boolean;
}

interface PackResult {
  spots: Spot[];
  unplaced: Pocket[];
}

const EPS = 1e-6;

export function keyOf(itemId: string, copy: number): string {
  return `${itemId}:${copy}`;
}

/** Item size without clearance, before rotation. */
export function itemSize(item: JigItem): { w: number; d: number } {
  if (item.shape === 'circle') return { w: item.diameter, d: item.diameter };
  return { w: item.width, d: item.depth };
}

export function pocketSize(item: JigItem, clearance: number): { w: number; d: number } {
  const s = itemSize(item);
  return { w: s.w + 2 * clearance, d: s.d + 2 * clearance };
}

export function itemClearance(item: JigItem, filamentClearance: number): number {
  return item.clearance ?? filamentClearance;
}

function makePocket(item: JigItem, copy: number, clearance: number): Pocket {
  const { w: pw, d: pd } = pocketSize(item, clearance);
  const r = item.notch === 'none' ? 0 : Math.max(0, item.notchRadius);
  let w = pw, d = pd, ox = 0, oy = 0;
  switch (item.notch) {
    case 'left': w += r; ox = r / 2; break;
    case 'right': w += r; ox = -r / 2; break;
    case 'top': d += r; oy = r / 2; break;
    case 'bottom': d += r; oy = -r / 2; break;
    case 'sides': w += 2 * r; break;
  }
  return { item, copy, w, d, pw, pd, ox, oy, clearance };
}

const NOTCH_CW: Record<NotchSide, NotchSide> = { none: 'none', left: 'top', top: 'right', right: 'bottom', bottom: 'left', sides: 'sides' };

/**
 * Rectangular grid of identical pockets. When everything fits, picks the
 * column count with the smallest footprint so a few items stay compact.
 */
export function gridPack(pockets: Pocket[], W: number, H: number, gap: number, allowRotate: boolean): PackResult {
  const first = pockets[0];
  const orientations: Array<{ w: number; d: number; rotated: boolean }> = [{ w: first.w, d: first.d, rotated: false }];
  if (allowRotate && Math.abs(first.w - first.d) > EPS) orientations.push({ w: first.d, d: first.w, rotated: true });

  const n = pockets.length;
  let best: { cols: number; rows: number; w: number; d: number; rotated: boolean; placed: number; area: number; aspect: number } | null = null;

  for (const o of orientations) {
    const maxCols = Math.floor((W + gap + EPS) / (o.w + gap));
    const maxRows = Math.floor((H + gap + EPS) / (o.d + gap));
    if (maxCols < 1 || maxRows < 1) continue;
    const capacity = maxCols * maxRows;
    if (n > capacity) {
      const cand = { cols: maxCols, rows: maxRows, ...o, placed: capacity, area: Infinity, aspect: 0 };
      if (!best || cand.placed > best.placed) best = cand;
      continue;
    }
    for (let cols = 1; cols <= maxCols; cols++) {
      const rows = Math.ceil(n / cols);
      if (rows > maxRows) continue;
      const bw = cols * o.w + (cols - 1) * gap;
      const bd = rows * o.d + (rows - 1) * gap;
      const cand = { cols, rows, ...o, placed: n, area: bw * bd, aspect: Math.abs(bw - bd) };
      if (
        !best ||
        cand.placed > best.placed ||
        (cand.placed === best.placed && (cand.area < best.area - EPS || (Math.abs(cand.area - best.area) <= EPS && cand.aspect < best.aspect)))
      ) {
        best = cand;
      }
    }
  }

  if (!best) return { spots: [], unplaced: [...pockets] };
  const spots: Spot[] = [];
  for (let i = 0; i < best.placed; i++) {
    const col = i % best.cols;
    const row = Math.floor(i / best.cols);
    spots.push({
      pocket: pockets[i],
      cx: col * (best.w + gap) + best.w / 2,
      cy: row * (best.d + gap) + best.d / 2,
      rotated: best.rotated,
    });
  }
  return { spots, unplaced: pockets.slice(best.placed) };
}

/** Hexagonal (staggered) packing for identical circles. Tries both row directions. */
export function hexPack(pockets: Pocket[], W: number, H: number, gap: number): PackResult {
  const p = pockets[0].w;
  const s = p + gap;
  // A hair over the exact value so rounding never pulls rows closer than one wall.
  const rowStep = (s * Math.sqrt(3)) / 2 + 0.002;

  const centres = (width: number, height: number): Array<[number, number]> => {
    const out: Array<[number, number]> = [];
    if (width + EPS < p || height + EPS < p) return out;
    const rows = Math.floor((height - p + EPS) / rowStep) + 1;
    for (let r = 0; r < rows; r++) {
      const off = r % 2 === 1 ? s / 2 : 0;
      if (width - p - off < -EPS) continue;
      const count = Math.floor((width - p - off + EPS) / s) + 1;
      for (let c = 0; c < count; c++) out.push([off + c * s + p / 2, r * rowStep + p / 2]);
    }
    return out;
  };

  const a = centres(W, H);
  const b = centres(H, W).map(([x, y]) => [y, x] as [number, number]);
  const pts = b.length > a.length ? b : a;
  const placed = Math.min(pts.length, pockets.length);
  const spots: Spot[] = [];
  for (let i = 0; i < placed; i++) spots.push({ pocket: pockets[i], cx: pts[i][0], cy: pts[i][1], rotated: false });
  return { spots, unplaced: pockets.slice(placed) };
}

/**
 * MaxRects packing (best short side fit) for mixed sizes, largest first,
 * with 90 degree rotation. The gap is handled by growing every pocket and
 * the region by one gap, so neighbours end up exactly one wall apart.
 */
export function mixedPack(pockets: Pocket[], W: number, H: number, gap: number): PackResult {
  type Rect = { x: number; y: number; w: number; h: number };
  let free: Rect[] = [{ x: 0, y: 0, w: W + gap, h: H + gap }];
  const spots: Spot[] = [];
  const unplaced: Pocket[] = [];
  const order = [...pockets].sort((a, b) => b.w * b.d - a.w * a.d || Math.max(b.w, b.d) - Math.max(a.w, a.d));

  for (const pk of order) {
    const canRotate = canRotateItem(pk.item) && Math.abs(pk.w - pk.d) > EPS;
    const options = [{ w: pk.w + gap, h: pk.d + gap, rotated: false }];
    if (canRotate) options.push({ w: pk.d + gap, h: pk.w + gap, rotated: true });

    let best: { r: Rect; rotated: boolean; short: number; long: number } | null = null;
    for (const f of free) {
      for (const o of options) {
        if (o.w > f.w + EPS || o.h > f.h + EPS) continue;
        const short = Math.min(f.w - o.w, f.h - o.h);
        const long = Math.max(f.w - o.w, f.h - o.h);
        if (
          !best ||
          short < best.short - EPS ||
          (Math.abs(short - best.short) <= EPS && (long < best.long - EPS || (Math.abs(long - best.long) <= EPS && f.y + f.x < best.r.y + best.r.x)))
        ) {
          best = { r: { x: f.x, y: f.y, w: o.w, h: o.h }, rotated: o.rotated, short, long };
        }
      }
    }
    if (!best) {
      unplaced.push(pk);
      continue;
    }
    const used = best.r;
    spots.push({ pocket: pk, cx: used.x + (used.w - gap) / 2, cy: used.y + (used.h - gap) / 2, rotated: best.rotated });

    const next: Rect[] = [];
    for (const f of free) {
      if (used.x >= f.x + f.w - EPS || used.x + used.w <= f.x + EPS || used.y >= f.y + f.h - EPS || used.y + used.h <= f.y + EPS) {
        next.push(f);
        continue;
      }
      if (used.x > f.x + EPS) next.push({ x: f.x, y: f.y, w: used.x - f.x, h: f.h });
      if (used.x + used.w < f.x + f.w - EPS) next.push({ x: used.x + used.w, y: f.y, w: f.x + f.w - used.x - used.w, h: f.h });
      if (used.y > f.y + EPS) next.push({ x: f.x, y: f.y, w: f.w, h: used.y - f.y });
      if (used.y + used.h < f.y + f.h - EPS) next.push({ x: f.x, y: used.y + used.h, w: f.w, h: f.y + f.h - used.y - used.h });
    }
    free = next.filter(
      (a, i) =>
        !next.some(
          (b, j) =>
            j !== i &&
            a.x >= b.x - EPS && a.y >= b.y - EPS && a.x + a.w <= b.x + b.w + EPS && a.y + a.h <= b.y + b.h + EPS &&
            (j < i || a.x !== b.x || a.y !== b.y || a.w !== b.w || a.h !== b.h),
        ),
    );
  }
  return { spots, unplaced };
}

function canRotateItem(item: JigItem): boolean {
  return item.shape !== 'circle' || item.notch !== 'none';
}

/** Turns a packed footprint into a pocket placement, shifted by (dx, dy). */
function toPlacement(pk: Pocket, fx: number, fy: number, rotated: boolean, defaultDepth: number): Placement {
  const { item } = pk;
  const base = itemSize(item);
  let ox = pk.ox, oy = pk.oy;
  let notch = item.notch;
  let outline = item.shape === 'custom' ? item.outline : undefined;
  if (rotated) {
    [ox, oy] = rotateCW([ox, oy]);
    notch = NOTCH_CW[notch];
    outline = outline?.map(rotateCW);
  }
  const itemRadius = item.shape === 'rounded' ? Math.min(item.cornerRadius, base.w / 2, base.d / 2) : 0;
  return {
    key: keyOf(item.id, pk.copy),
    itemId: item.id,
    copy: pk.copy,
    shape: item.shape,
    cx: fx + ox,
    cy: fy + oy,
    pocketW: rotated ? pk.pd : pk.pw,
    pocketD: rotated ? pk.pw : pk.pd,
    itemW: rotated ? base.d : base.w,
    itemD: rotated ? base.w : base.d,
    itemCornerRadius: itemRadius,
    pocketCornerRadius: item.shape === 'rounded' ? itemRadius + pk.clearance : 0,
    outline,
    clearance: pk.clearance,
    rotated,
    height: item.height,
    depth: Math.max(0.4, item.pocketDepth ?? defaultDepth),
    notch,
    notchRadius: notch === 'none' ? 0 : item.notchRadius,
    stepWidth: item.tilt > 0 ? 0 : Math.max(0, item.stepWidth),
    stepHeight: item.tilt > 0 ? 0 : Math.max(0, item.stepHeight),
    tilt: Math.max(0, item.tilt),
    tiltAxis: item.tiltAxis,
  };
}

/** Footprint box of a placement (pocket plus notches). */
function footprint(p: Placement) {
  return pocketBox(p);
}

export function computeLayout(project: JigProject, profiles: Profiles): Layout {
  const { settings } = project;
  const laser = profiles.lasers.find((l) => l.id === settings.laserId) ?? profiles.lasers[0];
  const printer = profiles.printers.find((p) => p.id === settings.printerId) ?? profiles.printers[0];
  const filament = profiles.filaments.find((f) => f.id === settings.filamentId) ?? profiles.filaments[0];
  const warnings: string[] = [];

  const maxWidth = Math.min(laser.bedWidth - 2 * laser.margin, printer.plateWidth - 2 * printer.margin);
  const maxDepth = Math.min(laser.bedDepth - 2 * laser.margin, printer.plateDepth - 2 * printer.margin);
  const gap = Math.max(0.8, settings.wall);
  const regionW = maxWidth - 2 * gap;
  const regionH = maxDepth - 2 * gap;
  const grid = settings.mountHoles ? laser.mountGrid : undefined;
  if (settings.mountHoles && !grid) warnings.push(`${laser.name} has no screw hole grid set, so no mounting holes were added.`);
  const headR = settings.screwHeadDiameter / 2;

  const pocketChamfer = Math.max(0, Math.min(settings.pocketChamfer, (gap - 0.8) / 2));
  const cornerRadius = Math.max(0, Math.min(settings.cornerRadius, (gap * Math.SQRT2 - 0.8) / (Math.SQRT2 - 1)));
  // Material to keep around screw counterbores: away from pockets and from the jig edge.
  const holeWall = 1.2 + pocketChamfer;

  const pockets: Pocket[] = [];
  for (const item of project.items) {
    if (item.shape === 'custom' && !(item.outline && item.outline.length >= 3)) continue;
    const clearance = itemClearance(item, filament.clearance);
    for (let copy = 0; copy < Math.max(0, Math.floor(item.quantity)); copy++) pockets.push(makePocket(item, copy, clearance));
  }

  let strategy: Layout['strategy'] = 'empty';
  let rel: Placement[] = [];
  let unplaced: Pocket[] = [];
  let groupBounds = { minX: 0, minY: 0, maxX: 0, maxY: 0 };

  // Manual positions are in work-area coordinates.
  const manual = project.manual;
  let manualPlaced: Placement[] | null = null;

  if (manual && pockets.length) {
    strategy = 'manual';
    manualPlaced = [];
    const pending: Pocket[] = [];
    for (const pk of pockets) {
      const pos = manual.positions[keyOf(pk.item.id, pk.copy)];
      if (!pos) {
        pending.push(pk);
        continue;
      }
      const pl = toPlacement(pk, 0, 0, pos.rotated, settings.pocketDepth);
      // Stored position is the pocket centre; keep the footprint inside the bed.
      const fp = footprint(pl);
      const minCx = laser.margin + gap + (pl.cx - fp.minX);
      const maxCx = laser.bedWidth - laser.margin - gap - (fp.maxX - pl.cx);
      const minCy = laser.margin + gap + (pl.cy - fp.minY);
      const maxCy = laser.bedDepth - laser.margin - gap - (fp.maxY - pl.cy);
      const x = Math.min(Math.max(pos.x, minCx), Math.max(minCx, maxCx));
      const y = Math.min(Math.max(pos.y, minCy), Math.max(minCy, maxCy));
      manualPlaced.push({ ...pl, cx: x, cy: y });
    }
    // New pockets go into the first free spot.
    for (const pk of pending) {
      const spot = findFreeSpot(pk, manualPlaced, gap, laser.margin, laser.margin, laser.margin + maxWidth, laser.margin + maxDepth, settings.pocketDepth);
      if (spot) manualPlaced.push(spot);
      else unplaced.push(pk);
    }
    for (let i = 0; i < manualPlaced.length; i++)
      for (let j = i + 1; j < manualPlaced.length; j++) {
        const a = footprint(manualPlaced[i]), b = footprint(manualPlaced[j]);
        if (a.minX < b.maxX + gap - 0.01 && b.minX < a.maxX + gap - 0.01 && a.minY < b.maxY + gap - 0.01 && b.minY < a.maxY + gap - 0.01) {
          warnings.push('Some pockets are closer than the wall thickness. Drag them apart or press Auto-arrange.');
          i = manualPlaced.length;
          break;
        }
      }
  } else if (pockets.length && regionW > 0 && regionH > 0) {
    const firstItem = pockets[0].item;
    const sameSize = pockets.every(
      (pk) =>
        pk.item.id === firstItem.id ||
        (pk.item.shape === firstItem.shape && pk.item.shape !== 'custom' && Math.abs(pk.w - pockets[0].w) < EPS && Math.abs(pk.d - pockets[0].d) < EPS && Math.abs(pk.ox - pockets[0].ox) < EPS && Math.abs(pk.oy - pockets[0].oy) < EPS && pk.item.notch === firstItem.notch),
    );
    let result: PackResult;
    if (sameSize) {
      const isPlainCircle = firstItem.shape === 'circle' && firstItem.notch === 'none';
      const g = gridPack(pockets, regionW, regionH, gap, canRotateItem(firstItem));
      strategy = 'grid';
      result = g;
      if (isPlainCircle && g.unplaced.length) {
        const hex = hexPack(pockets, regionW, regionH, gap);
        if (hex.spots.length > g.spots.length) {
          strategy = 'hex';
          result = hex;
        }
      }
    } else {
      strategy = 'mixed';
      result = mixedPack(pockets, regionW, regionH, gap);
    }
    unplaced = result.unplaced;
    rel = result.spots.map((s) => toPlacement(s.pocket, s.cx, s.cy, s.rotated, settings.pocketDepth));
  } else if (pockets.length) {
    unplaced = pockets;
  }

  const working = manualPlaced ?? rel;
  if (working.length) {
    groupBounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    for (const p of working) {
      const b = footprint(p);
      groupBounds.minX = Math.min(groupBounds.minX, b.minX);
      groupBounds.minY = Math.min(groupBounds.minY, b.minY);
      groupBounds.maxX = Math.max(groupBounds.maxX, b.maxX);
      groupBounds.maxY = Math.max(groupBounds.maxY, b.maxY);
    }
  }
  const hasSpots = working.length > 0;
  const boundsW = hasSpots ? groupBounds.maxX - groupBounds.minX : 0;
  const boundsH = hasSpots ? groupBounds.maxY - groupBounds.minY : 0;
  // Pockets relative to the top-left of the pocket group.
  const local = working.map((p) => ({ ...p, cx: p.cx - groupBounds.minX, cy: p.cy - groupBounds.minY }));

  let plateWidth: number, plateDepth: number, groupX: number, groupY: number;
  let offsetX = laser.margin;
  let offsetY = laser.margin;
  let mountHoles: MountHole[] = [];
  const full = settings.plateMode === 'max' || !hasSpots;

  if (full) {
    plateWidth = maxWidth;
    plateDepth = maxDepth;
    groupX = (maxWidth - boundsW) / 2;
    groupY = (maxDepth - boundsH) / 2;
  } else {
    plateWidth = boundsW + 2 * gap;
    plateDepth = boundsH + 2 * gap;
    groupX = gap;
    groupY = gap;
  }
  if (manualPlaced && hasSpots) {
    // The group stays where the user put it.
    if (full) {
      groupX = groupBounds.minX - offsetX;
      groupY = groupBounds.minY - offsetY;
    } else {
      offsetX = groupBounds.minX - gap;
      offsetY = groupBounds.minY - gap;
    }
    if (plateWidth > maxWidth + 0.01 || plateDepth > maxDepth + 0.01) warnings.push('The jig is bigger than the bed or print plate allows. Drag pockets closer together.');
  }

  if (grid && hasSpots) {
    const fit = fitToGrid({
      rel: local,
      boundsW,
      boundsH,
      gap,
      headR,
      holeWall,
      cornerRadius,
      originX: grid.originX + settings.gridShiftX,
      originY: grid.originY + settings.gridShiftY,
      pitch: grid.pitch,
      full,
      bedLeft: laser.margin,
      bedTop: laser.margin,
      bedRight: laser.bedWidth - laser.margin,
      bedBottom: laser.bedDepth - laser.margin,
      maxWidth,
      maxDepth,
      fixed: manualPlaced ? { x: groupBounds.minX, y: groupBounds.minY } : undefined,
    });
    if (fit) ({ offsetX, offsetY, plateWidth, plateDepth, groupX, groupY, holes: mountHoles } = fit);
  }

  const placements: Placement[] = local.map((p) => ({ ...p, cx: round(p.cx + groupX), cy: round(p.cy + groupY) }));

  // Heights.
  const deepest = placements.reduce((m, p) => Math.max(m, p.depth), placements.length ? 0 : settings.pocketDepth);
  const height = Math.max(0.6, settings.floorThickness) + deepest;
  const shallowest = placements.reduce((m, p) => Math.min(m, p.depth), Infinity);
  const edgeSize = settings.edgeStyle === 'none' ? 0 : Math.max(0, Math.min(settings.edgeSize, gap - pocketChamfer - 0.8, Number.isFinite(shallowest) ? shallowest - 0.4 : settings.edgeSize));

  const overflow: Record<string, number> = {};
  for (const pk of unplaced) overflow[pk.item.id] = (overflow[pk.item.id] ?? 0) + 1;

  for (const item of project.items) {
    if (item.shape === 'custom' && !(item.outline && item.outline.length >= 3)) {
      warnings.push(`${item.name}: import an SVG or DXF outline to use a custom shape.`);
      continue;
    }
    const missing = overflow[item.id];
    if (missing) warnings.push(`${item.name}: ${missing} of ${item.quantity} do not fit on the jig.`);
    const depth = item.pocketDepth ?? settings.pocketDepth;
    const top = height - depth + item.height;
    if (top > laser.maxHeight) warnings.push(`${item.name}: its top would be ${round(top)} mm above the bed, over the ${laser.name} limit of ${laser.maxHeight} mm.`);
    const sunk = depth - (item.stepWidth > 0 && item.tilt === 0 ? item.stepHeight : 0);
    if (sunk > item.height + EPS && item.tilt === 0) warnings.push(`${item.name}: its top sits ${round(sunk - item.height)} mm below the jig surface. Make the pocket shallower if the laser needs to reach it.`);
    if (item.tilt > 0) {
      const p = placements.find((pl) => pl.itemId === item.id);
      if (p) {
        const span = p.tiltAxis === 'x' ? p.pocketW : p.pocketD;
        const rise = Math.tan((item.tilt * Math.PI) / 180) * span + 0.4;
        if (rise > depth - 1) warnings.push(`${item.name}: the tilted floor rises ${round(rise)} mm, so the pocket needs to be deeper than ${round(rise + 1)} mm.`);
      }
    }
    if (item.stepWidth > 0 && item.tilt === 0 && item.stepHeight >= depth - 0.4) warnings.push(`${item.name}: the ledge is as tall as the pocket. Lower the ledge or deepen the pocket.`);
  }
  if (height + (settings.labelText || settings.slotNumbers ? settings.textHeight : 0) > printer.maxHeight) {
    warnings.push(`Jig is taller than the ${printer.name} can print (${printer.maxHeight} mm).`);
  }
  if (regionW <= 0 || regionH <= 0) warnings.push('Walls are too thick for this bed.');
  if (settings.edgeStyle !== 'none' && settings.edgeSize > edgeSize + 0.05) warnings.push(`Edge ${settings.edgeStyle} reduced to ${round(edgeSize)} mm to keep the walls solid.`);

  let screwLength: number | null = null;
  if (grid) {
    if (hasSpots && mountHoles.length < 2) warnings.push(`Only ${mountHoles.length} screw hole${mountHoles.length === 1 ? '' : 's'} fit clear of the pockets. Try a wider wall, fewer items, or drag pockets to make room.`);
    const seat = Math.min(settings.seatThickness, height);
    screwLength = [6, 8, 10, 12, 16, 20, 25, 30].find((l) => l >= seat + 5) ?? 30;
  }

  const label = settings.labelText.trim();
  const textWarnings: string[] = [];
  let texts = placeTexts(label, settings.labelSize, settings.slotNumbers, placements, mountHoles, headR, plateWidth, plateDepth, edgeSize, cornerRadius, pocketChamfer, textWarnings);
  if (label && !full && !texts.some((t) => t.text === label)) {
    // A jig sized to its items has no spare surface, so add a strip along the front for the label.
    const strip = measureText(label, settings.labelSize).h + 2;
    const bedBottom = Math.min(laser.bedDepth - laser.margin, laser.margin + maxDepth);
    if (plateDepth + strip <= maxDepth + EPS && offsetY + plateDepth + strip <= bedBottom + EPS) {
      plateDepth += strip;
      textWarnings.length = 0;
      texts = placeTexts(label, settings.labelSize, settings.slotNumbers, placements, mountHoles, headR, plateWidth, plateDepth, edgeSize, cornerRadius, pocketChamfer, textWarnings);
    }
  }
  warnings.push(...textWarnings);

  return {
    offsetX: round(offsetX),
    offsetY: round(offsetY),
    plateWidth: round(plateWidth),
    plateDepth: round(plateDepth),
    height: round(height),
    maxWidth,
    maxDepth,
    placements,
    overflow,
    strategy,
    mountHoles,
    screwLength,
    texts,
    cornerRadius: Math.min(cornerRadius, plateWidth / 2, plateDepth / 2),
    edgeSize,
    pocketChamfer,
    warnings,
  };
}

/** First free spot for a pocket among already placed ones, scanning top-left to bottom-right. */
function findFreeSpot(pk: Pocket, placed: Placement[], gap: number, L: number, T: number, R: number, B: number, depth: number): Placement | null {
  const proto = toPlacement(pk, 0, 0, false, depth);
  const fp = footprint(proto);
  const boxes = placed.map(footprint);
  for (let y = T + gap - fp.minY; y + fp.maxY <= B - gap + EPS; y += 2) {
    for (let x = L + gap - fp.minX; x + fp.maxX <= R - gap + EPS; x += 2) {
      const a = { minX: fp.minX + x, maxX: fp.maxX + x, minY: fp.minY + y, maxY: fp.maxY + y };
      if (boxes.every((b) => a.maxX + gap <= b.minX + EPS || b.maxX + gap <= a.minX + EPS || a.maxY + gap <= b.minY + EPS || b.maxY + gap <= a.minY + EPS)) {
        return { ...proto, cx: proto.cx + x, cy: proto.cy + y };
      }
    }
  }
  return null;
}

/** Smallest grid line at or after x. */
function nextLine(x: number, origin: number, pitch: number): number {
  return origin + Math.ceil((x - origin) / pitch - 1e-9) * pitch;
}

const HOLE_EDGE = 1.5;

export interface GridFitInput {
  /** Pockets relative to the pocket group's top-left corner. */
  rel: Placement[];
  boundsW: number;
  boundsH: number;
  gap: number;
  headR: number;
  holeWall: number;
  cornerRadius: number;
  originX: number;
  originY: number;
  pitch: number;
  /** Full-size plate instead of fit to items. */
  full: boolean;
  bedLeft: number;
  bedTop: number;
  bedRight: number;
  bedBottom: number;
  maxWidth: number;
  maxDepth: number;
  /** Keep the pocket group at this work-area position instead of searching. */
  fixed?: { x: number; y: number };
}

export interface GridFit {
  offsetX: number;
  offsetY: number;
  plateWidth: number;
  plateDepth: number;
  groupX: number;
  groupY: number;
  holes: MountHole[];
}

/**
 * Slides the pocket group over the bed's hole grid to find the spot where the
 * most screw holes (up to one per corner, spread as wide as possible) land in
 * solid material. The pockets keep their packing; only their position on the
 * bed changes, and in "fit" mode the jig may grow a little to take a hole.
 */
export function fitToGrid(o: GridFitInput): GridFit | null {
  const { pitch } = o;
  const keep = o.headR + HOLE_EDGE;
  const step = 1;

  const plateLeftMin = o.bedLeft;
  const plateRightMax = Math.min(o.bedRight, o.bedLeft + o.maxWidth);
  const plateTopMin = o.bedTop;
  const plateBottomMax = Math.min(o.bedBottom, o.bedTop + o.maxDepth);

  let xs: number[], ys: number[];
  if (o.fixed) {
    xs = [o.fixed.x];
    ys = [o.fixed.y];
  } else {
    const xLo = plateLeftMin + o.gap;
    const xHi = plateRightMax - o.gap - o.boundsW;
    const yLo = plateTopMin + o.gap;
    const yHi = plateBottomMax - o.gap - o.boundsH;
    if (xHi < xLo - EPS || yHi < yLo - EPS) return null;
    // The grid repeats every pitch, so one pitch of travel covers every case away from the bed edges.
    xs = [];
    for (let x = xLo; x <= Math.min(xHi, xLo + pitch) + EPS; x += step) xs.push(x);
    if (xHi - xLo < pitch && xs[xs.length - 1] < xHi - EPS) xs.push(xHi);
    ys = [];
    for (let y = yLo; y <= Math.min(yHi, yLo + pitch) + EPS; y += step) ys.push(y);
    if (yHi - yLo < pitch && ys[ys.length - 1] < yHi - EPS) ys.push(yHi);
  }

  let best: (GridFit & { score: number }) | null = null;

  for (const bx of xs) {
    for (const by of ys) {
      let L: number, T: number, R: number, B: number;
      if (o.full) {
        L = plateLeftMin;
        T = plateTopMin;
        R = plateRightMax;
        B = plateBottomMax;
      } else {
        L = bx - o.gap;
        T = by - o.gap;
        R = bx + o.boundsW + o.gap;
        B = by + o.boundsH + o.gap;
      }
      const reach = o.full ? 0 : keep + 2;

      const valid: Array<{ x: number; y: number }> = [];
      for (let hx = nextLine(L - reach + keep, o.originX, pitch); hx <= R + reach - keep + EPS; hx += pitch) {
        for (let hy = nextLine(T - reach + keep, o.originY, pitch); hy <= B + reach - keep + EPS; hy += pitch) {
          if (o.full && !insideRoundedRect(hx, hy, L, T, R, B, o.cornerRadius, keep)) continue;
          let clear = true;
          for (const p of o.rel) {
            if (distanceToPocket(hx - bx, hy - by, p) < o.headR + o.holeWall) {
              clear = false;
              break;
            }
          }
          if (clear) valid.push({ x: hx, y: hy });
        }
      }

      type H = { x: number; y: number };
      /** Plate bounds after growing to take these holes, or null if they don't fit. */
      const grow = (hs: H[]) => {
        let nL = L, nT = T, nR = R, nB = B;
        for (const h of hs) {
          nL = Math.min(nL, h.x - keep);
          nR = Math.max(nR, h.x + keep);
          nT = Math.min(nT, h.y - keep);
          nB = Math.max(nB, h.y + keep);
        }
        if (nL < plateLeftMin - EPS || nT < plateTopMin - EPS || nR > plateRightMax + EPS || nB > plateBottomMax + EPS) return null;
        if (nR - nL > o.maxWidth + EPS || nB - nT > o.maxDepth + EPS) return null;
        if (hs.some((h) => !insideRoundedRect(h.x, h.y, nL, nT, nR, nB, o.cornerRadius, keep - 1e-6))) return null;
        return { nL, nT, nR, nB };
      };
      // Even patterns first: a rectangle of four holes, then a matched pair,
      // each as wide as possible and centred on the jig.
      let chosen: H[] = [];
      let box = { nL: L, nT: T, nR: R, nB: B };
      let patternScore = -Infinity;
      const consider = (hs: H[], base: number) => {
        const g = grow(hs);
        if (!g) return;
        const xs = hs.map((h) => h.x), ys = hs.map((h) => h.y);
        const spreadX = Math.max(...xs) - Math.min(...xs), spreadY = Math.max(...ys) - Math.min(...ys);
        const off = Math.hypot((Math.max(...xs) + Math.min(...xs)) / 2 - (g.nL + g.nR) / 2, (Math.max(...ys) + Math.min(...ys)) / 2 - (g.nT + g.nB) / 2);
        const growth = (g.nR - g.nL) * (g.nB - g.nT) - (R - L) * (B - T);
        const sc = base + (hs.length === 2 ? Math.hypot(spreadX, spreadY) / 2 : Math.min(spreadX, spreadY)) + 0.25 * Math.max(spreadX, spreadY) - 1.5 * off - growth / 200;
        if (sc > patternScore) {
          patternScore = sc;
          chosen = hs;
          box = g;
        }
      };
      const key = (x: number, y: number) => `${Math.round(x * 100)},${Math.round(y * 100)}`;
      const validSet = new Set(valid.map((h) => key(h.x, h.y)));
      const lineXs = [...new Set(valid.map((h) => Math.round(h.x * 100) / 100))].sort((p, q) => p - q);
      const lineYs = [...new Set(valid.map((h) => Math.round(h.y * 100) / 100))].sort((p, q) => p - q);
      for (let i = 0; i < lineXs.length; i++)
        for (let j = i + 1; j < lineXs.length; j++)
          for (let k = 0; k < lineYs.length; k++)
            for (let m = k + 1; m < lineYs.length; m++) {
              const x1 = lineXs[i], x2 = lineXs[j], y1 = lineYs[k], y2 = lineYs[m];
              if (validSet.has(key(x1, y1)) && validSet.has(key(x2, y1)) && validSet.has(key(x1, y2)) && validSet.has(key(x2, y2)))
                consider([{ x: x1, y: y1 }, { x: x2, y: y1 }, { x: x2, y: y2 }, { x: x1, y: y2 }], 4000);
            }
      if (!chosen.length)
        for (let i = 0; i < valid.length; i++) for (let j = i + 1; j < valid.length; j++) consider([valid[i], valid[j]], 2000);
      if (!chosen.length) for (const h of valid) consider([h], 1000);
      const gL = box.nL, gT = box.nT, gR = box.nR, gB = box.nB;
      const score = chosen.length ? patternScore : 0;
      if (!best || score > best.score + EPS) {
        best = {
          score,
          offsetX: gL,
          offsetY: gT,
          plateWidth: gR - gL,
          plateDepth: gB - gT,
          groupX: bx - gL,
          groupY: by - gT,
          holes: chosen.map((h) => ({ x: round(h.x - gL), y: round(h.y - gT) })),
        };
      }
    }
  }
  if (!best) return null;
  return {
    offsetX: round(best.offsetX),
    offsetY: round(best.offsetY),
    plateWidth: round(best.plateWidth),
    plateDepth: round(best.plateDepth),
    groupX: best.groupX + (best.offsetX - round(best.offsetX)),
    groupY: best.groupY + (best.offsetY - round(best.offsetY)),
    holes: best.holes,
  };
}

type Box = { minX: number; minY: number; maxX: number; maxY: number };

/** Places the label and slot numbers on free parts of the top surface. */
function placeTexts(
  label: string,
  labelSize: number,
  slotNumbers: boolean,
  placements: Placement[],
  holes: MountHole[],
  headR: number,
  W: number,
  D: number,
  edgeSize: number,
  cornerRadius: number,
  pocketChamfer: number,
  warnings: string[],
): TextMark[] {
  const pad = 0.8 + pocketChamfer;
  const obstacles: Box[] = placements.map((p) => {
    const b = footprint(p);
    return { minX: b.minX - pad, minY: b.minY - pad, maxX: b.maxX + pad, maxY: b.maxY + pad };
  });
  for (const h of holes) obstacles.push({ minX: h.x - headR - 0.8, minY: h.y - headR - 0.8, maxX: h.x + headR + 0.8, maxY: h.y + headR + 0.8 });
  const inset = edgeSize + 1;
  const fits = (b: Box) =>
    b.minX >= inset && b.minY >= inset && b.maxX <= W - inset && b.maxY <= D - inset &&
    [[b.minX, b.minY], [b.maxX, b.minY], [b.maxX, b.maxY], [b.minX, b.maxY]].every(([x, y]) => insideRoundedRect(x, y, 0, 0, W, D, cornerRadius, inset - 1e-6)) &&
    obstacles.every((o) => b.maxX <= o.minX || o.maxX <= b.minX || b.maxY <= o.minY || o.maxY <= b.minY);

  const marks: TextMark[] = [];

  if (slotNumbers && placements.length) {
    const size = 4;
    const order = [...placements].sort((a, b) => (Math.abs(a.cy - b.cy) > 5 ? a.cy - b.cy : a.cx - b.cx));
    let missed = 0;
    order.forEach((p, i) => {
      const text = String(i + 1);
      const m = measureText(text, size);
      const fp = footprint(p);
      const g = pad + 0.4;
      const candidates: Pt[] = [
        [fp.minX - g - m.w, fp.minY],
        [fp.maxX + g, fp.minY],
        [fp.minX, fp.minY - g - m.h],
        [fp.minX, fp.maxY + g],
        [fp.minX - g - m.w, fp.maxY - m.h],
        [fp.maxX + g, fp.maxY - m.h],
        [p.cx - m.w / 2, fp.minY - g - m.h],
        [p.cx - m.w / 2, fp.maxY + g],
      ];
      // Round pockets leave room at the corners of their box.
      if (p.shape === 'circle') {
        const r = p.pocketW / 2 + pad;
        const d = r * Math.SQRT1_2;
        candidates.unshift([p.cx - d - m.w, p.cy - d - m.h], [p.cx + d, p.cy - d - m.h], [p.cx - d - m.w, p.cy + d], [p.cx + d, p.cy + d]);
      }
      const hit = candidates.find(([x, y]) => {
        const b = { minX: x, minY: y, maxX: x + m.w, maxY: y + m.h };
        if (p.shape === 'circle') {
          // Exact check against this circle and its notches rather than their box.
          const circles: Array<[number, number, number]> = [[p.cx, p.cy, p.pocketW / 2], ...notchCentres(p).map(([x, y]) => [x, y, p.notchRadius] as [number, number, number])];
          for (const [ccx, ccy, r] of circles) {
            const nx = Math.min(Math.max(ccx, b.minX), b.maxX), ny = Math.min(Math.max(ccy, b.minY), b.maxY);
            if (Math.hypot(nx - ccx, ny - ccy) < r + pad) return false;
          }
          const others = obstacles.filter((_, k) => placements[k] !== p);
          return b.minX >= inset && b.minY >= inset && b.maxX <= W - inset && b.maxY <= D - inset && others.every((o) => b.maxX <= o.minX || o.maxX <= b.minX || b.maxY <= o.minY || o.maxY <= b.minY);
        }
        return fits(b);
      });
      if (hit) {
        marks.push({ text, x: round(hit[0]), y: round(hit[1]), size });
        obstacles.push({ minX: hit[0] - 2, minY: hit[1] - 1.5, maxX: hit[0] + m.w + 2, maxY: hit[1] + m.h + 1.5 });
      } else missed++;
    });
    if (missed) warnings.push(`${missed} slot number${missed === 1 ? '' : 's'} had no room next to the pocket.`);
  }

  if (label) {
    let placed = false;
    for (let size = labelSize; size >= 3 && !placed; size -= 1) {
      const m = measureText(label, size);
      // Try the front edge first, centred, then anywhere.
      const rows: number[] = [];
      for (let y = D - inset - m.h; y >= inset - EPS; y -= 1) rows.push(y);
      for (const y of rows) {
        const xs: number[] = [];
        const mid = (W - m.w) / 2;
        for (let dx = 0; dx <= W; dx += 1) {
          xs.push(mid + dx);
          if (dx) xs.push(mid - dx);
        }
        const x = xs.find((xx) => fits({ minX: xx, minY: y, maxX: xx + m.w, maxY: y + m.h }));
        if (x !== undefined) {
          marks.push({ text: label, x: round(x), y: round(y), size });
          placed = true;
          if (size < labelSize) warnings.push(`Label shrunk to ${size} mm to fit.`);
          break;
        }
      }
    }
    if (!placed) warnings.push('No room for the label on the jig surface. Try "Full size" or a wider wall.');
  }
  return marks;
}

/** Most copies of one item that fit alongside the other items. */
export function maxQuantity(project: JigProject, profiles: Profiles, itemId: string, limit = 400): number {
  const trial: JigProject = {
    ...project,
    manual: null,
    settings: { ...project.settings, labelText: '', slotNumbers: false, mountHoles: false },
    items: project.items.map((it) => (it.id === itemId ? { ...it, quantity: limit } : it)),
  };
  const layout = computeLayout(trial, profiles);
  return layout.placements.filter((p) => p.itemId === itemId).length;
}

/** Bounding size of a custom outline. */
export function outlineSize(pts: Pt[]): { w: number; d: number } {
  const b = bounds(pts);
  return { w: b.maxX - b.minX, d: b.maxY - b.minY };
}

function round(v: number): number {
  return Math.round(v * 1000) / 1000;
}

