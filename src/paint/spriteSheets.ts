import type { PaletteKey } from '../render/palette';
import type { VehicleKind } from '../actors/sim';

/*
 * Painted actors (?painted=1): sprite sheet definitions. Pure data + maths, no three.js; shared by
 * the `?sprites=<sheet>` shot route (src/main.ts), scripts/paint/{export_sprites,paint,sprite_atlas}.ts
 * and the runtime (src/paint/paintedActors.ts). Unit-tested in tests/spriteSheets.test.ts.
 *
 * One sheet = one kind + one variant (paint, and for kinds with riders a fixed outfit), drawn by our
 * own box models at every heading, one heading per cell, on plain ground at rot 0 (the only painted
 * rotation). FLUX.2 repaints a sheet as a whole; the atlas script cuts the cells back out.
 *
 * Headings: data frame (x east, y north), degrees counter-clockwise from east. They are spaced
 * evenly and offset so the walled city's street grid (main-road lane bearings peak at 76.5° and
 * 166.5°, the "-13.5° grid") falls exactly on a heading: traffic on straight bazaars shows a sprite
 * painted at its true angle.
 */

/** Main street-grid bearing of the walled city (main-road lanes, length-weighted mode), degrees CCW from east. */
export const GRID_DEG = 76.5;

/** Sheet size and cell layout: 4 x 4 cells of 256 px on a 1024 px square (FLUX.2's native size). */
export const SHEET_PX = 1024;
export const CELL_PX = 256;
export const COLS = SHEET_PX / CELL_PX;
export const CELLS_PER_SHEET = COLS * COLS;

/**
 * Metres per sheet px. Small kinds: an e-rickshaw (the tallest small kind, 1.8 m roof, 2.8 m long)
 * reaches ~2.35 m up-screen from its ground point, under the cell's 3.07 m half-height. Large kinds:
 * the 10 m bus reaches 5.16 m sideways and 5.09 m up, under 5.76 m.
 */
export const SPRITE_MPP = { small: 0.024, large: 0.045 } as const;

export const HEADINGS: Record<VehicleKind, 16 | 32> = {
  auto: 16,
  eRickshaw: 16,
  cycleRickshaw: 16,
  scooter: 16,
  cow: 16,
  bus: 32,
  camelCart: 32,
};

const mod = (a: number, n: number) => ((a % n) + n) % n;

/** Heading offset (degrees) for n headings: the grid bearing modulo the step (9° for 16 and 32). */
export const headingOffsetDeg = (n: number) => mod(GRID_DEG, 360 / n);

/** Heading k of n, degrees CCW from east, in [0, 360). */
export const headingDeg = (n: number, k: number) => mod(headingOffsetDeg(n) + (k * 360) / n, 360);

/** Nearest heading index (0..n-1) for a direction (hx, hy) in the data frame; wraps around. */
export function headingIndex(n: number, hx: number, hy: number): number {
  const deg = (Math.atan2(hy, hx) * 180) / Math.PI;
  return mod(Math.round((deg - headingOffsetDeg(n)) / (360 / n)), n);
}

/**
 * Nearest AVAILABLE heading index: `avail[k]` says whether heading k has a cell (an atlas may hold
 * only some sheets, e.g. one half of the bus). Returns -1 when none is available.
 */
export function nearestAvailable(n: number, k: number, avail: ArrayLike<boolean>): number {
  for (let d = 0; d <= n / 2; d++) {
    if (avail[mod(k + d, n)]) return mod(k + d, n);
    if (avail[mod(k - d, n)]) return mod(k - d, n);
  }
  return -1;
}

/** Fixed rider / passenger outfits for sprites (the 3D picks a random cloth per vehicle). */
export const OUTFIT_CLOTH: Record<'a' | 'b', PaletteKey> = { a: 'clothSaffron', b: 'clothIndigo' };

/** Paint indices (into render.ts PAINT[kind]) that share another index's sheet (same colour). */
const PAINT_ALIAS: Partial<Record<VehicleKind, Record<number, number>>> = { cow: { 1: 0 } };
/** Paint list length per kind (must match render.ts PAINT; checked in tests). */
export const PAINT_COUNT: Record<VehicleKind, number> = { auto: 1, eRickshaw: 3, cycleRickshaw: 1, scooter: 5, bus: 1, camelCart: 1, cow: 3 };
/** Kinds with two outfit sheets per paint (riders big enough to matter). */
const TWO_OUTFITS: ReadonlySet<VehicleKind> = new Set(['eRickshaw', 'cycleRickshaw']);
/** Kinds with one fixed outfit per paint, alternating a/b over the paints (scooter riders are tiny). */
const ONE_OUTFIT: ReadonlySet<VehicleKind> = new Set(['scooter']);

