import { IcosahedronGeometry, Matrix4, Quaternion, Vector3, type BufferGeometry } from 'three';
import { unitArch, unitBox, unitCylinder, unitDome, unitFinial, unitHemisphere } from '../landmarks/shapes';
import type { PaletteKey } from '../render/palette';
import { Batch } from '../world/instancing';

/*
 * Small building kit for the Amber island (p4-amber). Everything is placed in DATA coords
 * (x east, y north, z up = three.js y), so plans read like a map. Every part goes into a
 * Batch keyed by (geometry, colour, shadow); all batches are pooled per geometry at the end,
 * so the island costs one draw call per shared geometry (plus its shadow pass).
 */

/** Low-poly tree canopy blob (module-level: one pool). */
export const unitBlob = new IcosahedronGeometry(0.5, 0);

export { unitArch, unitBox, unitCylinder, unitDome, unitFinial, unitHemisphere };

const _q = new Quaternion();
const _up = new Vector3(0, 1, 0);

export type Side = 'S' | 'N' | 'E' | 'W';

export class Kit {
  private readonly map = new Map<string, Batch>();

  batch(geo: BufferGeometry, colour: PaletteKey, shadow = true): Batch {
    const key = `${geo.uuid}:${colour}:${shadow}`;
    let b = this.map.get(key);
    if (!b) {
      b = new Batch(`amber:${colour}`, geo, colour, shadow);
      this.map.set(key, b);
    }
    return b;
  }

  get batches(): Batch[] {
    return [...this.map.values()];
  }

  /** Any geometry: centre (x, y) data, centre height zc, size (sx along x, sy along north, sz up), yaw radians CCW. */
  put(geo: BufferGeometry, colour: PaletteKey, x: number, y: number, zc: number, sx: number, sy: number, sz: number, yaw = 0, shadow = true): void {
    _q.setFromAxisAngle(_up, yaw);
    this.batch(geo, colour, shadow).add(new Matrix4().compose(new Vector3(x, zc, -y), _q.clone(), new Vector3(sx, sz, sy)));
  }

  /** Axis-aligned box from a data rect and a height range. */
  box(colour: PaletteKey, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, shadow = true): void {
    this.put(unitBox, colour, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, Math.abs(x1 - x0), Math.abs(y1 - y0), z1 - z0, 0, shadow);
  }

  /** Box by centre and size. */
  boxC(colour: PaletteKey, x: number, y: number, w: number, d: number, z0: number, z1: number, shadow = true): void {
    this.put(unitBox, colour, x, y, (z0 + z1) / 2, w, d, z1 - z0, 0, shadow);
  }

  /** A wall-like box along a data segment a -> b (thickness t, from z0 to z1). */
  seg(colour: PaletteKey, ax: number, ay: number, bx: number, by: number, t: number, z0: number, z1: number, shadow = true): void {
    const len = Math.hypot(bx - ax, by - ay);
    this.put(unitBox, colour, (ax + bx) / 2, (ay + by) / 2, (z0 + z1) / 2, len, t, z1 - z0, Math.atan2(by - ay, bx - ax), shadow);
  }

  cyl(colour: PaletteKey, x: number, y: number, r: number, z0: number, z1: number, shadow = true): void {
    this.put(unitCylinder, colour, x, y, (z0 + z1) / 2, 2 * r, 2 * r, z1 - z0, 0, shadow);
  }

  /** Hemispherical dome of radius r with its base at z0 and height h. */
  dome(colour: PaletteKey, x: number, y: number, r: number, z0: number, h = r): void {
    this.put(unitHemisphere, colour, x, y, z0 + h / 2, 2 * r, 2 * r, 2 * h);
  }

  /** Kalash finial standing on z0. */
  finial(colour: PaletteKey, x: number, y: number, z0: number, h: number, r = h * 0.18): void {
    this.put(unitFinial, colour, x, y, z0 + h / 2, 2 * r, 2 * r, h);
  }

  /**
   * Something on a wall face: `side` is the way the face looks, `f` the face line (y for S/N,
   * x for E/W), `u` the position along it, from z0 up h, w wide, standing `out` proud.
   */
  onFace(geo: BufferGeometry, colour: PaletteKey, side: Side, f: number, u: number, z0: number, w: number, h: number, out = 0.15, shadow = false): void {
    const ns = side === 'S' || side === 'N';
    const o = side === 'S' || side === 'W' ? -out / 2 : out / 2;
    const x = ns ? u : f + o;
    const y = ns ? f + o : u;
    const zc = z0 + h / 2;
    if (ns) this.put(geo, colour, x, y, zc, w, out, h, 0, shadow);
    else this.put(geo, colour, x, y, zc, out, w, h, 0, shadow);
  }

  /** An arched opening on a face: dark rectangle with a semicircular head (total height h). */
  arch(colour: PaletteKey, side: Side, f: number, u: number, z0: number, w: number, h: number, out = 0.12): void {
    const rect = Math.max(0.1, h - w / 2);
    this.onFace(unitBox, colour, side, f, u, z0, w, rect, out);
    // unitArch is 0.5 tall per unit of z-scale with its base at -0.25: scale z = w -> w/2 tall.
    const ns = side === 'S' || side === 'N';
    const o = side === 'S' || side === 'W' ? -out / 2 : out / 2;
    const x = ns ? u : f + o;
    const y = ns ? f + o : u;
    const zc = z0 + rect + w / 4;
    // unitArch's profile is in the x-up plane (extruded along data north): turn it 90° for E/W faces.
    this.put(unitArch, colour, x, y, zc, w, out, w, ns ? 0 : Math.PI / 2, false);
  }

  /** A chhatri: 4 pillars, a slab with eaves, a dome and a finial. Base at z0, d across. */
  chhatri(x: number, y: number, d: number, z0: number, dome: PaletteKey = 'amberCream', pillar: PaletteKey = 'amberStoneLight'): void {
    const ph = d * 0.9;
    const p = d * 0.12;
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) this.boxC(pillar, x + sx * (d / 2 - p / 2), y + sy * (d / 2 - p / 2), p, p, z0, z0 + ph);
    this.boxC(pillar, x, y, d + d * 0.3, d + d * 0.3, z0 + ph, z0 + ph + d * 0.1);
    this.dome(dome, x, y, d * 0.48, z0 + ph + d * 0.1, d * 0.5);
    this.finial('amberFrescoGold', x, y, z0 + ph + d * 0.58, d * 0.35);
  }

  /** Small kangura crenels along a parapet line (data a -> b), each w wide every `step`. */
  crenels(colour: PaletteKey, ax: number, ay: number, bx: number, by: number, z0: number, step = 1.6, w = 0.8, h = 0.8, t = 0.5): void {
    const len = Math.hypot(bx - ax, by - ay);
    const n = Math.max(1, Math.floor(len / step));
    const yaw = Math.atan2(by - ay, bx - ax);
    for (let i = 0; i < n; i++) {
      const k = (i + 0.5) / n;
      this.put(unitBox, colour, ax + (bx - ax) * k, ay + (by - ay) * k, z0 + h / 2, w, t, h, yaw, false);
    }
  }

  /** Parapet wall plus crenels on top, along a -> b. */
  parapet(colour: PaletteKey, top: PaletteKey, ax: number, ay: number, bx: number, by: number, z0: number, h = 1.1, t = 0.5): void {
    this.seg(colour, ax, ay, bx, by, t, z0, z0 + h);
    this.crenels(top, ax, ay, bx, by, z0 + h, 1.6, 0.8, 0.7, t);
  }
}
