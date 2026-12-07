/** Test patches for the AI-paint spike: rot 0, SIZE x SIZE px at MPP m/px (about 340 m across). */
import { Vector3 } from 'three';
import { cameraBasis, snapToTexel } from '../../src/render/camera';

export const SIZE = 1024;
export const MPP = 0.33;

export interface Patch {
  id: string;
  label: string;
  /** Camera target, local metres (east, north). */
  x: number;
  y: number;
}

export const PATCHES: Patch[] = [
  { id: 'hawa', label: 'Hawa Mahal and Badi Chaupar', x: 0, y: 90 },
  { id: 'palace', label: 'City Palace and Jantar Mantar', x: -280, y: 330 },
  { id: 'gate', label: 'Sanganeri Gate, wall and houses', x: -192, y: -730 },
];

// --- Round 2: a 2x2 grid of overlapping tiles (seam test) -------------------------------------

/** Overlap between neighbouring tiles, px. Tiles sit SIZE - OVERLAP px apart on screen. */
export const OVERLAP = 256;
export const STEP = SIZE - OVERLAP;

/**
 * Camera target (data metres) for a tile `col` px-steps right and `row` steps down from `base`
 * on screen (rot 0). The base is texel-snapped and offsets are whole pixels, so neighbouring
 * tiles share exactly the same pixels in their overlap.
 */
export function tileTarget(base: { x: number; y: number }, row: number, col: number): { x: number; y: number } {
  const { right, up } = cameraBasis(0);
  const b = snapToTexel(new Vector3(base.x, 0, -base.y), 0, MPP).snapped;
  const upGround = new Vector3(up.x, 0, up.z);
  const dx = col * STEP * MPP; // screen metres right
  const dy = -row * STEP * MPP; // screen metres up (rows go down)
  // A ground move h changes screen-up by h·up; upGround·up = |upGround|², so scale by that.
  const v = b.addScaledVector(right, dx).addScaledVector(upGround, dy / upGround.lengthSq());
  return { x: v.x, y: -v.z };
}

/** 2x2 tiles centred on Hawa Mahal / Badi Chaupar: t<row><col>. */
const TILE_BASE = { x: 0, y: 90 };
export const TILES: Patch[] = [0, 1].flatMap((row) =>
  [0, 1].map((col) => {
    const t = tileTarget(TILE_BASE, row - 0.5, col - 0.5);
    return { id: `t${row}${col}`, label: `Seam test tile row ${row}, col ${col}`, x: +t.x.toFixed(4), y: +t.y.toFixed(4) };
  }),
);

/** Everything the scripts can address by id. */
export const ALL_PATCHES: Patch[] = [...PATCHES, ...TILES];
