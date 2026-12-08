import { palette, type PaletteKey } from '../render/palette';
import type { VehicleKind } from '../actors/sim';

/** Everything with sprite sheets: the vehicles and cows, plus pedestrians, the Hawa Mahal pigeons and rooftop kites. */
export type SpriteKind = VehicleKind | 'person' | 'pigeon' | 'kite';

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

/** Box size of each kind's model, metres (length along the heading, width, height). */
export const KIND_DIMS: Record<SpriteKind, [number, number, number]> = {
  auto: [2.6, 1.35, 1.7],
  eRickshaw: [2.8, 1.3, 1.8],
  cycleRickshaw: [2.4, 1.15, 1.7],
  scooter: [1.7, 0.6, 1.7],
  bus: [10, 2.5, 2.9],
  camelCart: [6, 1.7, 2.7],
  cow: [1.9, 0.6, 1.6],
  person: [0.3, 0.46, 1.73],
  pigeon: [0.68, 0.48, 0.45], // both poses: wings folded, and raised (render.ts PIGEON_MODELS)
  kite: [0.06, 4.1, 5.8], // camera-facing: thickness, width, height with the tail (both poses, render.ts kiteModel)
};

/** Share of a cell the largest heading's on-screen box fills (little bare ground left to repaint). */
export const FILL = 0.75;

/**
 * On-screen box (rot-0 screen metres, x right, y up) of a kind's model at a heading, relative to its
 * ground point. Rot-0 camera basis (camera.ts cameraBasis(0)): right = (0.7071, 0, -0.7071),
 * up = (-0.3536, 0.866, -0.3536) in three.js (x east, y up, z = -north).
 */
export function screenBox(kind: SpriteKind, deg: number): { x0: number; x1: number; y0: number; y1: number } {
  const [L, W, H] = KIND_DIMS[kind];
  const hx = Math.cos((deg * Math.PI) / 180), hy = Math.sin((deg * Math.PI) / 180);
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const a of [-L / 2, L / 2])
    for (const l of [-W / 2, W / 2])
      for (const h of [0, H]) {
        const x = a * hx - l * hy, y = a * hy + l * hx; // data frame
        const sx = Math.SQRT1_2 * (x + y);
        const sy = 0.35355 * (y - x) + 0.86603 * h;
        x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy);
      }
  return { x0, x1, y0, y1 };
}

/** Metres per sheet px for a kind: its largest on-screen box over all headings fills FILL of a cell. */
export function kindMpp(kind: SpriteKind): number {
  const n = HEADINGS[kind];
  let m = 0;
  for (let k = 0; k < n; k++) {
    const b = screenBox(kind, cellDeg(kind, n, k));
    m = Math.max(m, b.x1 - b.x0, b.y1 - b.y0);
  }
  return m / (CELL_PX * FILL);
}

export const HEADINGS: Record<SpriteKind, 1 | 8 | 16 | 32> = {
  auto: 16,
  eRickshaw: 16,
  cycleRickshaw: 16,
  scooter: 16,
  cow: 16,
  bus: 32,
  camelCart: 32,
  person: 8,
  pigeon: 8,
  kite: 1, // camera-facing: one cell per variant (the pose is part of the variant)
};

const mod = (a: number, n: number) => ((a % n) + n) % n;

/** Heading offset (degrees) for n headings: the grid bearing modulo the step (9° for 16 and 32, 31.5° for 8). */
export const headingOffsetDeg = (n: number) => mod(GRID_DEG, 360 / n);

/** Heading k of n, degrees CCW from east, in [0, 360). */
export const headingDeg = (n: number, k: number) => mod(headingOffsetDeg(n) + (k * 360) / n, 360);

