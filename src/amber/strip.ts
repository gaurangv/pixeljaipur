import type { BufferGeometry } from 'three';
import type { PaletteKey } from '../render/palette';
import { mulberry32, range } from '../world/rng';
import { Kit, unitBlob, unitDome } from './kit';
import { RidePath, STRIP_END_Y } from './ride';
import { hash2, sideQuads, Soup } from './terrain';

/*
 * Amer Road for the jeep ride (p4-amber): a floating strip of land carrying the road, with
 * mustard fields, Aravalli hills and trees beside it, a chai stall and Jal Mahal in Man Sagar
 * on its own little floating island. Data coords, island frame. One vertex-coloured geometry
 * for the strip (and the road on the island); the props go into the shared Kit.
 */

export const STRIP = {
  top: 1.3,
  depth: 9,
  road: 3.6,
  verge: 4.6,
  shoulder: 9,
} as const;

/** Jal Mahal's lake island beside the road (data rect), water at y = 0.7. */
export const JAL = { x0: -32, x1: 32, y0: -610, y1: -560, water: 0.7 } as const;

interface Section {
  x: number;
  y: number;
  nx: number;
  ny: number;
  w: number;
  s: number;
}

/** Cross-sections along the path up to the strip end, with the strip half-width at each. */
function sections(path: RidePath): { strip: Section[]; island: Section[] } {
  const strip: Section[] = [];
  const island: Section[] = [];
  const step = 4;
  const n = Math.ceil(path.length / step);
  let endS = path.length;
  for (let i = 0; i <= n; i++) {
    const p = path.at(i * step);
    if (p.y >= STRIP_END_Y) {
      endS = Math.min(endS, p.s);
    }
  }
  for (let i = 0; i <= n; i++) {
    const p = path.at(i * step);
    const nx = -Math.sin(p.heading);
    const ny = Math.cos(p.heading);
    // Wider in the open country, narrowing to the road where it meets the island.
    const taper = Math.min(1, Math.max(0, (endS - p.s) / 90));
    const w = STRIP.shoulder + 1 + (24 + 8 * Math.sin(p.s / 47) + 5 * Math.sin(p.s / 19)) * taper;
    const sec = { x: p.x, y: p.y, nx, ny, w, s: p.s };
    if (p.s <= endS) strip.push(sec);
    if (p.s >= endS - 12) island.push(sec);
  }
  return { strip, island };
}

const pt = (s: Section, off: number, z: number) => [s.x + s.nx * off, z, -(s.y + s.ny * off)];

function fieldColour(i: number, side: number): PaletteKey {
  const h = hash2(Math.floor(i / 6), side, 17);
  return h < 0.4 ? 'amberMustard' : h < 0.6 ? 'amberField' : h < 0.85 ? 'amberHillScrub' : 'amberHillDry';
}

