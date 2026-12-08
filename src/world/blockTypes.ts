import { pointInRing, type Pt } from './geometry';
import { chance, rngFor, type Rng } from './rng';

/*
 * Generator v2: block-type rules and rule-based heights (pure, unit-tested in
 * tests/generatorV2.test.ts). describeShopHouse() asks these which kind of building a
 * footprint is and how tall it is; haveli.ts / shrine.ts build the extra parts.
 *
 * Every rule draws from its own seeded stream (`v2:<id>`, `levels:<id>`) so adding them
 * didn't reshuffle the older per-building choices (bays, jharokhas, shades).
 *
 * Height rule (storeys), first match wins:
 *   1. mapped `levels` (OSM building:levels / Overture num_floors), clamped 1..6
 *   2. footprint < 20 m²                      -> 1 (kiosk)
 *   3. temple-front                           -> 1 below 60 m², else 2
 *   4. haveli                                 -> 3 or 4 (50/50)
 *   5. bazaar frontage (front on a main road) -> 2 / 3 / 4 at 20 / 60 / 20 %
 *   6. lanes and backland                     -> 2 or 3 (55 / 45 %); footprints under
 *                                                40 m² stay at 2
 */

export type BlockType = 'kiosk' | 'house' | 'haveli' | 'temple';

export const KIOSK_AREA = 20;
/** Havelis: big, deep and fairly rectangular footprints. */
export const HAVELI = { minArea: 300, minDepth: 14, minFill: 0.7, chance: 0.8 };
/** Courtyard: the ring of rooms around it is this deep (fraction of the depth, clamped). */
const COURT = { ring: 0.3, ringMin: 4.5, ringMax: 8, minSide: 4, margin: 2.5 };
/** Temple-front shops picked by rule (OSM-tagged places of worship are always temples). */
export const TEMPLE = { minArea: 30, maxArea: 220, chance: 0.012 };

export interface BlockInput {
  id: string;
  ring: Pt[]; // outer ring, CCW, closed
  holes: number;
  area: number;
  levels?: number;
  bazaar?: boolean;
  fronts: number;
  worship?: string;
}

/** Minimum-area bounding rectangle over the ring's edge directions. */
export interface OrientedBox {
  centre: Pt;
  /** unit vector along the long side */
  u: Pt;
  /** unit vector along the short side (u rotated +90°) */
  v: Pt;
  length: number;
  depth: number;
}

export function orientedBox(ring: Pt[]): OrientedBox {
  let best: OrientedBox | null = null;
  let bestArea = Infinity;
  for (let i = 0; i < ring.length - 1; i++) {
    const dx = ring[i + 1][0] - ring[i][0];
    const dy = ring[i + 1][1] - ring[i][1];
    const l = Math.hypot(dx, dy);
    if (l < 1e-6) continue;
    const u: Pt = [dx / l, dy / l];
    const v: Pt = [-u[1], u[0]];
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const [x, y] of ring) {
      const a = x * u[0] + y * u[1];
      const b = x * v[0] + y * v[1];
      u0 = Math.min(u0, a); u1 = Math.max(u1, a);
      v0 = Math.min(v0, b); v1 = Math.max(v1, b);
    }
    const area = (u1 - u0) * (v1 - v0);
    if (area < bestArea - 1e-9) {
      bestArea = area;
      const cu = (u0 + u1) / 2;
      const cv = (v0 + v1) / 2;
      const centre: Pt = [u[0] * cu + v[0] * cv, u[1] * cu + v[1] * cv];
      best = u1 - u0 >= v1 - v0
        ? { centre, u, v, length: u1 - u0, depth: v1 - v0 }
        : { centre, u: v, v: [-v[1], v[0]], length: v1 - v0, depth: u1 - u0 };
    }
  }
  return best ?? { centre: ring[0], u: [1, 0], v: [0, 1], length: 0, depth: 0 };
}

/** Signed area > 0 = counter-clockwise. */
export function signedArea(r: Pt[]): number {
  let a = 0;
  for (let i = 0; i < r.length - 1; i++) a += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1];
  return a / 2;
}

