import { Vector3 } from 'three';
import { hillsHeightmap, type Heightmap } from '../hills/terrain';
import { at, Batch } from '../world/instancing';
import { addWallRun, HILL_WALL, wallBatches } from './hillWalls';
import { applyFrame, atY } from './isarlat';
import { placementMatrix, type LandmarkDef, type LandmarkPlacement } from './registry';
import { unitArch, unitBox, unitFinial, unitHemisphere } from './shapes';

/*
 * Nahargarh Fort (Sawai Jai Singh II, 1734) on the Aravalli ridge above the city, and the
 * Madhavendra Bhawan inside it (Sawai Madho Singh, 1880s): a two-storey cream-ochre palace of
 * nine matching suites round a courtyard, rooftop pavilions with curved bangla roofs, square
 * corner towers with domed chhatris, on a stone terrace levelled into the ridge, inside a
 * crenellated enclosure that follows the ground.
 *
 * Mostly seen from far out, so the parts are big and few. The OSM footprint (relation 2181610)
 * gives the anchor, the long axis and the size (scripts/fetch_hills.py -> data/hills/hills.json).
 * Local frame: x along the long side, y up (absolute height: the anchor sits at y = 0 and the
 * builder lifts everything onto the ridge), +z out of the front towards `facingDeg`.
 */

export const NAHARGARH = {
  /** Palace footprint fallback when the placement has no size (m). */
  length: 120,
  width: 64,
  /** The OSM outline includes the forecourt: the palace block is this share of it. */
  fill: 0.82,
  wingDepth: 15,
  storeyH: 5.4,
  storeys: 2,
  /** Terrace margin round the palace, and how deep it reaches below the lowest ground. */
  terrace: 5,
  sink: 4,
  windowStep: 4.2,
  windowW: 1.3,
  windowH: 2.0,
  /** Rooftop pavilions per long wing / short wing. */
  pavLong: 3,
  pavShort: 1,
  pavW: 8,
  pavD: 6,
  pavH: 3.6,
  towerW: 7,
  towerUp: 4.5,
  domeW: 5.6,
  domeH: 3.2,
  /** The enclosure wall: this far outside the terrace. */
  enclosure: 18,
} as const;

export interface NahargarhPlacement extends LandmarkPlacement {
  data?: { length?: number; width?: number };
}

type P2 = [number, number];

/** Palace size (length along x, width along z) from the placement. */
export function palaceSize(p: NahargarhPlacement, n = NAHARGARH): { L: number; W: number } {
  const L = (p.data?.length ?? n.length / n.fill) * n.fill;
  const W = (p.data?.width ?? n.width / n.fill) * n.fill;
  return { L, W };
}

/** Local (x, z) -> data coords (x east, y north) through the placement. */
export function localToData(p: Pick<LandmarkPlacement, 'anchor' | 'facingDeg'>, x: number, z: number): P2 {
  const v = new Vector3(x, 0, z).applyMatrix4(placementMatrix(p));
  return [v.x, -v.z];
}

/** Lowest and highest ground (three.js y) under a local rectangle, sampled on a ~10 m grid. */
export function groundRange(p: Pick<LandmarkPlacement, 'anchor' | 'facingDeg'>, hm: Heightmap, hx: number, hz: number): { lo: number; hi: number } {
  let lo = Infinity;
  let hi = -Infinity;
  const nx = Math.max(2, Math.ceil((2 * hx) / 10));
  const nz = Math.max(2, Math.ceil((2 * hz) / 10));
  for (let i = 0; i <= nx; i++) {
    for (let k = 0; k <= nz; k++) {
      const [x, y] = localToData(p, -hx + (2 * hx * i) / nx, -hz + (2 * hz * k) / nz);
      const g = hm.heightAt(x, y);
      lo = Math.min(lo, g);
      hi = Math.max(hi, g);
    }
  }
  return { lo, hi };
}

