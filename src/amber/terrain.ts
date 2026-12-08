import { BufferGeometry, Color, Float32BufferAttribute } from 'three';
import { palette, type PaletteKey } from '../render/palette';
import { RidePath, STRIP_END_Y } from './ride';

/*
 * The Amber island's ground (p4-amber): a chunk of Aravalli hillside cut out on a stepped
 * 3 m grid and floating on its earth sides, like a diorama. Data coords (x east, y north),
 * metres, island centre = origin. Maota Lake sits at the south foot, the palace climbs the
 * slope behind it and the ridge (with the ramparts) runs along the north edge.
 *
 * Pure height / mask functions (tested) plus two geometry builders with palette colours baked
 * per vertex, so the whole ground is ONE draw call.
 */

export const ISLAND = {
  rx: 150,
  ry: 125,
  cell: 3,
  /** Depth of the earth sides below y = 0. */
  depth: 16,
  /** Earth strata band height on the sides. */
  band: 3.5,
} as const;

export const WATER_Y = 0;

/** Maota Lake: an ellipse below the fort. */
export const LAKE = { cx: 22, cy: -60, rx: 74, ry: 34 } as const;

/** Kesar Kyari, the saffron garden island in the lake (square, metres). */
export const KESAR = { cx: -4, cy: -58, size: 26, top: 1.4 } as const;

/** Jaigarh's summit at the north-west corner (a local peak). */
export const JAIGARH = { cx: -100, cy: 82 } as const;

const smooth = (t: number) => {
  const k = Math.min(1, Math.max(0, t));
  return k * k * (3 - 2 * k);
};
const smoothstep = (a: number, b: number, x: number) => smooth((x - a) / (b - a));

