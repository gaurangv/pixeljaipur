import { BufferGeometry, Color, Float32BufferAttribute, Mesh } from 'three';
import { toonVertex } from '../render/materials';
import { palette, type PaletteKey } from '../render/palette';
import { BASE_DEPTH } from '../world/base';
import { hillsData, type HillsData } from './data';

/*
 * The ridge as low-poly terrain: a 40 m grid from scripts/fetch_hills.py, each cell split into
 * two flat-shaded triangles coloured by height and slope (plain, scrub, rock, lake bed), with
 * a plinth-coloured skirt round the box like the city's own diorama base. Inside the walled
 * city the grid is "no ground" (-1) where the city slab is: those triangles are skipped.
 *
 * Heights: three.js y = PLAIN_Y + metres above the plain. The plain sits just under the city
 * slab's top (y = 0), so the city wins where both exist.
 */

export const PLAIN_Y = -0.6;
/** Grid value for "no ground here" (the walled city's own slab covers it). */
export const NO_GROUND = -1;

type Grid = Pick<HillsData, 'box' | 'cell' | 'nx' | 'ny' | 'h'>;

export class Heightmap {
  constructor(readonly g: Grid) {}

  /** Metres above the plain at grid vertex (i east, j north); no-ground counts as the plain. */
  vertex(i: number, j: number): number {
    const v = this.g.h[j * this.g.nx + i];
    return v === NO_GROUND ? 0 : v / 10;
  }

  ground(i: number, j: number): boolean {
    return this.g.h[j * this.g.nx + i] !== NO_GROUND;
  }

  inBox(x: number, y: number): boolean {
    const [x0, y0, x1, y1] = this.g.box;
    return x >= x0 && x <= x1 && y >= y0 && y <= y1;
  }

  /**
   * Metres above the plain at a data point, on the triangulated surface (each cell split along
   * its south-west to north-east diagonal; scripts/fetch_hills.py tri_height() does the same).
   * Clamped to the box.
   */
  above(x: number, y: number): number {
    const { box, cell, nx, ny } = this.g;
    const fx = (x - box[0]) / cell;
    const fy = (y - box[1]) / cell;
    const i = Math.min(Math.max(Math.floor(fx), 0), nx - 2);
    const j = Math.min(Math.max(Math.floor(fy), 0), ny - 2);
    const u = Math.min(Math.max(fx - i, 0), 1);
    const v = Math.min(Math.max(fy - j, 0), 1);
    const a = this.vertex(i, j);
    const b = this.vertex(i + 1, j);
    const c = this.vertex(i, j + 1);
    const d = this.vertex(i + 1, j + 1);
    if (u >= v) return a + (b - a) * u + (d - b) * v;
    return a + (d - c) * u + (c - a) * v;
  }

  /** three.js y of the ground at a data point (PLAIN_Y outside the box). */
  heightAt(x: number, y: number): number {
    return this.inBox(x, y) ? PLAIN_Y + this.above(x, y) : PLAIN_Y;
  }
}

export const hillsHeightmap = hillsData ? new Heightmap(hillsData) : null;

