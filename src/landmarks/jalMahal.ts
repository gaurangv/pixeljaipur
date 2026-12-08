import { hillsData } from '../hills/data';
import { at, Batch } from '../world/instancing';
import { atY } from './isarlat';
import type { LandmarkDef, LandmarkPlacement } from './registry';
import { unitArch, unitBox, unitCylinder, unitFinial, unitHemisphere } from './shapes';

/*
 * Jal Mahal, the Water Palace in Man Sagar Lake (Amer Road): a five-storey buff sandstone
 * block whose lower four storeys stand in the water when the lake is full. Above the surface:
 * one storey of cusped arches with a lime-white trim, the dark tide line, a parapeted roof
 * terrace (a garden in real life), octagonal corner towers with domed chhatris, and a central
 * pavilion with a curved bangla roof on each long side.
 *
 * Proportions from photos (Wikimedia Commons "Jal Mahal") and the OSM footprint (way/134990320,
 * roughly 60 m across with its terraces). Change constants, not code.
 * Local frame: x along the long side, y up (absolute height: the water is at the lake level),
 * +z out of the front towards `facingDeg`.
 */

export const JAL_MAHAL = {
  length: 52,
  width: 36,
  storeyH: 4.6,
  /** Storeys under water (they go down to the lake bed, which is shallower here than in life). */
  storeysUnder: 4,
  archStep: 3.4,
  archW: 1.6,
  archH: 2.2,
  parapetH: 1.1,
  towerR: 3.6,
  towerUp: 4.2,
  domeW: 6.4,
  domeH: 3.4,
  pavW: 9,
  pavD: 4,
  pavH: 4.2,
} as const;

/** Lake level (three.js y) the palace stands in: the hills data's, or the plain's when missing. */
export const lakeLevel = (): number => hillsData?.lake.level ?? -1.2;

/** Top of the visible storey (the terrace floor), three.js y. */
export const jalMahalTerrace = (j = JAL_MAHAL, level = lakeLevel()): number => level + j.storeyH;

