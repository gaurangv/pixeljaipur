import { Matrix4, Quaternion, Vector3 } from 'three';
import { at, Batch } from '../world/instancing';
import { placementMatrix, type LandmarkDef, type LandmarkPlacement } from './registry';
import { unitArch, unitBox, unitCylinder, unitFinial, unitHemisphere } from './shapes';

/*
 * Isarlat / Swargasuli (Sawai Ishwari Singh, 1749): the slender seven-storey tower just
 * north of Tripolia Bazaar, west of Tripolia Gate, rising above the shop roofs. An
 * eight-sided shaft that tapers storey by storey, a white balcony gallery ringing every
 * floor, small arched windows, and an open domed chhatri pavilion on top.
 *
 * Proportions from photos (Wikimedia Commons, "Isarlat" / "Iswari Minar Swarga Sal") and
 * the OSM footprint (way/631482911, man_made=tower, a ring about 8.5 m across).
 * Change constants, not code.
 *
 * Local (site) frame: x along the bazaar, y up, +z towards the bazaar.
 */

/**
 * Where the tower really stands (data coords, from the OSM tower footprint) and which way
 * its front looks (south across the bazaar, along the city grid). The seam placed the plot
 * from Wikipedia's coordinates, about 100 m off (south of the bazaar); `siteMatrix` moves the
 * tower here whatever the placement says, so it stays right after the curated entry is fixed.
 */
export const ISARLAT_SITE = { xy: [-587.3, 202.4] as [number, number], facingDeg: -102 };

export const ISARLAT = {
  plinthW: 9.6,
  plinthH: 2.6,
  storeys: 7,
  storeyH: 5.0,
  /** Across the flats of the shaft, bottom storey and top storey (it tapers linearly). */
  baseW: 6.4,
  topW: 4.6,
  /** How far each balcony gallery sticks out beyond the shaft, and its railing height. */
  balconyOut: 0.6,
  railH: 0.7,
  /** Arched windows per storey (one on each of the 4 grid-facing sides). */
  windowW: 0.9,
  windowH: 1.6,
  /** Top pavilion: pillar ring radius, pillar height, dome width and height. */
  chhatriR: 2.0,
  chhatriH: 3.0,
  domeW: 5.0,
  domeH: 3.2,
  finialH: 2.0,
} as const;

/** Matrix from a site frame (origin at data `xy`, +z towards `facingDeg`) into the placement's local frame. */
export function siteMatrix(p: Pick<LandmarkPlacement, 'anchor' | 'facingDeg'>, site: { xy: [number, number]; facingDeg: number }): Matrix4 {
  const inv = placementMatrix(p).invert();
  return inv.multiply(placementMatrix({ anchor: site.xy, facingDeg: site.facingDeg }));
}

/** Premultiply every instance of every batch by `m` (in place). */
export function applyFrame(batches: Batch[], m: Matrix4): Batch[] {
  for (const b of batches) for (const x of b.matrices) x.premultiply(m);
  return batches;
}

const _q = new Quaternion();
const _up = new Vector3(0, 1, 0);
/** Like `at`, turned `rotY` radians about the vertical axis. */
export function atY(x: number, y: number, z: number, sx: number, sy: number, sz: number, rotY: number): Matrix4 {
  return new Matrix4().compose(new Vector3(x, y, z), _q.setFromAxisAngle(_up, rotY), new Vector3(sx, sy, sz));
}

/** The 8-sided unit cylinder has a vertex on +z; turn it 22.5 deg so a flat face looks along each axis. */
const FLATS = Math.PI / 8;
/** Across-flats width -> unit-cylinder scale (its 0.5 radius is to the vertices). */
const acrossFlats = (w: number) => w / Math.cos(Math.PI / 8);

/** Shaft width at storey i (0 = bottom). */
export function shaftWidth(i: number, h = ISARLAT): number {
  return h.baseW + ((h.topW - h.baseW) * i) / Math.max(1, h.storeys - 1);
}