/** The strip and the island road as one geometry. */
export function buildStripGeometry(path: RidePath): BufferGeometry {
  const soup = new Soup();
  const { strip, island } = sections(path);
  const T = STRIP.top;
  const road = (a: Section, b: Section, i: number, z: number) => {
    soup.quad(pt(a, STRIP.road, z), pt(a, -STRIP.road, z), pt(b, -STRIP.road, z), pt(b, STRIP.road, z), 'amberRoad');
    // Centre-line dashes.
    if (i % 3 === 0) soup.quad(pt(a, 0.12, z + 0.02), pt(a, -0.12, z + 0.02), pt(b, -0.12, z + 0.02), pt(b, 0.12, z + 0.02), 'amberRoadLine');
  };
  for (let i = 0; i < strip.length - 1; i++) {
    const a = strip[i];
    const b = strip[i + 1];
    road(a, b, i, T + 0.02);
    for (const side of [1, -1]) {
      const bands: [number, number, PaletteKey][] = [
        [STRIP.road, STRIP.verge, 'amberVerge'],
        [STRIP.verge, STRIP.shoulder, hash2(i, side, 3) < 0.2 ? 'amberHillDry' : 'amberVerge'],
      ];
      for (const [o0, o1, c] of bands) {
        const q = [pt(a, side * o0, T), pt(a, side * o1, T), pt(b, side * o1, T), pt(b, side * o0, T)];
        if (side > 0) soup.quad(q[1], q[0], q[3], q[2], c);
        else soup.quad(q[0], q[1], q[2], q[3], c);
      }
      // Fields out to the edge (each edge vertex at its own width).
      const qa0 = pt(a, side * STRIP.shoulder, T);
      const qa1 = pt(a, side * a.w, T);
      const qb1 = pt(b, side * b.w, T);
      const qb0 = pt(b, side * STRIP.shoulder, T);
      const fc = fieldColour(i, side);
      if (side > 0) soup.quad(qa1, qa0, qb0, qb1, fc);
      else soup.quad(qa0, qa1, qb1, qb0, fc);
      // Field furrows on mustard: darker stripes every other section.
      if (fc === 'amberMustard' && i % 2 === 0) {
        const fa = pt(a, side * (STRIP.shoulder + 2), T + 0.01);
        const fb = pt(a, side * (a.w - 2), T + 0.01);
        const gb = pt(b, side * (b.w - 2), T + 0.01);
        const ga = pt(b, side * (STRIP.shoulder + 2), T + 0.01);
        if (side > 0) soup.quad(fb, fa, ga, gb, 'amberField');
        else soup.quad(fa, fb, gb, ga, 'amberField');
      }
    }
    // Earth sides: the right edge runs forward, the left edge backward (strip always on the left of each edge).
    const ra = [a.x + a.nx * -a.w, a.y + a.ny * -a.w] as [number, number];
    const rb = [b.x + b.nx * -b.w, b.y + b.ny * -b.w] as [number, number];
    const la = [a.x + a.nx * a.w, a.y + a.ny * a.w] as [number, number];
    const lb = [b.x + b.nx * b.w, b.y + b.ny * b.w] as [number, number];
    sideQuads(soup, ra, rb, T, T, STRIP.depth, 'amberEarthLight');
    sideQuads(soup, lb, la, T, T, STRIP.depth, 'amberEarthLight');
  }
  // Start cap (left to right).
  const s0 = strip[0];
  sideQuads(soup, [s0.x + s0.nx * s0.w, s0.y + s0.ny * s0.w], [s0.x - s0.nx * s0.w, s0.y - s0.ny * s0.w], T, T, STRIP.depth, 'amberEarthLight');
  // The road on across the island (the terrain is levelled under it).
  for (let i = 0; i < island.length - 1; i++) road(island[i], island[i + 1], i, T + 0.04);
  return soup.geometry();
}

/** Strip props: hills, trees, a chai stall, milestones, Jal Mahal on its lake island. */
export function buildStripProps(k: Kit, path: RidePath, seed: number): void {
  const rng = mulberry32(seed * 7919 + 13);
  const { strip } = sections(path);
  const T = STRIP.top;
  for (let i = 4; i < strip.length - 6; i++) {
    const s = strip[i];
    // Hills on the strip edges every ~60 m, alternating sides.
    if (i % 15 === 0) {
      const side = (i / 15) % 2 === 0 ? 1 : -1;
      const r = range(rng, 8, 13);
      const off = side * (s.w - r * 0.8);
      if (Math.abs(off) > STRIP.shoulder + r * 0.6) {
        const h = range(rng, 7, 12);
        const hx = s.x + s.nx * off;
        const hy = s.y + s.ny * off;
        k.dome(rng() < 0.5 ? 'amberHillScrub' : 'amberHillDry', hx, hy, r, T - 0.5, h);
        k.dome('amberHillRock', hx + s.nx * side * 4, hy + s.ny * side * 4 + 3, r * 0.6, T - 0.3, h * 0.75);
        k.put(unitDome, 'amberHillRockDark', hx - 2, hy - 1, T + h * 0.9, r * 0.5, r * 0.5, h * 0.4, rng() * 6);
        tree(k, hx + r * 0.5, hy - r * 0.4, T + h * 0.45, 1.4, rng);
      }
    }
    // Roadside trees.
    if (i % 4 === 0) {
      for (const side of [1, -1]) {
        if (rng() < 0.35) continue;
        const off = side * range(rng, 6.5, 10);
        tree(k, s.x + s.nx * off, s.y + s.ny * off, T, range(rng, 1.6, 2.6), rng);
      }
    }
    // Field trees (khejri) further out.
    if (i % 7 === 3 && rng() < 0.7) {
      const side = rng() < 0.5 ? 1 : -1;
      const off = side * range(rng, STRIP.shoulder + 4, s.w - 3);
      tree(k, s.x + s.nx * off, s.y + s.ny * off, T, range(rng, 1.4, 2.2), rng);
    }
    // Milestones every ~100 m.
    if (i % 25 === 12) {
      const x = s.x + s.nx * 5.2;
      const y = s.y + s.ny * 5.2;
      k.boxC('amberCream', x, y, 0.5, 0.25, T, T + 0.6);
      k.boxC('amberSaffron', x, y, 0.52, 0.27, T + 0.6, T + 0.85);
    }
  }
  // A chai stall with a striped awning and a bench, a third of the way along.
  const c = strip[Math.floor(strip.length * 0.38)];
  const cx = c.x + c.nx * -7.5;
  const cy = c.y + c.ny * -7.5;
  k.boxC('cartWood', cx, cy, 3, 2, T, T + 1.0);
  k.boxC('awningRed', cx, cy, 3.6, 2.6, T + 2.2, T + 2.4);
  for (const sx of [-1.6, 1.6]) for (const sy of [-1.1, 1.1]) k.boxC('cartWood', cx + sx, cy + sy, 0.15, 0.15, T, T + 2.2);
  k.boxC('bzCopper', cx, cy, 0.5, 0.5, T + 1.0, T + 1.4);
  k.boxC('cartWood', cx + c.nx * 2.2, cy + c.ny * 2.2, 2.4, 0.5, T, T + 0.5);

  jalMahal(k);
}

