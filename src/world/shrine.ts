import { LatheGeometry, Matrix4, Quaternion, Vector2, Vector3, type BufferGeometry, type InstancedMesh } from 'three';
import { unitFinial, unitHemisphere } from '../landmarks/shapes';
import { signedArea } from './blockTypes';
import { pointInRing, type Pt } from './geometry';
import { Batch, buildPooled, unitBox, unitCylinder, unitDome } from './instancing';
import { chance, rngFor } from './rng';
import { onFace, type ShopHouseSpec } from './shopHouse';

/*
 * Temple-front shops (Generator v2): a lime-washed street front with a sindoor-framed
 * doorway and a small shrine on the roof right behind it: a Nagara shikhara (most), a pair
 * of chhatris, or for OSM-tagged mosques a dome and two minarets.
 *
 * Shapes: unit boxes, cylinders and domes (existing pools), the landmarks' hemisphere and
 * finial (always loaded with the landmarks), and ONE new shared geometry, the shikhara.
 */

export type ShrineStyle = 'shikhara' | 'chhatri' | 'dome';

/**
 * Unit shikhara: square in plan (a 4-sided lathe turned 45°), 1 m across the faces at the
 * base, 1 m tall, curving in to a neck; centred on the origin. Flat-shaded.
 */
export const unitShikhara: BufferGeometry = (() => {
  const profile = [
    [0.7, 0], [0.7, 0.07], [0.66, 0.1], [0.66, 0.3], [0.6, 0.5], [0.5, 0.68], [0.36, 0.84], [0.22, 0.94], [0.12, 0.97], [0, 1],
  ].map(([r, y]) => new Vector2(r, y));
  const g = new LatheGeometry(profile, 4).rotateY(Math.PI / 4).translate(0, -0.5, 0).toNonIndexed();
  g.computeVertexNormals();
  return g;
})();

export interface ShrineSpec {
  style: ShrineStyle;
  /** the street front the shrine faces (CCW outer-ring edge), or the longest edge */
  a: Pt;
  b: Pt;
  /** roof point for the spire / dome */
  at: Pt;
  /** size factor for the roof parts: 1 for a lane shrine, up to 2.5 on big mapped temples / mosques */
  scale: number;
}

function len(a: Pt, b: Pt): number {
  return Math.hypot(b[0] - a[0], b[1] - a[1]);
}

/** Pure: where and what the shrine is. */
export function describeShrine(s: ShopHouseSpec, worldSeed = 1): ShrineSpec | null {
  if (s.type !== 'temple') return null;
  const ring = s.rings[0];
  let a: Pt | null = null;
  let b: Pt | null = null;
  for (const f of s.fronts) if (!a || !b || len(f.a, f.b) > len(a, b)) [a, b] = [f.a, f.b];
  if (!a || !b) {
    for (let i = 0; i < ring.length - 1; i++) if (!a || !b || len(ring[i], ring[i + 1]) > len(a, b)) [a, b] = [ring[i], ring[i + 1]];
  }
  if (!a || !b) return null;
  const l = len(a, b);
  const ux = (b[0] - a[0]) / l;
  const uy = (b[1] - a[1]) / l;
  // inward normal of a CCW ring = left of travel
  const nx = -uy;
  const ny = ux;
  const scale = s.faith ? Math.min(2.5, Math.max(1, Math.sqrt(Math.abs(signedArea(ring))) / 12)) : 1;
  let at: Pt | null = null;
  for (const setback of [2.2 * scale, 1.8 * scale, 1.4 * scale]) {
    const p: Pt = [(a[0] + b[0]) / 2 + nx * setback, (a[1] + b[1]) / 2 + ny * setback];
    const r = 1.2 * scale;
    const ok = [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]].every(([ox, oy]) => pointInRing(p[0] + ox, p[1] + oy, ring));
    if (ok) {
      at = p;
      break;
    }
  }
  if (!at) return null;
  const rng = rngFor(`shrine:${s.id}`, worldSeed);
  const style: ShrineStyle = s.faith === 'muslim' ? 'dome' : chance(rng, 0.75) ? 'shikhara' : 'chhatri';
  return { style, a, b, at, scale };
}

const _q = new Quaternion();
const _up = new Vector3(0, 1, 0);
/** Box/shape centred at roof point `p` + local offsets (along the front `ox`, inward `oz`), bottom at y. */
function local(sh: ShrineSpec, ox: number, oz: number, y: number, sx: number, sy: number, sz: number): Matrix4 {
  const l = len(sh.a, sh.b);
  const ux = (sh.b[0] - sh.a[0]) / l;
  const uy = (sh.b[1] - sh.a[1]) / l;
  const x = sh.at[0] + ux * ox - uy * oz;
  const yN = sh.at[1] + uy * ox + ux * oz;
  _q.setFromAxisAngle(_up, Math.atan2(uy, ux));
  return new Matrix4().compose(new Vector3(x, y + sy / 2, -yN), _q.clone(), new Vector3(sx, sy, sz));
}

