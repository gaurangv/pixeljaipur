import { at, Batch } from '../world/instancing';
import { applyFrame, atY, siteMatrix } from './isarlat';
import type { LandmarkDef } from './registry';
import { unitArch, unitBox, unitCylinder, unitDome, unitFinial, unitHemisphere } from './shapes';
import { chhatri, type ChhatriBatches } from './tripolia';

/*
 * Govind Dev Ji temple (Surya Mahal, 1727-35): not a shikhara temple but a garden pavilion
 * in the palace's Jai Niwas garden, aligned so the maharaja could see the deity from the
 * Chandra Mahal to the south. The sanctum range sits at the north end; in front of it the
 * satsang hall, a flat-roofed hall about 36 m across (its 119 ft pillarless RCC roof holds a
 * Guinness record), its sides lined with arches; a porch opens south onto a char-bagh
 * forecourt with a fountain and cypress-lined paths.
 *
 * Proportions from photos (Wikimedia Commons, "Govind Dev Ji Temple, Jaipur"), Wikipedia,
 * and the OSM roof footprint (way/377235915, about 53 m wide and 49 m deep).
 * Change constants, not code.
 *
 * Local (site) frame: x along the temple front (east is +x), y up, +z south (towards the
 * palace and the garden). Origin: middle of the OSM footprint.
 */

/** Centre of the OSM temple footprint (data coords) and the way its front looks (south, along the city grid). */
export const GOVIND_SITE = { xy: [-275.5, 705.0] as [number, number], facingDeg: -102 };

export const GOVIND = {
  plinthH: 0.9,
  /** Sanctum range at the north end: x0, x1, z0, z1 (site frame), height. */
  sanctum: { x0: -27.5, x1: 25.5, z0: -22.5, z1: -9, h: 12.5 },
  /** Central raised pavilion over the sanctum (width, depth, height above the range) and its three domes. */
  pavilion: { w: 15, d: 8, h: 3.4, domes: 3 },
  /** Satsang hall: x0, x1, z0, z1, roof height (top of slab), slab thickness. */
  hall: { x0: -25.4, x1: 22.4, z0: -9, z1: 19.4, h: 10, slab: 1.1 },
  /** Arch bay target width and arch springing height on the hall walls. */
  bayW: 4.2,
  archH: 5.6,
  /** South porch: x0, x1, z0, z1, height. */
  porch: { x0: -17.8, x1: 14.4, z0: 19.4, z1: 26, h: 6.2 },
  porchArches: 5,
  /** Char-bagh forecourt south of the porch: x0, x1, z0, z1. */
  garden: { x0: -30, x1: 28, z0: 29, z1: 48 },
  pathW: 3.2,
  fountainW: 5.5,
  /** Cypresses along the main path, each side. */
  cypresses: 5,
} as const;

type Arch = { frame: Batch; frameTop: Batch; hole: Batch; holeTop: Batch };

/** A dark arched opening on a wall face; (x, z) on the face, `rot` turns the face normal from +z. */
function arch(b: Arch, x: number, z: number, w: number, h: number, rot: number, y0 = 0): void {
  const nx = Math.sin(rot);
  const nz = Math.cos(rot);
  const fw = w + 0.8;
  b.frame.add(atY(x + nx * 0.03, y0 + (h + 0.4) / 2, z + nz * 0.03, fw, h + 0.4, 0.06, rot));
  b.frameTop.add(atY(x + nx * 0.03, y0 + h + 0.4 + fw / 4, z + nz * 0.03, fw, fw / 2, 0.06, rot));
  b.hole.add(atY(x + nx * 0.06, y0 + h / 2, z + nz * 0.06, w, h, 0.06, rot));
  b.holeTop.add(atY(x + nx * 0.06, y0 + h + w / 4, z + nz * 0.06, w, w / 2, 0.06, rot));
}

/** Evenly spaced bay centres along [a, b], about `w` apart, keeping `margin` clear at each end. */
export function bays(a: number, b: number, w: number, margin = 1.5): number[] {
  const len = b - a - 2 * margin;
  const n = Math.max(1, Math.round(len / w));
  return Array.from({ length: n }, (_, i) => a + margin + ((i + 0.5) * len) / n);
}