/** Deterministic lattice hash in [0, 1). */
export function hash2(ix: number, iy: number, seed = 7): number {
  let h = Math.imul(ix | 0, 374761393) ^ Math.imul(iy | 0, 668265263) ^ Math.imul(seed, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Smooth value noise in [0, 1). */
export function vnoise(x: number, y: number, seed = 7): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = smooth(x - ix);
  const fy = smooth(y - iy);
  const a = hash2(ix, iy, seed);
  const b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed);
  const d = hash2(ix + 1, iy + 1, seed);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

/** True inside the island outline (a wobbly rounded rectangle). */
export function onIsland(x: number, y: number): boolean {
  const ang = Math.atan2(y / ISLAND.ry, x / ISLAND.rx);
  const wobble = 1 - 0.07 * vnoise(Math.cos(ang) * 3 + 10, Math.sin(ang) * 3 + 10, 3);
  const p = 3.2;
  return Math.abs(x / ISLAND.rx) ** p + Math.abs(y / ISLAND.ry) ** p < wobble ** p;
}

let roadPath: RidePath | null = null;
/** Distance to the island stretch of the road (the strip handles the rest). */
export function roadDistance(x: number, y: number): number {
  if (y < STRIP_END_Y - 20) return Infinity;
  roadPath ??= new RidePath();
  return roadPath.distance(x, y);
}

/** Lake shape value: < 1 inside the (wobbly) ellipse. The north shore stays straight along the fort. */
export const lakeD = (x: number, y: number) => {
  const e = ((x - LAKE.cx) / LAKE.rx) ** 2 + ((y - LAKE.cy) / LAKE.ry) ** 2;
  const north = smooth((y - LAKE.cy) / (LAKE.ry * 0.6));
  return e * (1 + (vnoise(x / 22, y / 22, 41) - 0.5) * 0.55 * (1 - north)) - 0.12 * north * smooth(1 - Math.abs(x - LAKE.cx) / LAKE.rx);
};

/**
 * Ground height (m above the lake surface) at a data point. The slope climbs from the lake
 * northwards to a ~40 m ridge; the valley flanks rise east and west; Jaigarh's summit tops
 * the north-west corner. The lake is a basin below WATER_Y, the road corridor is levelled.
 */
export function groundHeight(x: number, y: number): number {
  const t = smooth((y + 32) / 150);
  let h = 1.2 + 36 * t ** 1.15;
  // Valley flanks east and west (low in the south, where the road comes in).
  h += 16 * smoothstep(55, 150, Math.abs(x)) * smooth((y + 70) / 120);
  // Jaigarh summit.
  const dj = Math.hypot(x - JAIGARH.cx, y - JAIGARH.cy);
  h += 14 * (1 - smoothstep(10, 70, dj));
  // Rough hillside, none on the flat lake shore.
  h += (vnoise(x / 26, y / 26) - 0.5) * 7 * smooth((y + 30) / 50);
  h += (vnoise(x / 9, y / 9, 11) - 0.5) * 1.6 * smooth((y + 20) / 40);
  // The palace spur: the slope under the fort never rises above its terraces.
  const fw = (1 - smoothstep(0, 16, Math.max(-74 - x, x - 52, 0))) * (1 - smoothstep(0, 16, Math.max(-28 - y, y - 78, 0)));
  if (fw > 0) h -= fw * Math.max(0, h - (12 + (y + 24) * 0.16));
  // Lake basin.
  const d = lakeD(x, y);
  if (d < 1.3) h = Math.min(h, -2.2 + 3.4 * smoothstep(0.75, 1.3, d));
  // Road corridor levelled at 1 m.
  const r = roadDistance(x, y);
  if (r < 16) h = 1 + (h - 1) * smoothstep(6, 16, r);
  return h;
}

/** Ground colour for a top cell. */
function topColour(x: number, y: number, h: number, slope: number): PaletteKey {
  if (h < 0.2) return 'amberEarthDark'; // lake bed (under water)
  if (roadDistance(x, y) < 5.5) return 'amberVerge';
  const n = hash2(Math.floor(x / 3), Math.floor(y / 3), 5);
  if (h < 2.2 && lakeD(x, y) < 2.6) return n < 0.2 ? 'amberField' : 'amberGrass';
  if (slope > 0.75) return n < 0.5 ? 'amberHillRock' : 'amberHillRockDark';
  const patch = vnoise(x / 14, y / 14, 21);
  if (patch < 0.38) return n < 0.12 ? 'amberHillRock' : 'amberHillDry';
  return n < 0.1 ? 'amberHillDry' : 'amberHillScrub';
}

const STRATA: PaletteKey[] = ['amberEarth', 'amberEarthDark', 'amberEarth', 'amberEarthLight'];

/** Vertex-coloured triangle soup builder. */
class Soup {
  readonly pos: number[] = [];
  readonly col: number[] = [];
  private readonly c = new Color();

  /** Quad a-b-c-d (counter-clockwise seen from the front), world coords. */
  quad(a: number[], b: number[], c: number[], d: number[], colour: PaletteKey): void {
    this.c.setHex(palette[colour]);
    for (const p of [a, b, c, a, c, d]) {
      this.pos.push(p[0], p[1], p[2]);
      this.col.push(this.c.r, this.c.g, this.c.b);
    }
  }

  geometry(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new Float32BufferAttribute(this.col, 3));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
}
export { Soup };

/**
 * One vertical side quad from (a) to (b) (data coords), split into strata bands from the
 * base up to the corner heights ha / hb. Seen from outside when the island is on the left of a -> b (seen from above).
 */
export function sideQuads(soup: Soup, a: [number, number], b: [number, number], ha: number, hb: number, depth: number, topBand: PaletteKey): void {
  const top = Math.max(ha, hb);
  for (let y0 = -depth, i = 0; y0 < top; y0 += ISLAND.band, i++) {
    const y1 = y0 + ISLAND.band;
    const ta = Math.min(y1, ha);
    const tb = Math.min(y1, hb);
    const ba = Math.min(y0, ha);
    const bb = Math.min(y0, hb);
    if (ta <= ba && tb <= bb) continue;
    const last = y1 >= top;
    const colour = last && top - y0 < ISLAND.band ? topBand : STRATA[(i + 400) % STRATA.length];
    soup.quad([a[0], ba, -a[1]], [b[0], bb, -b[1]], [b[0], tb, -b[1]], [a[0], ta, -a[1]], colour);
  }
}

export interface IslandGrid {
  nx: number;
  ny: number;
  x0: number;
  y0: number;
  inside: Uint8Array;
  /** Corner heights, (nx + 1) x (ny + 1). */
  h: Float32Array;
}

/** Sample the island on its grid: which cells are inside, and the corner heights. */
export function islandGrid(): IslandGrid {
  const c = ISLAND.cell;
  const nx = Math.ceil((2 * ISLAND.rx) / c);
  const ny = Math.ceil((2 * ISLAND.ry) / c);
  const x0 = -nx * c * 0.5;
  const y0 = -ny * c * 0.5;
  const inside = new Uint8Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) inside[j * nx + i] = onIsland(x0 + (i + 0.5) * c, y0 + (j + 0.5) * c) ? 1 : 0;
  const h = new Float32Array((nx + 1) * (ny + 1));
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) h[j * (nx + 1) + i] = groundHeight(x0 + i * c, y0 + j * c);
  return { nx, ny, x0, y0, inside, h };
}