export function buildShrines(specs: ShopHouseSpec[], worldSeed = 1): InstancedMesh[] {
  const wash = new Batch('shrine:wash', unitBox, 'genTempleWash');
  const band = new Batch('shrine:band', unitBox, 'genShikharaShade');
  const door = new Batch('shrine:door', unitBox, 'genGate', false);
  const doorFrame = new Batch('shrine:frame', unitBox, 'genVermilion', false);
  const toran = new Batch('shrine:toran', unitBox, 'marigold', false);
  const step = new Batch('shrine:step', unitBox, 'sandstone', false);
  const spire = new Batch('shrine:spire', unitShikhara, 'genShikhara');
  const amalaka = new Batch('shrine:amalaka', unitCylinder, 'genShikharaShade');
  const kalash = new Batch('shrine:kalash', unitFinial, 'marigold');
  const pole = new Batch('shrine:pole', unitBox, 'trunk', false);
  const flag = new Batch('shrine:flag', unitBox, 'genSaffron', false);
  const pillar = new Batch('shrine:pillar', unitBox, 'limeWhite');
  const chhatriDome = new Batch('shrine:chhatriDome', unitDome, 'limeWhiteShade');
  const dome = new Batch('shrine:dome', unitHemisphere, 'limeWhite');
  const minaret = new Batch('shrine:minaret', unitCylinder, 'limeWhite');

  for (const s of specs) {
    const sh = describeShrine(s, worldSeed);
    if (!sh) continue;
    const l = len(sh.a, sh.b);
    const m = l / 2;
    const top = s.height;

    // Street front: doorway with a sindoor frame, a marigold toran and a step.
    if (l >= 2.5) {
      doorFrame.add(onFace(sh.a, sh.b, m, 0, 2.1, 3.0, 0.1));
      door.add(onFace(sh.a, sh.b, m, 0, 1.4, 2.5, 0.16));
      toran.add(onFace(sh.a, sh.b, m, 2.55, 1.9, 0.16, 0.2));
      step.add(onFace(sh.a, sh.b, m, 0, 2.6, 0.3, 0.9));
    }

    // Roof parts in metres for a small shrine, scaled up (sh.scale) on big mapped temples / mosques.
    const k = sh.scale;
    const L = (ox: number, oz: number, dy: number, sx: number, sy: number, sz: number) =>
      local(sh, ox * k, oz * k, top + dy * k, sx * k, sy * k, sz * k);
    if (sh.style === 'shikhara') {
      const h = 4.6 + Math.min(1.2, l * 0.1 / k);
      wash.add(L(0, 0, 0, 3.2, 1.0, 3.2)); // garbhagriha box on the roof
      band.add(L(0, 0, 1.0, 3.4, 0.18, 3.4));
      spire.add(L(0, 0, 1.18, 2.6, h, 2.6));
      amalaka.add(L(0, 0, 1.18 + h - 0.05, 0.9, 0.3, 0.9));
      kalash.add(L(0, 0, 1.18 + h + 0.25, 0.4, 0.7, 0.4));
      pole.add(L(0.6, 0.6, 1.18 + h - 1.0, 0.06, 2.2, 0.06));
      flag.add(L(1.0, 0.6, 1.18 + h + 0.6, 0.8, 0.5, 0.04));
    } else if (sh.style === 'chhatri') {
      for (const ox of l >= 6 * k ? [-1.6, 1.6] : [0]) {
        for (const [px, pz] of [[-0.7, -0.7], [0.7, -0.7], [-0.7, 0.7], [0.7, 0.7]]) {
          pillar.add(L(ox + px, pz, 0.9, 0.22, 1.6, 0.22));
        }
        pillar.add(L(ox, 0, 2.5, 2.0, 0.18, 2.0));
        chhatriDome.add(L(ox, 0, 2.68, 1.8, 1.3, 1.8));
        kalash.add(L(ox, 0, 3.95, 0.3, 0.5, 0.3));
      }
      pole.add(L(0, 1.2, 0, 0.06, 3.2, 0.06));
      flag.add(L(0.4, 1.2, 2.6, 0.8, 0.5, 0.04));
    } else {
      wash.add(L(0, 0, 0, 3.0, 1.4, 3.0)); // drum
      dome.add(L(0, 0, 0.7, 3.0, 2.8, 3.0)); // hemisphere is 0.5*sy tall, centred 0.25*sy above its base
      kalash.add(L(0, 0, 2.8, 0.3, 0.7, 0.3));
      // two minarets from the ground, just inside the front corners of the roof shrine
      const ox = Math.min(m - 0.5, 2.6 * k);
      for (const sx of [-ox, ox]) {
        minaret.add(local(sh, sx, -1.6 * k, 0, 0.7 * k, top + 3.2 * k, 0.7 * k));
        chhatriDome.add(local(sh, sx, -1.6 * k, top + 3.2 * k, 0.9 * k, 1.0 * k, 0.9 * k));
      }
    }
  }
  return buildPooled([wash, band, door, doorFrame, toran, step, spire, amalaka, kalash, pole, flag, pillar, chhatriDome, dome, minaret], 'shrine');
}
