/**
 * Painted city: the tile grid over the walled city (rot 0).
 *
 * Tiles are SIZE x SIZE px at MPP m/px and sit STEP px apart on screen, so neighbours overlap by
 * OVERLAP px. The grid is laid out in rot-0 screen space with every tile centre on a whole texel,
 * then each centre is turned back into a ground target (data metres, x east / y north). Feeding
 * that target to the app (`?mpp=MPP&x=..&y=..`) renders exactly that window, so neighbouring
 * tiles share the same pixels in their overlap.
 *
 * Usage: npx tsx scripts/paint/grid.ts   (prints the tile count and an estimated cost)
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Vector3 } from 'three';
import { cameraBasis } from '../../src/render/camera';

export const MPP = 0.165;
export const SIZE = 1024;
export const OVERLAP = 256;
export const STEP = SIZE - OVERLAP;
/** Kept around the city wall on every side, metres. */
export const PAD = 60;
/** Extra room at the top of the screen for buildings rising above the ground, metres of height. */
export const MAX_HEIGHT = 50;
/** USD per FLUX.2 edit image (1024²). */
export const COST_PER_TILE = 0.024;

export interface GridTile {
  id: string;
  row: number;
  col: number;
  /** Ground target, data metres (east, north). */
  x: number;
  y: number;
  /** Tile centre in rot-0 screen pixels (x right, y DOWN), whole numbers. */
  px: number;
  py: number;
}

export interface Grid {
  mpp: number;
  size: number;
  step: number;
  overlap: number;
  rows: number;
  cols: number;
  /** Screen px (x right, y down) of the centre of tile r0c0. */
  originPx: { x: number; y: number };
  tiles: GridTile[];
}

type P2 = [number, number];

const basis = cameraBasis(0);
const upGround = new Vector3(basis.up.x, 0, basis.up.z);

/** Ground point (data metres) to rot-0 screen metres (x right, y up). Height h lifts it on screen. */
export function toScreen(x: number, y: number, h = 0): P2 {
  const v = new Vector3(x, h, -y);
  return [v.dot(basis.right), v.dot(basis.up)];
}

/** Inverse of toScreen for ground points (h = 0). */
export function toGround(sx: number, sy: number): P2 {
  // right is horizontal and perpendicular to upGround, so the two parts separate.
  const v = new Vector3()
    .addScaledVector(basis.right, sx)
    .addScaledVector(upGround, sy / upGround.dot(basis.up));
  return [v.x, -v.z];
}

/** Liang-Barsky: does segment a-b touch the axis-aligned rect? */
function segHitsRect(a: P2, b: P2, x0: number, y0: number, x1: number, y1: number): boolean {
  let t0 = 0, t1 = 1;
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const edges: [number, number][] = [[-dx, a[0] - x0], [dx, x1 - a[0]], [-dy, a[1] - y0], [dy, y1 - a[1]]];
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) return false;
    } else {
      const r = q / p;
      if (p < 0) t0 = Math.max(t0, r);
      else t1 = Math.min(t1, r);
      if (t0 > t1) return false;
    }
  }
  return true;
}