/** Small integer hash -> [0, 1), for per-face colour variation (deterministic). */
export function cellHash(i: number, j: number, k: number): number {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(k + 1, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth value noise over the grid (lattice every `scale` cells), in [0, 1): organic patches. */
export function patchNoise(fi: number, fj: number, scale = 5): number {
  const x = fi / scale;
  const y = fj / scale;
  const i = Math.floor(x);
  const j = Math.floor(y);
  const u = x - i;
  const v = y - j;
  const su = u * u * (3 - 2 * u);
  const sv = v * v * (3 - 2 * v);
  const a = cellHash(i, j, 7);
  const b = cellHash(i + 1, j, 7);
  const c = cellHash(i, j + 1, 7);
  const d = cellHash(i + 1, j + 1, 7);
  return a + (b - a) * su + (c - a) * sv + (a - b - c + d) * su * sv;
}

/**
 * Face colour from its mean height above the plain (m), the up-component of its normal, a
 * per-face hash and a per-patch hash (patches of ~5x5 cells, so the variation reads as fields
 * and scrub patches rather than triangle noise): lake bed under water, the plain, scrub on the
 * slopes (darker in the folds), bare quartzite on steep faces and the crest.
 */
export function faceColour(h: number, up: number, hash: number, patch = 0.5): PaletteKey {
  if (h < -0.5) return 'hillLakeBed';
  if (h < 1.2) return patch < 0.3 ? 'hillPlainDark' : patch > 0.72 ? 'hillPlainLight' : 'hillPlain';
  if (up < 0.8) return up < 0.7 ? 'hillRockDark' : 'hillRock';
  if (h > 120 && patch < 0.42) return 'hillRockLight';
  if (h < 5) return patch < 0.5 ? 'hillPlainDark' : 'hillScrubLight';
  if (up < 0.88) return hash < 0.25 ? 'hillRock' : 'hillScrubDark';
  if (hash < 0.08) return 'hillScrubDark';
  return patch < 0.36 ? 'hillScrubDark' : patch > 0.66 ? 'hillScrubLight' : 'hillScrub';
}

export interface TerrainOptions {
  /** Only cells for which this returns true (cell's south-west vertex). Default: all. */
  cells?: (i: number, j: number) => boolean;
  /** Add the plinth skirt round the box (default true). */
  skirt?: boolean;
}

/**
 * Flat-shaded triangle soup in WORLD coordinates (three.js: x east, y up, -z north), with
 * per-vertex colours (one colour per face). Built once at start-up.
 */
export function terrainGeometry(hm: Heightmap, opts: TerrainOptions = {}): BufferGeometry {
  const { box, cell, nx, ny } = hm.g;
  const pos: number[] = [];
  const col: number[] = [];
  const c = new Color();
  const X = (i: number) => box[0] + i * cell;
  const Y = (j: number) => box[1] + j * cell;
  const tri = (pts: [number, number, number][], key: PaletteKey) => {
    c.setHex(palette[key]);
    for (const [x, y, h] of pts) {
      pos.push(x, h, -y);
      col.push(c.r, c.g, c.b);
    }
  };
  for (let j = 0; j < ny - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      if (opts.cells && !opts.cells(i, j)) continue;
      const v = (a: number, b: number): [number, number, number] => [X(a), Y(b), PLAIN_Y + hm.vertex(a, b)];
      const A = v(i, j);
      const B = v(i + 1, j);
      const C = v(i, j + 1);
      const D = v(i + 1, j + 1);
      const gA = hm.ground(i, j);
      const gB = hm.ground(i + 1, j);
      const gC = hm.ground(i, j + 1);
      const gD = hm.ground(i + 1, j + 1);
      // Two triangles: (A, B, D) and (A, D, C), counter-clockwise seen from above.
      for (const [k, t, g] of [
        [0, [A, B, D], gA || gB || gD],
        [1, [A, D, C], gA || gD || gC],
      ] as [number, [number, number, number][], boolean][]) {
        if (!g) continue;
        const h = (t[0][2] + t[1][2] + t[2][2]) / 3 - PLAIN_Y;
        tri(t, faceColour(h, faceUp(t), cellHash(i, j, k), patchNoise(i + 0.33 + k * 0.33, j + 0.33 + (1 - k) * 0.33)));
      }
    }
  }
  if (opts.skirt !== false) {
    // Box edges, walked counter-clockwise; each step is a quad from the ground down to the base.
    const edge: [number, number][] = [];
    for (let i = 0; i < nx; i++) edge.push([i, 0]);
    for (let j = 1; j < ny; j++) edge.push([nx - 1, j]);
    for (let i = nx - 2; i >= 0; i--) edge.push([i, ny - 1]);
    for (let j = ny - 2; j >= 0; j--) edge.push([0, j]);
    const bottom = -BASE_DEPTH;
    for (let k = 0; k < edge.length - 1; k++) {
      const [ia, ja] = edge[k];
      const [ib, jb] = edge[k + 1];
      if (!hm.ground(ia, ja) && !hm.ground(ib, jb)) continue;
      const a: [number, number, number] = [X(ia), Y(ja), PLAIN_Y + hm.vertex(ia, ja)];
      const b: [number, number, number] = [X(ib), Y(jb), PLAIN_Y + hm.vertex(ib, jb)];
      // Outward-facing: seen from outside, a is on the right... (a -> b runs CCW round the box).
      tri([a, [a[0], a[1], bottom], [b[0], b[1], bottom]], 'plinthSide');
      tri([a, [b[0], b[1], bottom], b], 'plinthSide');
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new Float32BufferAttribute(col, 3));
  geo.computeVertexNormals(); // non-indexed: flat faces
  geo.computeBoundingSphere();
  return geo;
}

/** Up-component of the unit normal of a data-coords triangle (x, y, height). */
export function faceUp(t: [number, number, number][]): number {
  const [a, b, c] = t;
  const ux = b[0] - a[0];
  const uy = b[1] - a[1];
  const uz = b[2] - a[2];
  const vx = c[0] - a[0];
  const vy = c[1] - a[1];
  const vz = c[2] - a[2];
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  return Math.abs(nz) / (Math.hypot(nx, ny, nz) || 1);
}

/** The terrain mesh (one draw call + its shadow pass). */
export function buildTerrain(hm: Heightmap): Mesh {
  const mesh = new Mesh(terrainGeometry(hm), toonVertex());
  mesh.name = 'hills:terrain';
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  return mesh;
}