/** All parts in the local frame. */
export function nahargarhParts(p: NahargarhPlacement, hm: Heightmap | null = hillsHeightmap, n = NAHARGARH): Batch[] {
  const { L, W } = palaceSize(p, n);
  const tx = L / 2 + n.terrace;
  const tz = W / 2 + n.terrace;
  const g = hm ? groundRange(p, hm, tx, tz) : { lo: 0, hi: 0 };
  const F = g.hi + 0.4; // palace floor: the terrace top, levelled to the highest ground

  const b = {
    terrace: new Batch('ng:terrace', unitBox, 'fortStoneShade'),
    coping: new Batch('ng:coping', unitBox, 'fortStone'),
    wing: new Batch('ng:wing', unitBox, 'fortPalace'),
    court: new Batch('ng:court', unitBox, 'fortStone'),
    band: new Batch('ng:band', unitBox, 'fortTrim'),
    roof: new Batch('ng:roof', unitBox, 'fortRoof'),
    parapet: new Batch('ng:parapet', unitBox, 'fortPalaceShade'),
    window: new Batch('ng:window', unitBox, 'fortOpening', false),
    windowTop: new Batch('ng:windowTop', unitArch, 'fortOpening', false),
    pav: new Batch('ng:pav', unitBox, 'fortPalace'),
    pavRoof: new Batch('ng:pavRoof', unitArch, 'fortDome'),
    tower: new Batch('ng:tower', unitBox, 'fortPalaceShade'),
    pillar: new Batch('ng:pillar', unitBox, 'fortTrim'),
    dome: new Batch('ng:dome', unitHemisphere, 'fortDome'),
    finial: new Batch('ng:finial', unitFinial, 'palaceGold'),
    gate: new Batch('ng:gate', unitBox, 'fortStone'),
    gateArch: new Batch('ng:gateArch', unitArch, 'fortOpening', false),
    gateDoor: new Batch('ng:gateDoor', unitBox, 'fortOpening', false),
  };

  // Stone terrace levelled into the ridge.
  b.terrace.add(at(0, (g.lo - n.sink + F) / 2, 0, 2 * tx, F - (g.lo - n.sink), 2 * tz));
  b.coping.add(at(0, F + 0.1, 0, 2 * tx + 0.4, 0.3, 2 * tz + 0.4));

  // Four wings round the courtyard.
  const H = n.storeys * n.storeyH;
  const d = n.wingDepth;
  const wings: [number, number, number, number][] = [
    [0, W / 2 - d / 2, L, d], // front
    [0, -W / 2 + d / 2, L, d], // back
    [-L / 2 + d / 2, 0, d, W - 2 * d], // left
    [L / 2 - d / 2, 0, d, W - 2 * d], // right
  ];
  for (const [x, z, sx, sz] of wings) {
    b.wing.add(at(x, F + H / 2, z, sx, H, sz));
    b.roof.add(at(x, F + H + 0.05, z, sx - 0.4, 0.2, sz - 0.4));
  }
  b.court.add(at(0, F + 0.25, 0, L - 2 * d, 0.3, W - 2 * d));
  // Storey band and cornice, parapet round the outer edge.
  for (let s = 1; s <= n.storeys; s++) b.band.add(at(0, F + s * n.storeyH - 0.2, 0, L + 0.5, 0.4, W + 0.5));
  for (const [x, z, sx, sz] of [
    [0, W / 2, L + 0.6, 0.5],
    [0, -W / 2, L + 0.6, 0.5],
    [-L / 2, 0, 0.5, W],
    [L / 2, 0, 0.5, W],
  ] as const) {
    b.parapet.add(at(x, F + H + 0.5, z, sx, 1.0, sz));
  }

  // Windows on the four outer faces, both storeys.
  const faces: { len: number; place: (t: number) => [number, number, number] }[] = [
    { len: L, place: (t) => [t, W / 2 + 0.03, 0] },
    { len: L, place: (t) => [t, -W / 2 - 0.03, Math.PI] },
    { len: W, place: (t) => [L / 2 + 0.03, t, Math.PI / 2] },
    { len: W, place: (t) => [-L / 2 - 0.03, t, -Math.PI / 2] },
  ];
  for (const f of faces) {
    const count = Math.floor((f.len - 2 * n.towerW) / n.windowStep);
    for (let i = 0; i < count; i++) {
      const t = -((count - 1) * n.windowStep) / 2 + i * n.windowStep;
      const [x, z, r] = f.place(t);
      for (let s = 0; s < n.storeys; s++) {
        const y = F + s * n.storeyH + 1.4 + n.windowH / 2;
        b.window.add(atY(x, y, z, n.windowW, n.windowH, 0.1, r));
        b.windowTop.add(atY(x, y + n.windowH / 2 + n.windowW / 4, z, n.windowW, n.windowW / 2, 0.1, r));
      }
    }
  }

  // Rooftop pavilions (the suites' upper rooms) with curved bangla roofs along the wings.
  const pav = (x: number, z: number, rot: number) => {
    const y0 = F + H;
    b.pav.add(atY(x, y0 + n.pavH / 2, z, n.pavW, n.pavH, n.pavD, rot));
    // The arch's axis is its local z: turn it a quarter so the ridge runs along the wing.
    b.pavRoof.add(atY(x, y0 + n.pavH + 0.9, z, n.pavD + 0.6, 1.8, n.pavW + 0.6, rot + Math.PI / 2));
  };
  for (let i = 0; i < n.pavLong; i++) {
    const x = -L / 2 + n.towerW + ((L - 2 * n.towerW) * (i + 0.5)) / n.pavLong;
    pav(x, W / 2 - d / 2, 0);
    pav(x, -W / 2 + d / 2, 0);
  }
  for (let i = 0; i < n.pavShort; i++) {
    pav(-L / 2 + d / 2, 0, Math.PI / 2);
    pav(L / 2 - d / 2, 0, Math.PI / 2);
  }

  // Square corner towers rising above the roof, each with an open domed chhatri.
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const x = sx * (L / 2 - n.towerW / 2 + 0.6);
      const z = sz * (W / 2 - n.towerW / 2 + 0.6);
      const top = F + H + n.towerUp;
      b.tower.add(at(x, (F + top) / 2, z, n.towerW, top - F, n.towerW));
      b.band.add(at(x, top + 0.2, z, n.towerW + 0.6, 0.4, n.towerW + 0.6));
      const r = n.domeW / 2 - 0.4;
      for (const [px, pz] of [
        [-r, -r],
        [-r, r],
        [r, -r],
        [r, r],
      ]) {
        b.pillar.add(at(x + px, top + 0.4 + 1.2, z + pz, 0.45, 2.4, 0.45));
      }
      const yd = top + 0.4 + 2.4;
      b.band.add(at(x, yd + 0.15, z, n.domeW + 0.6, 0.3, n.domeW + 0.6));
      b.dome.add(at(x, yd + 0.3 + n.domeH / 2, z, n.domeW, n.domeH * 2, n.domeW));
      b.finial.add(at(x, yd + 0.3 + n.domeH + 0.6, z, 0.4, 1.4, 0.4));
    }
  }

  const parts: Batch[] = Object.values(b);

  // Crenellated enclosure following the ridge (world frame, then into the local frame), with
  // a gateway in the front wall.
  if (hm) {
    const ex = tx + n.enclosure;
    const ez = tz + n.enclosure;
    const gateHalf = 6;
    const ring: P2[][] = [
      [
        [gateHalf, ez],
        [ex, ez],
        [ex, -ez],
        [-ex, -ez],
        [-ex, ez],
        [-gateHalf, ez],
      ],
    ];
    const wb = wallBatches('ng');
    for (const run of ring) addWallRun(wb, run.map(([x, z]) => localToData(p, x, z)), hm, HILL_WALL, -Infinity);
    const toLocal = placementMatrix(p).invert();
    parts.push(...applyFrame(Object.values(wb), toLocal));
    // Gateway: a tall block over the gap with an arch, on the local ground.
    const [gx, gy] = localToData(p, 0, ez);
    const gg = hm.heightAt(gx, gy);
    const gh = HILL_WALL.height + 4;
    b.gate.add(at(0, gg - 1 + (gh + 1) / 2, ez, 2 * gateHalf + 2, gh + 1, HILL_WALL.thick + 2));
    b.gateDoor.add(at(0, gg + 2.4, ez + HILL_WALL.thick / 2 + 1.03, 4, 4.8, 0.1));
    b.gateArch.add(at(0, gg + 4.8 + 1, ez + HILL_WALL.thick / 2 + 1.03, 4, 2, 0.1));
  }
  return parts;
}

export const nahargarh: LandmarkDef<NahargarhPlacement> = {
  id: 'nahargarh',
  build: (p) => ({ batches: nahargarhParts(p) }),
};

/** Ground height at the palace (three.js y), for tests and the info-card pin. */
export function nahargarhFloor(p: NahargarhPlacement, hm: Heightmap, n = NAHARGARH): number {
  const { L, W } = palaceSize(p, n);
  return groundRange(p, hm, L / 2 + n.terrace, W / 2 + n.terrace).hi + 0.4;
}

