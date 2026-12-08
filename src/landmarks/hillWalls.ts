import type { Heightmap } from '../hills/terrain';
import { hillsHeightmap } from '../hills/terrain';
import { Batch } from '../world/instancing';
import { atY } from './isarlat';
import type { LandmarkDef, LandmarkPlacement } from './registry';
import { unitBox, unitCylinder } from './shapes';

/*
 * Nahargarh's walls snaking along the ridge (p4-hills): the OSM barrier=city_wall ways that climb
 * from the city to the fort and along the crest to Gangapol, plus approximate crest walls north
 * of the fort (scripts/fetch_hills.py, `approx`). Draped on the hills heightmap in short stepped
 * pieces, each reaching a little into the ground, with merlons and round bastions.
 *
 * Where the ground is (almost) flat the city walls landmark (walls.ts) already stands, so pieces
 * there are skipped. World frame (no anchor). Shared unit box / cylinder only.
 */

export const HILL_WALL = {
  height: 5.2,
  thick: 2.6,
  /** Piece length along the wall (m): the wall steps with the ground every piece. */
  piece: 7,
  /** How far each piece reaches below the lowest ground under it. */
  sink: 2.5,
  merlonW: 0.9,
  merlonH: 0.8,
  merlonStep: 2.0,
  bastionEvery: 150,
  bastionR: 4.2,
  bastionUp: 1.6,
  /** Pieces whose ground is less than this above the plain are left to the city walls. */
  minAbove: 1.5,
} as const;

type P2 = [number, number];

export interface HillWallLine {
  id: string;
  pts: P2[];
  approx?: boolean;
}

export interface HillWallsPlacement extends LandmarkPlacement {
  data: { lines: HillWallLine[] };
}

export interface WallBatches {
  wall: Batch;
  cap: Batch;
  merlon: Batch;
  bastion: Batch;
  bastionCap: Batch;
}

export const wallBatches = (prefix: string): WallBatches => ({
  wall: new Batch(`${prefix}:wall`, unitBox, 'fortStone'),
  cap: new Batch(`${prefix}:cap`, unitBox, 'fortStoneShade'),
  merlon: new Batch(`${prefix}:merlon`, unitBox, 'fortMerlon', false),
  bastion: new Batch(`${prefix}:bastion`, unitCylinder, 'fortStone'),
  bastionCap: new Batch(`${prefix}:bastionCap`, unitCylinder, 'fortMerlon'),
});

/** Stepped pieces of one run along `pts` (data coords), in the WORLD frame. Returns the pieces made. */
export function addWallRun(b: WallBatches, pts: P2[], hm: Heightmap, w = HILL_WALL, minAbove: number = w.minAbove): number {
  let made = 0;
  let dist = 0;
  let nextBastion = w.bastionEvery / 2;
  for (let s = 0; s + 1 < pts.length; s++) {
    const [ax, ay] = pts[s];
    const [bx, by] = pts[s + 1];
    const len = Math.hypot(bx - ax, by - ay);
    if (len < 1e-3) continue;
    const ux = (bx - ax) / len;
    const uy = (by - ay) / len;
    const rot = Math.atan2(uy, ux); // local +x along the run (three.js: rotation about +y)
    const n = Math.max(1, Math.ceil(len / w.piece));
    const pl = len / n;
    for (let k = 0; k < n; k++) {
      const t0 = k * pl;
      const t1 = t0 + pl;
      const cx = ax + ux * (t0 + pl / 2);
      const cy = ay + uy * (t0 + pl / 2);
      const above = Math.max(hm.above(ax + ux * t0, ay + uy * t0), hm.above(cx, cy), hm.above(ax + ux * t1, ay + uy * t1));
      if (above < minAbove) continue;
      const g = [hm.heightAt(ax + ux * t0, ay + uy * t0), hm.heightAt(cx, cy), hm.heightAt(ax + ux * t1, ay + uy * t1)];
      const lo = Math.min(...g) - w.sink;
      const top = Math.max(...g) + w.height;
      b.wall.add(atY(cx, (lo + top) / 2, -cy, pl + 0.5, top - lo, w.thick, rot));
      b.cap.add(atY(cx, top + 0.15, -cy, pl + 0.6, 0.3, w.thick + 0.3, rot));
      // Merlons along both edges of the walkway.
      const m = Math.max(1, Math.round(pl / w.merlonStep));
      for (let q = 0; q < m; q++) {
        const along = t0 + ((q + 0.5) * pl) / m;
        for (const side of [-1, 1]) {
          const off = side * (w.thick / 2 - w.merlonW / 3);
          const mx = ax + ux * along - uy * off;
          const my = ay + uy * along + ux * off;
          b.merlon.add(atY(mx, top + 0.3 + w.merlonH / 2, -my, w.merlonW, w.merlonH, w.merlonW * 0.6, rot));
        }
      }
      made++;
      // Round bastions at intervals along the run.
      if (dist + t1 >= nextBastion) {
        nextBastion += w.bastionEvery;
        const r = w.bastionR;
        b.bastion.add(atY(cx, (lo + top + w.bastionUp) / 2, -cy, 2 * r, top + w.bastionUp - lo, 2 * r, 0));
        b.bastionCap.add(atY(cx, top + w.bastionUp + 0.3, -cy, 2 * r + 0.6, 0.6, 2 * r + 0.6, 0));
      }
    }
    dist += len;
  }
  return made;
}

export function hillWallParts(p: HillWallsPlacement, hm: Heightmap | null = hillsHeightmap): Batch[] {
  if (!hm) return [];
  const b = wallBatches('hw');
  for (const line of p.data?.lines ?? []) addWallRun(b, line.pts, hm);
  return Object.values(b);
}

export const hillWalls: LandmarkDef<HillWallsPlacement> = {
  id: 'hillWalls',
  build: (p) => ({ batches: hillWallParts(p) }),
};
