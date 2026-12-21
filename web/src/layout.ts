import type { JigItem, JigProject, Layout, MountGrid, MountHole, Placement, Profiles } from './types';

/** A pocket waiting to be placed. Sizes include clearance. */
interface Pocket {
  item: JigItem;
  copy: number;
  w: number;
  d: number;
  clearance: number;
}

interface Spot {
  pocket: Pocket;
  /** Centre, relative to the top-left of the packing region. */
  cx: number;
  cy: number;
  rotated: boolean;
}

interface PackResult {
  spots: Spot[];
  unplaced: Pocket[];
}

const EPS = 1e-6;

export function pocketSize(item: JigItem, clearance: number): { w: number; d: number } {
  if (item.shape === 'circle') {
    const p = item.diameter + 2 * clearance;
    return { w: p, d: p };
  }
  return { w: item.width + 2 * clearance, d: item.depth + 2 * clearance };
}

export function itemClearance(item: JigItem, filamentClearance: number): number {
  return item.clearance ?? filamentClearance;
}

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
    const canRotate = pk.item.shape !== 'circle' && Math.abs(pk.w - pk.d) > EPS;
    const options = [{ w: pk.w + gap, h: pk.d + gap, rotated: false }];
    if (canRotate) options.push({ w: pk.d + gap, h: pk.w + gap, rotated: true });

    let best: { r: Rect; rotated: boolean; short: number; long: number } | null = null;
    for (const f of free) {
      for (const o of options) {
        if (o.w > f.w + EPS || o.h > f.h + EPS) continue;
        const short = Math.min(f.w - o.w, f.h - o.h);
        const long = Math.max(f.w - o.w, f.h - o.h);
        // Prefer tight fits, then positions near the top-left so the jig stays compact.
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

    // Split every free rectangle that overlaps the used one.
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
    // Drop free rectangles contained in another.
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

export function computeLayout(project: JigProject, profiles: Profiles): Layout {
  const { settings } = project;
  const laser = profiles.lasers.find((l) => l.id === settings.laserId) ?? profiles.lasers[0];
  const printer = profiles.printers.find((p) => p.id === settings.printerId) ?? profiles.printers[0];
  const filament = profiles.filaments.find((f) => f.id === settings.filamentId) ?? profiles.filaments[0];
  const warnings: string[] = [];

  const maxWidth = Math.min(laser.bedWidth - 2 * laser.margin, printer.plateWidth - 2 * printer.margin);
  const maxDepth = Math.min(laser.bedDepth - 2 * laser.margin, printer.plateDepth - 2 * printer.margin);
  const gap = Math.max(0, settings.wall);
  const grid = settings.mountHoles ? laser.mountGrid : undefined;
  if (settings.mountHoles && !grid) warnings.push(`${laser.name} has no screw hole grid set, so no mounting holes were added.`);
  const headR = settings.screwHeadDiameter / 2;
  const regionW = maxWidth - 2 * gap;
  const regionH = maxDepth - 2 * gap;

  const pockets: Pocket[] = [];
  for (const item of project.items) {
    const clearance = itemClearance(item, filament.clearance);
    const { w, d } = pocketSize(item, clearance);
    for (let copy = 0; copy < Math.max(0, Math.floor(item.quantity)); copy++) pockets.push({ item, copy, w, d, clearance });
  }

  let strategy: Layout['strategy'] = 'empty';
  let result: PackResult = { spots: [], unplaced: [] };

  if (pockets.length && regionW > 0 && regionH > 0) {
    const sameSize = pockets.every((pk) => pk.item.shape === pockets[0].item.shape && Math.abs(pk.w - pockets[0].w) < EPS && Math.abs(pk.d - pockets[0].d) < EPS);
    if (sameSize) {
      const isCircle = pockets[0].item.shape === 'circle';
      const grid = gridPack(pockets, regionW, regionH, gap, !isCircle);
      strategy = 'grid';
      result = grid;
      if (isCircle && grid.unplaced.length) {
        const hex = hexPack(pockets, regionW, regionH, gap);
        if (hex.spots.length > grid.spots.length) {
          strategy = 'hex';
          result = hex;
        }
      }
    } else {
      strategy = 'mixed';
      result = mixedPack(pockets, regionW, regionH, gap);
    }
  } else if (pockets.length) {
    result = { spots: [], unplaced: pockets };
  }

  // Bounds of the placed pockets inside the region.
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const s of result.spots) {
    const w = s.rotated ? s.pocket.d : s.pocket.w;
    const d = s.rotated ? s.pocket.w : s.pocket.d;
    minX = Math.min(minX, s.cx - w / 2);
    maxX = Math.max(maxX, s.cx + w / 2);
    minY = Math.min(minY, s.cy - d / 2);
    maxY = Math.max(maxY, s.cy + d / 2);
  }
  const hasSpots = result.spots.length > 0;
  const boundsW = hasSpots ? maxX - minX : 0;
  const boundsH = hasSpots ? maxY - minY : 0;

  // Pockets relative to the top-left of the pocket group.
  const rel: Placement[] = result.spots.map((s) => toPlacement(s, -(hasSpots ? minX : 0), -(hasSpots ? minY : 0)));

  let plateWidth: number, plateDepth: number, groupX: number, groupY: number;
  let offsetX = laser.margin;
  let offsetY = laser.margin;
  let mountHoles: MountHole[] = [];
  if (settings.plateMode === 'max' || !hasSpots) {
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
  if (grid && hasSpots) {
    const fit = fitToGrid({
      rel,
      boundsW,
      boundsH,
      gap,
      headR,
      grid,
      originX: grid.originX + settings.gridShiftX,
      originY: grid.originY + settings.gridShiftY,
      full: settings.plateMode === 'max',
      bedLeft: laser.margin,
      bedTop: laser.margin,
      bedRight: laser.bedWidth - laser.margin,
      bedBottom: laser.bedDepth - laser.margin,
      maxWidth,
      maxDepth,
    });
    if (fit) ({ offsetX, offsetY, plateWidth, plateDepth, groupX, groupY, holes: mountHoles } = fit);
  }

  const placements: Placement[] = rel.map((p) => ({ ...p, cx: round(p.cx + groupX), cy: round(p.cy + groupY) }));

  const overflow: Record<string, number> = {};
  for (const pk of result.unplaced) overflow[pk.item.id] = (overflow[pk.item.id] ?? 0) + 1;

  for (const item of project.items) {
    const missing = overflow[item.id];
    if (missing) warnings.push(`${item.name}: ${missing} of ${item.quantity} do not fit on the jig.`);
    if (settings.floorThickness + item.height > laser.maxHeight) {
      warnings.push(`${item.name}: sits ${round(settings.floorThickness + item.height)} mm tall in the jig, over the ${laser.name} limit of ${laser.maxHeight} mm.`);
    }
    if (settings.pocketDepth > item.height + EPS) {
      warnings.push(`${item.name}: pocket is deeper than the item (${item.height} mm), so its top sits below the jig surface.`);
    }
  }
  if (settings.floorThickness + settings.pocketDepth > printer.maxHeight) {
    warnings.push(`Jig is taller than the ${printer.name} can print (${printer.maxHeight} mm).`);
  }
  if (regionW <= 0 || regionH <= 0) warnings.push('Walls are too thick for this bed.');

  let screwLength: number | null = null;
  if (grid) {
    if (mountHoles.length < 2) warnings.push(`Only ${mountHoles.length} screw hole${mountHoles.length === 1 ? '' : 's'} fit clear of the pockets. Try a wider wall or fewer items.`);
    const seat = Math.min(settings.seatThickness, settings.floorThickness + settings.pocketDepth);
    screwLength = [6, 8, 10, 12, 16, 20, 25, 30].find((l) => l >= seat + 5) ?? 30;
  }

  return {
    offsetX: round(offsetX),
    offsetY: round(offsetY),
    mountHoles,
    screwLength,
    plateWidth: round(plateWidth),
    plateDepth: round(plateDepth),
    maxWidth,
    maxDepth,
    placements,
    overflow,
    strategy,
    warnings,
  };
}

function toPlacement(s: Spot, dx: number, dy: number): Placement {
  const { item, clearance } = s.pocket;
  const rot = s.rotated;
  const baseItemW = item.shape === 'circle' ? item.diameter : item.width;
  const baseItemD = item.shape === 'circle' ? item.diameter : item.depth;
  const itemRadius = item.shape === 'rounded' ? Math.min(item.cornerRadius, baseItemW / 2, baseItemD / 2) : 0;
  return {
    itemId: item.id,
    copy: s.pocket.copy,
    shape: item.shape,
    cx: s.cx + dx,
    cy: s.cy + dy,
    pocketW: rot ? s.pocket.d : s.pocket.w,
    pocketD: rot ? s.pocket.w : s.pocket.d,
    itemW: rot ? baseItemD : baseItemW,
    itemD: rot ? baseItemW : baseItemD,
    itemCornerRadius: itemRadius,
    pocketCornerRadius: item.shape === 'rounded' ? itemRadius + clearance : 0,
    rotated: rot,
    height: item.height,
  };
}

/** Smallest grid line at or after x. */
function nextLine(x: number, origin: number, pitch: number): number {
  return origin + Math.ceil((x - origin) / pitch - 1e-9) * pitch;
}

function distanceToPocket(x: number, y: number, p: Placement): number {
  if (p.shape === 'circle') return Math.hypot(x - p.cx, y - p.cy) - p.pocketW / 2;
  const dx = Math.max(Math.abs(x - p.cx) - p.pocketW / 2, 0);
  const dy = Math.max(Math.abs(y - p.cy) - p.pocketD / 2, 0);
  if (dx === 0 && dy === 0) return -1;
  return Math.hypot(dx, dy);
}

/** Material kept between a counterbore and a pocket, and between a counterbore and the jig edge. */
const HOLE_WALL = 1.2;
const HOLE_EDGE = 1.5;

export interface GridFitInput {
  /** Pockets relative to the pocket group's top-left corner. */
  rel: Placement[];
  boundsW: number;
  boundsH: number;
  gap: number;
  headR: number;
  grid: MountGrid;
  originX: number;
  originY: number;
  /** Full-size plate instead of fit to items. */
  full: boolean;
  bedLeft: number;
  bedTop: number;
  bedRight: number;
  bedBottom: number;
  maxWidth: number;
  maxDepth: number;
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
  const { pitch } = o.grid;
  const keep = o.headR + HOLE_EDGE;
  const step = 1;

  // Range of positions for the pocket group's top-left corner on the bed.
  const plateLeftMin = o.bedLeft;
  const plateRightMax = Math.min(o.bedRight, o.bedLeft + o.maxWidth);
  const plateTopMin = o.bedTop;
  const plateBottomMax = Math.min(o.bedBottom, o.bedTop + o.maxDepth);
  const xLo = plateLeftMin + o.gap;
  const xHi = plateRightMax - o.gap - o.boundsW;
  const yLo = plateTopMin + o.gap;
  const yHi = plateBottomMax - o.gap - o.boundsH;
  if (xHi < xLo - EPS || yHi < yLo - EPS) return null;

  // The grid repeats every pitch, so one pitch of travel covers every case away from the bed edges.
  const xs: number[] = [];
  for (let x = xLo; x <= Math.min(xHi, xLo + pitch) + EPS; x += step) xs.push(x);
  if (xHi - xLo > EPS && xs[xs.length - 1] < xHi - EPS && xHi - xLo < pitch) xs.push(xHi);
  const ys: number[] = [];
  for (let y = yLo; y <= Math.min(yHi, yLo + pitch) + EPS; y += step) ys.push(y);
  if (yHi - yLo > EPS && ys[ys.length - 1] < yHi - EPS && yHi - yLo < pitch) ys.push(yHi);

  let best: (GridFit & { score: number }) | null = null;

  for (const bx of xs) {
    for (const by of ys) {
      // Plate before any growth for holes.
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

      // Bed holes that sit in solid material (or just outside the plate, which can grow to take them).
      const valid: Array<{ x: number; y: number }> = [];
      for (let hx = nextLine(L - reach + keep, o.originX, pitch); hx <= R + reach - keep + EPS; hx += pitch) {
        for (let hy = nextLine(T - reach + keep, o.originY, pitch); hy <= B + reach - keep + EPS; hy += pitch) {
          if (o.full && (hx < L + keep - EPS || hx > R - keep + EPS || hy < T + keep - EPS || hy > B - keep + EPS)) continue;
          let clear = true;
          for (const p of o.rel) {
            if (distanceToPocket(hx - bx, hy - by, p) < o.headR + HOLE_WALL) {
              clear = false;
              break;
            }
          }
          if (clear) valid.push({ x: hx, y: hy });
        }
      }

      // One hole per corner, nearest first, as long as the grown plate still fits.
      const chosen: Array<{ x: number; y: number }> = [];
      let gL = L, gT = T, gR = R, gB = B;
      for (const [cx, cy] of [[L, T], [R, T], [R, B], [L, B]]) {
        const sorted = valid.filter((h) => !chosen.includes(h)).sort((a, b) => Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy));
        for (const h of sorted) {
          const nL = Math.min(gL, h.x - keep), nR = Math.max(gR, h.x + keep);
          const nT = Math.min(gT, h.y - keep), nB = Math.max(gB, h.y + keep);
          if (nL < plateLeftMin - EPS || nT < plateTopMin - EPS || nR > plateRightMax + EPS || nB > plateBottomMax + EPS) continue;
          if (nR - nL > o.maxWidth + EPS || nB - nT > o.maxDepth + EPS) continue;
          chosen.push(h);
          gL = nL; gR = nR; gT = nT; gB = nB;
          break;
        }
      }

      const spreadX = chosen.length ? Math.max(...chosen.map((h) => h.x)) - Math.min(...chosen.map((h) => h.x)) : 0;
      const spreadY = chosen.length ? Math.max(...chosen.map((h) => h.y)) - Math.min(...chosen.map((h) => h.y)) : 0;
      const growth = (gR - gL) * (gB - gT) - (R - L) * (B - T);
      const score = chosen.length * 1000 + Math.min(spreadX, spreadY) - growth / 200;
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
  const { score: _score, ...fit } = best;
  void _score;
  return { ...fit, offsetX: round(fit.offsetX), offsetY: round(fit.offsetY), plateWidth: round(fit.plateWidth), plateDepth: round(fit.plateDepth) };
}

/** Most copies of one item that fit alongside the other items. */
export function maxQuantity(project: JigProject, profiles: Profiles, itemId: string, limit = 400): number {
  const trial: JigProject = {
    ...project,
    items: project.items.map((it) => (it.id === itemId ? { ...it, quantity: limit } : it)),
  };
  const layout = computeLayout(trial, profiles);
  return layout.placements.filter((p) => p.itemId === itemId).length;
}

function round(v: number): number {
  return Math.round(v * 1000) / 1000;
}