/** True if every point within `margin` of the rectangle's outline lies inside the ring (sampled ~1 m). */
function fitsInside(ring: Pt[], rect: Pt[], margin: number): boolean {
  for (let i = 0; i < 4; i++) {
    const a = rect[i];
    const b = rect[(i + 1) % 4];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const ux = (b[0] - a[0]) / len;
    const uy = (b[1] - a[1]) / len;
    const n = Math.max(2, Math.ceil(len));
    for (let k = 0; k <= n; k++) {
      const t = (k / n) * len;
      const px = a[0] + ux * t;
      const py = a[1] + uy * t;
      // probe out in every direction (the ring around the courtyard must be solid)
      for (const [ox, oy] of [[0, 0], [margin, 0], [-margin, 0], [0, margin], [0, -margin], [margin * 0.7, margin * 0.7], [-margin * 0.7, margin * 0.7], [margin * 0.7, -margin * 0.7], [-margin * 0.7, -margin * 0.7]]) {
        if (!pointInRing(px + ox, py + oy, ring)) return false;
      }
    }
  }
  return true;
}

/**
 * The open courtyard of a haveli: a rectangle aligned with the footprint, centred, with a
 * ring of rooms 4.5..8 m deep around it. Returned CLOCKWISE and closed (a hole ring, so
 * onFace() on its edges faces into the courtyard). null if it doesn't fit.
 */
export function courtyardFor(ring: Pt[]): Pt[] | null {
  const box = orientedBox(ring);
  const ringW = Math.min(COURT.ringMax, Math.max(COURT.ringMin, box.depth * COURT.ring));
  let hl = box.length / 2 - ringW;
  let hd = box.depth / 2 - ringW;
  hl = Math.min(hl, hd * 1.8); // long thin courtyards read as alleys
  for (let tries = 0; tries < 4; tries++) {
    if (hl * 2 < COURT.minSide || hd * 2 < COURT.minSide) return null;
    const { centre: c, u, v } = box;
    const p = (a: number, b: number): Pt => [
      Math.round((c[0] + u[0] * a + v[0] * b) * 100) / 100,
      Math.round((c[1] + u[1] * a + v[1] * b) * 100) / 100,
    ];
    // u x v = +1, so (-,-) (-,+) (+,+) (+,-) runs clockwise
    const rect = [p(-hl, -hd), p(-hl, hd), p(hl, hd), p(hl, -hd)];
    if (fitsInside(ring, rect, COURT.margin)) {
      const closed = [...rect, rect[0]];
      return signedArea(closed) < 0 ? closed : [closed[0], ...closed.slice(1, 4).reverse(), closed[0]];
    }
    hl *= 0.8;
    hd *= 0.8;
  }
  return null;
}

/** Which kind of building a footprint is. Deterministic per (id, seed). */
export function blockType(b: BlockInput, worldSeed = 1): { type: BlockType; courtyard: Pt[] | null } {
  if (b.worship) return { type: 'temple', courtyard: null };
  if (b.area < KIOSK_AREA) return { type: 'kiosk', courtyard: null };
  const rng = rngFor(`v2:${b.id}`, worldSeed);
  const isHaveliCandidate = b.holes === 0 && b.area >= HAVELI.minArea;
  const pHaveli = rng();
  const pTemple = rng();
  if (isHaveliCandidate && pHaveli < HAVELI.chance) {
    const box = orientedBox(b.ring);
    if (box.depth >= HAVELI.minDepth && b.area / (box.length * box.depth) >= HAVELI.minFill) {
      const courtyard = courtyardFor(b.ring);
      if (courtyard) return { type: 'haveli', courtyard };
    }
  }
  if (b.fronts > 0 && !b.bazaar && b.area >= TEMPLE.minArea && b.area <= TEMPLE.maxArea && pTemple < TEMPLE.chance) {
    return { type: 'temple', courtyard: null };
  }
  return { type: 'house', courtyard: null };
}

/** Storeys for a building (see the height rule at the top of this file). */
export function ruleLevels(b: BlockInput, type: BlockType, worldSeed = 1): number {
  if (b.levels) return Math.max(1, Math.min(6, Math.round(b.levels)));
  if (type === 'kiosk' || b.area < KIOSK_AREA) return 1;
  if (type === 'temple') return b.area < 60 ? 1 : 2;
  const rng: Rng = rngFor(`levels:${b.id}`, worldSeed);
  const r = rng();
  if (type === 'haveli') return r < 0.5 ? 3 : 4;
  if (b.bazaar) return r < 0.2 ? 2 : r < 0.8 ? 3 : 4;
  if (b.area < 40) return 2;
  return r < 0.55 ? 2 : 3;
}

/** Satellite dishes: most multi-storey roofs have one; big ones sometimes two. */
export function dishCount(rng: Rng, levels: number, area: number): number {
  if (levels < 2) return 0;
  if (!chance(rng, 0.45)) return 0;
  return area > 120 && chance(rng, 0.3) ? 2 : 1;
}