/** All instanced parts in the site frame. */
export function govindDevJiParts(g = GOVIND): Batch[] {
  const b = {
    plinth: new Batch('gdj:plinth', unitBox, 'sandstone'),
    sanctum: new Batch('gdj:sanctum', unitBox, 'templeCream'),
    wall: new Batch('gdj:wall', unitBox, 'templeCreamShade'),
    roof: new Batch('gdj:roof', unitBox, 'templeRoof'),
    band: new Batch('gdj:band', unitBox, 'templePink'),
    trim: new Batch('gdj:trim', unitBox, 'limeWhite'),
    frame: new Batch('gdj:frame', unitBox, 'limeWhite', false),
    frameTop: new Batch('gdj:frameTop', unitArch, 'limeWhite', false),
    hole: new Batch('gdj:hole', unitBox, 'templeArch', false),
    holeTop: new Batch('gdj:holeTop', unitArch, 'templeArch', false),
    pillar: new Batch('gdj:pillar', unitBox, 'templeCream'),
    cap: new Batch('gdj:cap', unitBox, 'limeWhite'),
    dome: new Batch('gdj:dome', unitHemisphere, 'limeWhite'),
    finial: new Batch('gdj:finial', unitFinial, 'templeGold'),
    lawn: new Batch('gdj:lawn', unitBox, 'templeHedge'),
    path: new Batch('gdj:path', unitBox, 'sandstone', false),
    rim: new Batch('gdj:rim', unitBox, 'sandstoneShade'),
    water: new Batch('gdj:water', unitBox, 'templeWater', false),
    jet: new Batch('gdj:jet', unitCylinder, 'limeWhite', false),
    trunk: new Batch('gdj:trunk', unitBox, 'trunk'),
    cypress: new Batch('gdj:cypress', unitDome, 'treeDark'),
  };
  const ch: ChhatriBatches = b;
  const P = g.plinthH;

  // One sandstone plinth under sanctum, hall and porch.
  const s = g.sanctum;
  const h = g.hall;
  const po = g.porch;
  b.plinth.add(at((s.x0 + s.x1) / 2, P / 2, (s.z0 + po.z1) / 2 + 0.5, s.x1 - s.x0 + 1, P, po.z1 - s.z0 + 2));
  // Steps down from the porch.
  b.plinth.add(at((po.x0 + po.x1) / 2, P / 4, po.z1 + 1.6, 8, P / 2, 1.2));

  // Sanctum range: cream mass, pink band, white cornice; arched windows on its north face
  // and on the ends; corner chhatris; the raised central pavilion with three domes.
  const sx = (s.x0 + s.x1) / 2;
  const sz = (s.z0 + s.z1) / 2;
  b.sanctum.add(at(sx, P + s.h / 2, sz, s.x1 - s.x0, s.h, s.z1 - s.z0));
  b.band.add(at(sx, P + 7.2, sz, s.x1 - s.x0 + 0.3, 0.5, s.z1 - s.z0 + 0.3));
  b.trim.add(at(sx, P + s.h - 0.5, sz, s.x1 - s.x0 + 0.4, 0.4, s.z1 - s.z0 + 0.4));
  for (const x of bays(s.x0, s.x1, g.bayW)) arch(b, x, s.z0, 2.0, 3.2, Math.PI, P + 1.4);
  for (const z of bays(s.z0, s.z1, g.bayW)) {
    arch(b, s.x0, z, 1.8, 3.0, -Math.PI / 2, P + 1.4);
    arch(b, s.x1, z, 1.8, 3.0, Math.PI / 2, P + 1.4);
  }
  const yS = P + s.h;
  for (const x of [s.x0 + 2, s.x1 - 2]) for (const z of [s.z0 + 2, s.z1 - 1.5]) chhatri(ch, x, yS, z, 2.6);
  const pv = g.pavilion;
  b.sanctum.add(at(sx, yS + pv.h / 2, sz, pv.w, pv.h, pv.d));
  b.trim.add(at(sx, yS + pv.h - 0.2, sz, pv.w + 0.4, 0.4, pv.d + 0.4));
  for (let i = 0; i < pv.domes; i++) {
    const x = sx + (i - (pv.domes - 1) / 2) * (pv.w / pv.domes);
    const w = i === (pv.domes - 1) / 2 ? 4.4 : 3.2;
    b.dome.add(at(x, yS + pv.h + w * 0.35, sz, w, w * 1.4, w));
    b.finial.add(at(x, yS + pv.h + w * 0.7 + 0.5, sz, 0.45, 1.2, 0.45));
  }

  // Satsang hall: arcaded walls on three sides under one great flat roof with a white edge.
  const hx = (h.x0 + h.x1) / 2;
  const hz = (h.z0 + h.z1) / 2;
  const wallH = h.h - h.slab;
  const wt = 0.8;
  b.wall.add(at(hx, P + wallH / 2, h.z1 - wt / 2, h.x1 - h.x0, wallH, wt));
  b.wall.add(at(h.x0 + wt / 2, P + wallH / 2, hz, wt, wallH, h.z1 - h.z0));
  b.wall.add(at(h.x1 - wt / 2, P + wallH / 2, hz, wt, wallH, h.z1 - h.z0));
  b.roof.add(at(hx, P + h.h - h.slab / 2, hz, h.x1 - h.x0 + 0.8, h.slab, h.z1 - h.z0 + 0.8));
  b.trim.add(at(hx, P + h.h - h.slab - 0.15, hz, h.x1 - h.x0 + 1.2, 0.3, h.z1 - h.z0 + 1.2));
  b.band.add(at(hx, P + h.h + 0.35, h.z1 + 0.2, h.x1 - h.x0 + 0.8, 0.7, 0.4));
  b.band.add(at(h.x0 - 0.2, P + h.h + 0.35, hz, 0.4, 0.7, h.z1 - h.z0 + 0.8));
  b.band.add(at(h.x1 + 0.2, P + h.h + 0.35, hz, 0.4, 0.7, h.z1 - h.z0 + 0.8));
  for (const x of [h.x0 + 1.4, h.x1 - 1.4]) chhatri(ch, x, P + h.h + 0.7, h.z1 - 1.0, 2.2);
  for (const x of bays(h.x0, h.x1, g.bayW)) if (x < po.x0 - 1 || x > po.x1 + 1) arch(b, x, h.z1, 2.6, g.archH - 1.2, 0, P);
  for (const z of bays(h.z0, h.z1, g.bayW)) {
    arch(b, h.x0, z, 2.6, g.archH - 1.2, -Math.PI / 2, P);
    arch(b, h.x1, z, 2.6, g.archH - 1.2, Math.PI / 2, P);
  }

  // South porch: five arches under a white parapet, a chhatri at each front corner.
  const px = (po.x0 + po.x1) / 2;
  const pz = (po.z0 + po.z1) / 2;
  b.sanctum.add(at(px, P + po.h / 2, pz, po.x1 - po.x0, po.h, po.z1 - po.z0));
  b.trim.add(at(px, P + po.h + 0.3, pz, po.x1 - po.x0 + 0.4, 0.6, po.z1 - po.z0 + 0.4));
  for (const x of bays(po.x0, po.x1, (po.x1 - po.x0 - 3) / g.porchArches)) arch(b, x, po.z1, 3.4, g.archH - 1.6, 0, P);
  for (const x of [po.x0 + 1.3, po.x1 - 1.3]) chhatri(ch, x, P + po.h + 0.6, po.z1 - 1.3, 2.2);

  // Char-bagh forecourt: four lawns split by a cross of paths, a fountain where they meet,
  // cypresses lining the main path up to the porch.
  const gd = g.garden;
  const gx = (gd.x0 + gd.x1) / 2;
  const gz = (gd.z0 + gd.z1) / 2;
  b.path.add(at(gx, 0.05, (po.z1 + gd.z1) / 2, g.pathW, 0.1, gd.z1 - po.z1));
  b.path.add(at(gx, 0.05, gz, gd.x1 - gd.x0, 0.1, g.pathW));
  for (const [x0, x1] of [[gd.x0, gx - g.pathW / 2], [gx + g.pathW / 2, gd.x1]]) {
    for (const [z0, z1] of [[gd.z0, gz - g.pathW / 2], [gz + g.pathW / 2, gd.z1]]) {
      b.lawn.add(at((x0 + x1) / 2, 0.2, (z0 + z1) / 2, x1 - x0 - 0.6, 0.4, z1 - z0 - 0.6));
    }
  }
  const fw = g.fountainW;
  b.rim.add(at(gx, 0.3, gz, fw, 0.6, fw));
  b.water.add(at(gx, 0.62, gz, fw - 0.8, 0.05, fw - 0.8));
  b.jet.add(at(gx, 1.1, gz, 0.35, 1.0, 0.35));
  for (let i = 0; i < g.cypresses; i++) {
    const z = gd.z0 + 1 + (i * (gd.z1 - gd.z0 - 2)) / (g.cypresses - 1);
    if (Math.abs(z - gz) < fw / 2 + 0.5) continue; // the fountain's place
    for (const side of [-1, 1]) {
      const x = gx + side * (g.pathW / 2 + 1.0);
      b.trunk.add(at(x, 0.5, z, 0.3, 1.0, 0.3));
      b.cypress.add(at(x, 1.0 + 2.6, z, 1.5, 5.2, 1.5));
    }
  }

  return Object.values(b);
}

export const govindDevJi: LandmarkDef = {
  id: 'govindDevJi',
  build: (p) => ({ batches: applyFrame(govindDevJiParts(), siteMatrix(p, GOVIND_SITE)) }),
};