/** A neem / khejri: trunk and two canopy blobs. */
export function tree(k: Kit, x: number, y: number, z: number, r: number, rng: () => number): void {
  const h = r * 1.1 + 1.4;
  k.boxC('trunk', x, y, 0.35, 0.35, z, z + h);
  k.put(unitBlob, rng() < 0.5 ? 'treeDark' : 'treeMid', x, y, z + h + r * 0.2, 2 * r, 2 * r, 1.4 * r, rng() * 6);
  k.put(unitBlob, 'treeLight', x + r * 0.25, y + r * 0.2, z + h + r * 0.6, 1.3 * r, 1.3 * r, 0.9 * r, rng() * 6);
}

/** Jal Mahal: the water palace in Man Sagar, on its own little floating island. */
function jalMahal(k: Kit) {
  const { x0, x1, y0, y1, water } = JAL;
  k.box('amberEarth', x0, x1, y0, y1, -7, 0.3);
  k.box('amberEarthDark', x0 - 0.1, x1 + 0.1, y0 - 0.1, y1 + 0.1, -4.5, -3, false);
  k.box('amberHillDry', x0, x1, y0, y1, 0.3, 0.5, false);
  // Ghat rim round the water.
  for (const [ax, ay, bx, by] of [[x0 + 2, y0 + 2, x1 - 2, y0 + 2], [x0 + 2, y1 - 2, x1 - 2, y1 - 2], [x0 + 2, y0 + 2, x0 + 2, y1 - 2], [x1 - 2, y0 + 2, x1 - 2, y1 - 2]]) {
    k.seg('amberStoneShade', ax, ay, bx, by, 1.2, 0.3, water + 0.35);
  }
  // The palace: a drowned lower storey, a cream upper storey, octagonal corner chhatris, a central pavilion.
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const w = 16;
  k.boxC('amberStone', cx, cy, w, w, water - 0.5, water + 3.2);
  k.boxC('amberStoneShade', cx, cy, w + 0.3, w + 0.3, water + 3.0, water + 3.4, false);
  k.boxC('amberCream', cx, cy, w - 1, w - 1, water + 3.4, water + 6.4);
  for (let i = 0; i < 5; i++) {
    const u = cx - w / 2 + 2.2 + i * ((w - 4.4) / 4);
    k.arch('amberOpening', 'S', cy - w / 2 + 0.5, u, water + 3.8, 1.2, 2.2, 0.08);
    k.arch('amberOpening', 'E', cx + w / 2 - 0.5, cy - w / 2 + 2.2 + i * ((w - 4.4) / 4), water + 3.8, 1.2, 2.2, 0.08);
  }
  k.boxC('amberStoneLight', cx, cy, w + 0.4, w + 0.4, water + 6.4, water + 6.7);
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const x = cx + sx * (w / 2 - 1.2);
      const y = cy + sy * (w / 2 - 1.2);
      k.cyl('amberCream', x, y, 1.5, water + 6.7, water + 8.8);
      k.dome('amberCream', x, y, 1.6, water + 8.8, 1.5);
      k.finial('amberFrescoGold', x, y, water + 10.2, 0.8);
    }
  }
  k.chhatri(cx, cy, 4.5, water + 6.7);
}