export function jalMahalParts(j = JAL_MAHAL, level = lakeLevel()): Batch[] {
  const b = {
    body: new Batch('jm:body', unitBox, 'jalStone'),
    wet: new Batch('jm:wet', unitBox, 'jalWet'),
    trim: new Batch('jm:trim', unitBox, 'jalTrim'),
    parapet: new Batch('jm:parapet', unitBox, 'jalStoneShade'),
    garden: new Batch('jm:garden', unitBox, 'jalGarden'),
    arch: new Batch('jm:arch', unitBox, 'jalOpening', false),
    archTop: new Batch('jm:archTop', unitArch, 'jalOpening', false),
    tower: new Batch('jm:tower', unitCylinder, 'jalStoneShade'),
    ring: new Batch('jm:ring', unitCylinder, 'jalTrim'),
    pillar: new Batch('jm:pillar', unitBox, 'jalTrim'),
    dome: new Batch('jm:dome', unitHemisphere, 'jalDome'),
    finial: new Batch('jm:finial', unitFinial, 'palaceGold'),
    pav: new Batch('jm:pav', unitBox, 'jalStone'),
    pavRoof: new Batch('jm:pavRoof', unitArch, 'jalDome'),
  };
  const L = j.length;
  const W = j.width;
  const bottom = level - j.storeysUnder * j.storeyH;
  const top = level + j.storeyH; // terrace floor

  // The block, down through the water; the tide line just above the surface.
  b.body.add(at(0, (bottom + top) / 2, 0, L, top - bottom, W));
  b.wet.add(at(0, level + 0.25, 0, L + 0.12, 0.7, W + 0.12));
  // Under-water storey bands (seen faintly through the water) and the top storey's trim.
  for (let s = 1; s <= j.storeysUnder; s++) b.trim.add(at(0, bottom + s * j.storeyH - 0.15, 0, L + 0.2, 0.3, W + 0.2));
  b.trim.add(at(0, top - 0.2, 0, L + 0.6, 0.4, W + 0.6));
  // Parapet round the terrace, garden inside.
  for (const [x, z, sx, sz] of [
    [0, W / 2 - 0.3, L, 0.6],
    [0, -W / 2 + 0.3, L, 0.6],
    [-L / 2 + 0.3, 0, 0.6, W],
    [L / 2 - 0.3, 0, 0.6, W],
  ] as const) {
    b.parapet.add(at(x, top + j.parapetH / 2, z, sx, j.parapetH, sz));
  }
  // Garden beds on the stone terrace (Chameli Bagh), either side of a central walk.
  for (const sx of [-1, 1]) b.garden.add(at((sx * (L - 2 * j.towerR - 6)) / 4 + sx * 1.2, top + 0.15, 0, (L - 2 * j.towerR - 6) / 2 - 2.4, 0.3, W - 2 * j.pavD - 6));

  // Cusped arches round the visible storey (skipping the towers and the central pavilion).
  const faces: { len: number; place: (t: number) => [number, number, number] }[] = [
    { len: L, place: (t) => [t, W / 2 + 0.04, 0] },
    { len: L, place: (t) => [t, -W / 2 - 0.04, Math.PI] },
    { len: W, place: (t) => [L / 2 + 0.04, t, Math.PI / 2] },
    { len: W, place: (t) => [-L / 2 - 0.04, t, -Math.PI / 2] },
  ];
  const yA = level + 0.9 + j.archH / 2;
  for (const [fi, f] of faces.entries()) {
    const room = f.len - 2 * (j.towerR + 1);
    const count = Math.floor(room / j.archStep);
    for (let i = 0; i < count; i++) {
      const t = -((count - 1) * j.archStep) / 2 + i * j.archStep;
      if (fi < 2 && Math.abs(t) < j.pavW / 2 + 0.5) continue; // the pavilion's own arch
      const [x, z, r] = f.place(t);
      b.arch.add(atY(x, yA, z, j.archW, j.archH, 0.1, r));
      b.archTop.add(atY(x, yA + j.archH / 2 + j.archW / 4, z, j.archW, j.archW / 2, 0.1, r));
    }
  }

  // Octagonal corner towers, one storey above the terrace, with open domed chhatris.
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const x = sx * (L / 2);
      const z = sz * (W / 2);
      const tt = top + j.towerUp;
      const d = 2 * j.towerR;
      b.tower.add(at(x, (bottom + tt) / 2, z, d, tt - bottom, d));
      b.ring.add(at(x, top - 0.2, z, d + 0.5, 0.4, d + 0.5));
      b.ring.add(at(x, tt + 0.15, z, d + 0.7, 0.3, d + 0.7));
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4 + Math.PI / 8;
        const r = j.towerR - 0.5;
        b.pillar.add(at(x + Math.sin(a) * r, tt + 0.3 + 1.1, z + Math.cos(a) * r, 0.35, 2.2, 0.35));
      }
      const yd = tt + 0.3 + 2.2;
      b.ring.add(at(x, yd + 0.15, z, j.domeW + 0.4, 0.3, j.domeW + 0.4));
      b.dome.add(at(x, yd + 0.3 + j.domeH / 2, z, j.domeW, j.domeH * 2, j.domeW));
      b.finial.add(at(x, yd + 0.3 + j.domeH + 0.6, z, 0.45, 1.5, 0.45));
    }
  }

  // Central pavilion on each long side: projecting, rising over the parapet, bangla roof.
  for (const sz of [-1, 1]) {
    const z = sz * (W / 2 - j.pavD / 2 + 1.2);
    const r = sz > 0 ? 0 : Math.PI;
    b.pav.add(atY(0, (level + top + j.pavH) / 2, z, j.pavW, top + j.pavH - level, j.pavD, r));
    b.trim.add(atY(0, top + j.pavH + 0.15, z, j.pavW + 0.6, 0.3, j.pavD + 0.6, r));
    b.pavRoof.add(atY(0, top + j.pavH + 0.3 + 1.0, z, j.pavD + 0.6, 2.0, j.pavW + 0.6, r + Math.PI / 2));
    const zf = z + sz * (j.pavD / 2 + 0.04);
    b.arch.add(atY(0, yA + 0.4, zf, j.archW * 1.6, j.archH + 0.8, 0.1, r));
    b.archTop.add(atY(0, yA + 0.4 + (j.archH + 0.8) / 2 + j.archW * 0.4, zf, j.archW * 1.6, j.archW * 0.8, 0.1, r));
    for (const s of [-1, 1]) b.arch.add(atY(s * 2.6, top + j.pavH / 2, zf, 1.1, 1.8, 0.1, r));
  }
  return Object.values(b);
}

export const jalMahal: LandmarkDef<LandmarkPlacement> = {
  id: 'jalMahal',
  build: () => ({ batches: jalMahalParts() }),
};