/** Kites face the rot-0 camera (data direction south-east): their model's front points at it. */
export const KITE_FACING_DEG = 315;
/** The model heading drawn in a cell of a kind's sheet. */
const cellDeg = (kind: SpriteKind, n: number, k: number) => (kind === 'kite' ? KITE_FACING_DEG : headingDeg(n, k));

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
  /** e.g. `auto-0`, `eRickshaw-1b`, `scooter-3`, `cow-2`, `person-4`, `pigeon-f` */
  id: string;
  kind: SpriteKind;
  /** index into render.ts PAINT[kind] (0 for people and pigeons) */
  paint: number;
  /** rider / passenger cloth, or null when the model has no 'cloth' parts */
  outfit: 'a' | 'b' | null;
  /** people: index into render.ts OUTFITS; pigeons: the pose (render.ts PIGEON_MODELS) */
  look?: number;
  pose?: PigeonPose;
  /** kites: flat or banking (paint = the colour index into KITE_COLOURS) */
  kitePose?: KitePose;
}

/**
 * People: 8 representative outfits (indices into render.ts OUTFITS: 0-7 saris, 8-9 kurta-pyjama,
 * 10-45 shirt + trousers (10 + 3·cloth + legs), 46-49 safa turbans) with the words the painter
 * gets. Shirts are 36 of the 50 outfits, so they get 4 of the 8. Every walker's outfit maps to the
 * nearest of these (personLookFor).
 */
export const PERSON_LOOKS: { outfit: number; desc: string }[] = [
  { outfit: 4, desc: 'a red sari' },
  { outfit: 2, desc: 'a turquoise sari' },
  { outfit: 8, desc: 'a white kurta pyjama' },
  { outfit: 47, desc: 'a white kurta and a red turban' },
  { outfit: 19, desc: 'a white shirt and blue trousers' },
  { outfit: 11, desc: 'a saffron shirt and khaki trousers' },
  { outfit: 18, desc: 'a blue shirt and grey trousers' },
  { outfit: 37, desc: 'a red shirt and blue trousers' },
];

/** Pigeon poses: `s` wings folded (perched, or between wing beats), `f` wings raised (flying). */
export type PigeonPose = 's' | 'f';
export const PIGEON_POSES: PigeonPose[] = ['s', 'f'];