function pointInPoly(pt: P2, poly: P2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Does the closed polygon (screen metres) touch the rect? */
export function polyTouchesRect(poly: P2[], x0: number, y0: number, x1: number, y1: number): boolean {
  if (pointInPoly([(x0 + x1) / 2, (y0 + y1) / 2], poly)) return true;
  for (let i = 0; i < poly.length; i++) if (segHitsRect(poly[i], poly[(i + 1) % poly.length], x0, y0, x1, y1)) return true;
  return false;
}

/** Walled-city boundary ring, data metres, from the built city index. */
export function loadBoundary(path = resolve('data/build/walled/index.json')): P2[] {
  return JSON.parse(readFileSync(path, 'utf8')).boundary as P2[];
}

/**
 * Lay the grid over a boundary ring (data metres). A tile is kept when its screen rect, grown by
 * PAD (plus MAX_HEIGHT on top, since tall things rise up the screen), touches the boundary.
 */
export function buildGrid(boundary: P2[], mpp = MPP): Grid {
  const poly = boundary.map(([x, y]) => toScreen(x, y));
  const lift = MAX_HEIGHT * basis.up.y; // screen metres a MAX_HEIGHT roof sits above its ground point
  const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]);
  const half = (SIZE / 2) * mpp;
  const stepM = STEP * mpp;
  // Screen-metre bounds the tile centres must cover (rows go DOWN the screen).
  const minX = Math.min(...xs) - PAD, maxX = Math.max(...xs) + PAD;
  const minY = Math.min(...ys) - PAD, maxY = Math.max(...ys) + PAD + lift;
  const cols = Math.ceil((maxX - minX - 2 * half) / stepM) + 1;
  const rows = Math.ceil((maxY - minY - 2 * half) / stepM) + 1;
  // First centre on a whole texel; every later centre is a whole number of STEP px away.
  const ox = Math.round((minX + half) / mpp); // px, x right
  const oyUp = Math.round((maxY - half) / mpp); // px, y up
  const tiles: GridTile[] = [];
  for (let row = 0; row < rows; row++)
    for (let col = 0; col < cols; col++) {
      const cxPx = ox + col * STEP, cyUpPx = oyUp - row * STEP;
      const cx = cxPx * mpp, cy = cyUpPx * mpp;
      const hit = polyTouchesRect(poly, cx - half - PAD, cy - half - PAD - lift, cx + half + PAD, cy + half + PAD);
      if (!hit) continue;
      const [x, y] = toGround(cx, cy);
      tiles.push({ id: `r${row}c${col}`, row, col, x: +x.toFixed(4), y: +y.toFixed(4), px: cxPx, py: -cyUpPx });
    }
  return { mpp, size: SIZE, step: STEP, overlap: OVERLAP, rows, cols, originPx: { x: ox, y: -oyUp }, tiles };
}

/** The tile whose centre is nearest a ground point, and its 8 neighbours that exist (pilot). */
export function blockAround(grid: Grid, x: number, y: number, radius = 1): GridTile[] {
  const [sx, sy] = toScreen(x, y);
  let best = grid.tiles[0], bd = Infinity;
  for (const t of grid.tiles) {
    const [tx, ty] = toScreen(t.x, t.y);
    const d = (tx - sx) ** 2 + (ty - sy) ** 2;
    if (d < bd) [best, bd] = [t, d];
  }
  return grid.tiles.filter((t) => Math.abs(t.row - best.row) <= radius && Math.abs(t.col - best.col) <= radius);
}

let cached: Grid | undefined;
/** The city grid (boundary from data/build/walled/index.json). */
export const cityGrid = (): Grid => (cached ??= buildGrid(loadBoundary()));

/** Pilot: 3x3 around Hawa Mahal / Badi Chaupar. */
export const PILOT_CENTRE = { x: 0, y: 90 };
export const pilotTiles = (): GridTile[] => blockAround(cityGrid(), PILOT_CENTRE.x, PILOT_CENTRE.y);

if (process.argv[1] && resolve(process.argv[1]) === resolve('scripts/paint/grid.ts')) {
  const g = cityGrid();
  console.log(`grid ${g.rows} rows x ${g.cols} cols, ${g.tiles.length} tiles kept at ${g.mpp} m/px`);
  console.log(`mosaic ${(g.cols - 1) * STEP + SIZE} x ${(g.rows - 1) * STEP + SIZE} px`);
  console.log(`est. $${(g.tiles.length * COST_PER_TILE).toFixed(2)} for the whole city (FLUX.2 edit, $${COST_PER_TILE}/tile)`);
  console.log(`pilot: ${pilotTiles().map((t) => t.id).join(' ')}`);
}