/** The island ground: stepped-outline top surface plus earth sides, one geometry. */
export function buildTerrainGeometry(g: IslandGrid): BufferGeometry {
  const soup = new Soup();
  const c = ISLAND.cell;
  const H = (i: number, j: number) => g.h[j * (g.nx + 1) + i];
  const isIn = (i: number, j: number) => i >= 0 && j >= 0 && i < g.nx && j < g.ny && g.inside[j * g.nx + i] === 1;
  for (let j = 0; j < g.ny; j++) {
    for (let i = 0; i < g.nx; i++) {
      if (!isIn(i, j)) continue;
      const xa = g.x0 + i * c;
      const ya = g.y0 + j * c;
      const xb = xa + c;
      const yb = ya + c;
      const h00 = H(i, j);
      const h10 = H(i + 1, j);
      const h11 = H(i + 1, j + 1);
      const h01 = H(i, j + 1);
      const slope = (Math.max(h00, h10, h11, h01) - Math.min(h00, h10, h11, h01)) / c;
      const top = topColour(xa + c / 2, ya + c / 2, (h00 + h10 + h11 + h01) / 4, slope);
      // Top (data CCW = seen from above in three.js since z = -y).
      soup.quad([xa, h00, -ya], [xb, h10, -ya], [xb, h11, -yb], [xa, h01, -yb], top);
      const rim: PaletteKey = top === 'amberHillRock' || top === 'amberHillRockDark' ? 'amberHillRockDark' : 'amberEarthLight';
      // Sides where the neighbour is outside (island on the left of each edge).
      if (!isIn(i, j - 1)) sideQuads(soup, [xa, ya], [xb, ya], h00, h10, ISLAND.depth, rim); // south
      if (!isIn(i + 1, j)) sideQuads(soup, [xb, ya], [xb, yb], h10, h11, ISLAND.depth, rim); // east
      if (!isIn(i, j + 1)) sideQuads(soup, [xb, yb], [xa, yb], h11, h01, ISLAND.depth, rim); // north
      if (!isIn(i - 1, j)) sideQuads(soup, [xa, yb], [xa, ya], h01, h00, ISLAND.depth, rim); // west
    }
  }
  return soup.geometry();
}

/** Water cells of the island grid (any corner below the surface), as [x0, y0, x1, y1] rects. */
export function waterRects(g: IslandGrid): [number, number, number, number][] {
  const c = ISLAND.cell;
  const out: [number, number, number, number][] = [];
  for (let j = 0; j < g.ny; j++) {
    for (let i = 0; i < g.nx; i++) {
      if (!g.inside[j * g.nx + i]) continue;
      const hs = [g.h[j * (g.nx + 1) + i], g.h[j * (g.nx + 1) + i + 1], g.h[(j + 1) * (g.nx + 1) + i], g.h[(j + 1) * (g.nx + 1) + i + 1]];
      if (Math.min(...hs) < WATER_Y) out.push([g.x0 + i * c, g.y0 + j * c, g.x0 + (i + 1) * c, g.y0 + (j + 1) * c]);
    }
  }
  return out;
}

/** Flat water quads (data rects) at height y, as one geometry (no colours: the material sets them). */
export function buildWaterGeometry(rects: { r: [number, number, number, number]; y: number }[]): BufferGeometry {
  const pos: number[] = [];
  for (const { r, y } of rects) {
    const [xa, ya, xb, yb] = r;
    pos.push(xa, y, -ya, xb, y, -ya, xb, y, -yb, xa, y, -ya, xb, y, -yb, xa, y, -yb);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}