export interface Variant {
  /** e.g. `auto-0`, `eRickshaw-1b`, `scooter-3`, `cow-2` */
  id: string;
  kind: VehicleKind;
  /** index into render.ts PAINT[kind] */
  paint: number;
  /** rider / passenger cloth, or null when the model has no 'cloth' parts */
  outfit: 'a' | 'b' | null;
}

/**
 * The sprite variant a vehicle uses, from the same random draws that colour its 3D model
 * (paint index and cloth index, render.ts), so a vehicle keeps its paint when it turns into a sprite.
 */
export function variantFor(kind: VehicleKind, paintIdx: number, clothIdx: number): Variant {
  const paint = PAINT_ALIAS[kind]?.[paintIdx] ?? paintIdx;
  let outfit: Variant['outfit'] = null;
  let suffix = '';
  if (TWO_OUTFITS.has(kind)) {
    outfit = clothIdx % 2 ? 'b' : 'a';
    suffix = outfit;
  } else if (ONE_OUTFIT.has(kind)) {
    outfit = paint % 2 ? 'b' : 'a';
  }
  return { id: `${kind}-${paint}${suffix}`, kind, paint, outfit };
}

/** Every distinct variant, in a stable order. */
export function allVariants(): Variant[] {
  const out = new Map<string, Variant>();
  for (const kind of Object.keys(PAINT_COUNT) as VehicleKind[])
    for (let p = 0; p < PAINT_COUNT[kind]; p++)
      for (let c = 0; c < (TWO_OUTFITS.has(kind) ? 2 : 1); c++) {
        const v = variantFor(kind, p, c);
        out.set(v.id, v);
      }
  return [...out.values()];
}

export interface SheetCell {
  /** heading index of the kind (0..n-1) and its angle */
  k: number;
  deg: number;
  /** cell rect in sheet px (y down) */
  x: number;
  y: number;
  w: number;
  h: number;
  /** ground point of the object, sheet px (y down); a texel corner, the cell centre */
  ax: number;
  ay: number;
}

export interface SheetDef {
  id: string;
  kind: VehicleKind;
  variant: string;
  paint: number;
  outfit: 'a' | 'b' | null;
  /** headings of the kind (16 or 32) */
  n: number;
  mpp: number;
  cells: SheetCell[];
}

/**
 * Sheets of a variant: one sheet of 16 cells, or two for 32 headings (`-h0` even headings, `-h1`
 * odd ones, so one half alone already covers every direction at 22.5°).
 */
export function sheetsFor(v: Variant): SheetDef[] {
  const n = HEADINGS[v.kind];
  const mpp = n === 32 ? SPRITE_MPP.large : SPRITE_MPP.small;
  const halves = n / CELLS_PER_SHEET;
  return Array.from({ length: halves }, (_, half) => {
    const cells: SheetCell[] = [];
    for (let c = 0; c < CELLS_PER_SHEET; c++) {
      const k = halves === 1 ? c : 2 * c + half;
      const x = (c % COLS) * CELL_PX;
      const y = Math.floor(c / COLS) * CELL_PX;
      cells.push({ k, deg: headingDeg(n, k), x, y, w: CELL_PX, h: CELL_PX, ax: x + CELL_PX / 2, ay: y + CELL_PX / 2 });
    }
    return { id: halves === 1 ? v.id : `${v.id}-h${half}`, kind: v.kind, variant: v.id, paint: v.paint, outfit: v.outfit, n, mpp, cells };
  });
}

/** All sprite sheets (20): ids are file names under data/paint/sprites/. */
export const SHEETS: SheetDef[] = allVariants().flatMap(sheetsFor);
export const sheetById = (id: string) => SHEETS.find((s) => s.id === id);

/**
 * Sheet px (y down, relative to the sheet centre where the camera target sits) to rot-0 screen
 * metres (x right, y up). The shot route puts each object's ground point there.
 */
export const sheetPxToScreen = (s: SheetDef, px: number, py: number): [number, number] => [
  (px - SHEET_PX / 2) * s.mpp,
  (SHEET_PX / 2 - py) * s.mpp,
];