/** Top of the finial above street level. */
export function isarlatHeight(h = ISARLAT): number {
  return h.plinthH + h.storeys * h.storeyH + h.railH * 0.4 + h.chhatriH + 0.4 + h.domeH + h.finialH - 0.1;
}

/** All instanced parts in the site frame. */
export function isarlatParts(h = ISARLAT): Batch[] {
  const b = {
    plinth: new Batch('isl:plinth', unitBox, 'sandstone'),
    plinthBand: new Batch('isl:plinthBand', unitBox, 'templePinkDeep'),
    door: new Batch('isl:door', unitBox, 'templeArch', false),
    shaft: new Batch('isl:shaft', unitCylinder, 'templePink'),
    band: new Batch('isl:band', unitCylinder, 'limeWhite'),
    rail: new Batch('isl:rail', unitCylinder, 'limeWhiteShade'),
    window: new Batch('isl:window', unitBox, 'templeArch', false),
    windowTop: new Batch('isl:windowTop', unitArch, 'templeArch', false),
    pillar: new Batch('isl:pillar', unitBox, 'templeCream'),
    dome: new Batch('isl:dome', unitHemisphere, 'limeWhite'),
    finial: new Batch('isl:finial', unitFinial, 'templeGold'),
  };

  // Square sandstone plinth with a pink band and a dark doorway on the bazaar side.
  b.plinth.add(at(0, h.plinthH / 2, 0, h.plinthW, h.plinthH, h.plinthW));
  b.plinthBand.add(at(0, h.plinthH - 0.2, 0, h.plinthW + 0.2, 0.4, h.plinthW + 0.2));
  b.door.add(at(0, 1.0, h.plinthW / 2 + 0.03, 1.4, 2.0, 0.08));

  for (let i = 0; i < h.storeys; i++) {
    const y0 = h.plinthH + i * h.storeyH;
    const w = shaftWidth(i, h);
    const s = acrossFlats(w);
    b.shaft.add(atY(0, y0 + h.storeyH / 2, 0, s, h.storeyH, s, FLATS));
    // Balcony gallery at the top of the storey: a white floor slab and a lighter railing ring.
    const g = acrossFlats(w + 2 * h.balconyOut);
    b.band.add(atY(0, y0 + h.storeyH - 0.15, 0, g, 0.3, g, FLATS));
    b.rail.add(atY(0, y0 + h.storeyH + h.railH / 2, 0, g * 0.98, h.railH, g * 0.98, FLATS));
    // One small arched window on each grid side, mid-storey.
    const wy = y0 + h.storeyH * 0.45;
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2;
      const r = w / 2 + 0.02;
      const x = Math.sin(a) * r;
      const z = Math.cos(a) * r;
      b.window.add(atY(x, wy, z, h.windowW, h.windowH, 0.08, a));
      b.windowTop.add(atY(x, wy + h.windowH / 2 + h.windowW / 4, z, h.windowW, h.windowW / 2, 0.08, a));
    }
  }

  // The chhatri on top: pillar ring on the last gallery floor, a cornice, the dome, a kalash.
  const yTop = h.plinthH + h.storeys * h.storeyH + h.railH * 0.4;
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4 + FLATS;
    b.pillar.add(atY(Math.sin(a) * h.chhatriR, yTop + h.chhatriH / 2, Math.cos(a) * h.chhatriR, 0.35, h.chhatriH, 0.35, a));
  }
  const yCornice = yTop + h.chhatriH;
  const c = acrossFlats(2 * h.chhatriR + 1.0);
  b.band.add(atY(0, yCornice + 0.2, 0, c, 0.4, c, FLATS));
  b.dome.add(at(0, yCornice + 0.4 + h.domeH / 2, 0, h.domeW, h.domeH * 2, h.domeW));
  b.finial.add(at(0, yCornice + 0.4 + h.domeH + h.finialH / 2 - 0.1, 0, 0.5, h.finialH, 0.5));

  return Object.values(b);
}

export const isarlat: LandmarkDef = {
  id: 'isarlat',
  build: (p) => ({ batches: applyFrame(isarlatParts(), siteMatrix(p, ISARLAT_SITE)) }),
};