type Outfit = readonly [PaletteKey, PaletteKey, PaletteKey];
/** sari (one colour head to toe), kurta (one colour, hair), turban (white, cloth head), shirt + trousers */
export function outfitCategory([legs, torso, head]: Outfit): 'sari' | 'kurta' | 'turban' | 'shirt' {
  if (legs === torso && torso === head) return 'sari';
  if (legs === torso && head === 'hair') return 'kurta';
  if (head !== 'hair') return 'turban';
  return 'shirt';
}
const rgb = (k: PaletteKey) => [(palette[k] >> 16) & 255, (palette[k] >> 8) & 255, palette[k] & 255];
const outfitDist = (a: Outfit, b: Outfit) => {
  let d = 0;
  for (let i = 0; i < 3; i++) {
    const p = rgb(a[i]), q = rgb(b[i]);
    d += (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2;
  }
  return d;
};

/**
 * Index into PERSON_LOOKS for an outfit (render.ts OUTFITS[look]): the nearest look of the same
 * kind of dress (sari / kurta / turban / shirt), by colour; ties go to the lower index.
 */
export function personLookFor(outfits: readonly Outfit[], look: number): number {
  const o = outfits[look % outfits.length];
  const cat = outfitCategory(o);
  const same = PERSON_LOOKS.map((_, i) => i).filter((i) => outfitCategory(outfits[PERSON_LOOKS[i].outfit]) === cat);
  let best = -1, bd = Infinity;
  for (const i of same.length ? same : PERSON_LOOKS.map((_, i) => i)) {
    const d = outfitDist(o, outfits[PERSON_LOOKS[i].outfit]);
    if (d < bd) (bd = d), (best = i);
  }
  return best;
}
/**
 * Kites (src/actors/kites.ts): 6 paper colours x 2 poses, camera-facing. `flat` is the diamond
 * upright, `bank` the same diamond rolled ~35° (render.ts kiteModel). Ids `kite-<colour><f|b>`.
 */
export const KITE_COLOURS: PaletteKey[] = ['kiteRed', 'kiteSaffron', 'kiteMarigold', 'kiteMagenta', 'kiteGreen', 'kiteWhite'];
/** Painter's words per colour (scripts/paint/paint.ts SPRITE_NAMES). */
export const KITE_COLOUR_WORDS = ['red', 'saffron orange', 'marigold yellow', 'magenta pink', 'green', 'white'];
export type KitePose = 'flat' | 'bank';
export const KITE_POSES: KitePose[] = ['flat', 'bank'];
export const kiteVariant = (colour: number, pose: KitePose) => `kite-${colour}${pose === 'flat' ? 'f' : 'b'}`;

export const personVariant = (i: number) => `person-${i}`;
export const pigeonVariant = (pose: PigeonPose) => `pigeon-${pose}`;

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
  for (let i = 0; i < PERSON_LOOKS.length; i++) out.set(personVariant(i), { id: personVariant(i), kind: 'person', paint: 0, outfit: null, look: PERSON_LOOKS[i].outfit });
  for (const pose of PIGEON_POSES) out.set(pigeonVariant(pose), { id: pigeonVariant(pose), kind: 'pigeon', paint: 0, outfit: null, pose });
  for (let c = 0; c < KITE_COLOURS.length; c++)
    for (const kitePose of KITE_POSES) out.set(kiteVariant(c, kitePose), { id: kiteVariant(c, kitePose), kind: 'kite', paint: c, outfit: null, kitePose });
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
  kind: SpriteKind;
  variant: string;
  paint: number;
  outfit: 'a' | 'b' | null;
  /** people: render.ts OUTFITS index; pigeons: pose; kites: pose (paint = colour) */
  look?: number;
  pose?: PigeonPose;
  kitePose?: KitePose;
  /** headings of the kind (1 for kites, 8, 16 or 32) */
  n: number;
  mpp: number;
  cells: SheetCell[];
}

/**
 * Sheets of a variant: one sheet of 16 cells, or two for 32 headings (`-h0` even headings, `-h1`
 * odd ones, so one half alone already covers every direction at 22.5°). 8 headings: one sheet with
 * 8 cells (the top two rows; the rest of the sheet is never painted). Kites: one cell, top left,
 * the model facing the camera.
 */
export function sheetsFor(v: Variant): SheetDef[] {
  const n = HEADINGS[v.kind];
  const mpp = kindMpp(v.kind);
  const halves = Math.max(1, n / CELLS_PER_SHEET);
  const perSheet = Math.min(n, CELLS_PER_SHEET);
  return Array.from({ length: halves }, (_, half) => {
    const cells: SheetCell[] = [];
    for (let c = 0; c < perSheet; c++) {
      const k = halves === 1 ? c : 2 * c + half;
      const x = (c % COLS) * CELL_PX;
      const y = Math.floor(c / COLS) * CELL_PX;
      // Ground point placed so this heading's on-screen box sits centred in the cell.
      const deg = cellDeg(v.kind, n, k);
      const b = screenBox(v.kind, deg);
      const ax = x + CELL_PX / 2 - Math.round((b.x0 + b.x1) / 2 / mpp);
      const ay = y + CELL_PX / 2 + Math.round((b.y0 + b.y1) / 2 / mpp);
      cells.push({ k, deg, x, y, w: CELL_PX, h: CELL_PX, ax, ay });
    }
    const extra = v.look !== undefined ? { look: v.look } : v.pose ? { pose: v.pose } : v.kitePose ? { kitePose: v.kitePose } : {};
    return { id: halves === 1 ? v.id : `${v.id}-h${half}`, kind: v.kind, variant: v.id, paint: v.paint, outfit: v.outfit, ...extra, n, mpp, cells };
  });
}

/** All sprite sheets (20 vehicle and cow sheets, 8 people, 2 pigeons, 12 kites): ids are file names under data/paint/sprites/. */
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
