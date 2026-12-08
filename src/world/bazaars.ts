import { Matrix4, Quaternion, Vector3 } from 'three';
import curated from '../../data/bazaars.curated.json';
import { palette, type PaletteKey } from '../render/palette';
import { Batch, unitBox, unitCylinder, unitDome } from './instancing';
import { chance, int, pick, range, rngFor, type Rng } from './rng';

/*
 * Hand-built bazaar streets (PLAN Phase 3 landmark 6): Johari, Bapu, Tripolia, Chandpol and
 * Kishanpole. Data + rules, not one-off models:
 *
 * - data/bazaars.curated.json lists the streets (OSM names / way ids), their trade and facade
 *   parameters. scripts/build_slice.py tags each building whose street-front edge faces one of
 *   them with `bazaarId` and `bazaarFront` (edge indices).
 * - describeShopHouse() (shopHouse.ts) gives those buildings the street's uniform storeys, wall
 *   wash, bay width and jharokha rhythm; buildShopHouses() hands their bazaar fronts to
 *   addBazaarFacade() here instead of the generic arcade; buildDressing() hands them to
 *   addBazaarGoods() for the trade props.
 *
 * The facade: a raised stone otla, an arcade of arched shop bays outlined in lime-white with
 * rolling shutters, a deep continuous chhajja on brackets carrying the sign boards, upper
 * floors with jharokhas and framed arched windows between lime-white pilasters and bands, and
 * a parapet with kangura merlons and small chhatris at a fixed rhythm along the whole street.
 *
 * Everything is instances of the shared unit box / cylinder / dome (no new geometry, so no new
 * instance pools). The pure rules (style lookup, jharokha rows, chhatri rhythm, per-bay shop
 * choices) are unit-tested in tests/bazaars.test.ts.
 *
 * Data coords: x east, y north. three.js: (x, y_up, -y).
 */

type Pt = [number, number];

export type Trade = 'jewellers' | 'textiles' | 'utensils' | 'mixed';
export type JharokhaPattern = 'alternate' | 'all' | 'pairs';

export interface BazaarStyle {
  id: string;
  name: string;
  trade: Trade;
  /** Uniform storeys along the street. */
  levels: number;
  /** Target arcade bay width (m). */
  bay: number;
  jharokha: JharokhaPattern;
  /** Metres between parapet chhatris, measured along the street (same rhythm across lots). */
  chhatriSpacing: number;
  shutter: PaletteKey;
  /** Wall washes, first = most common (seeded pick per building). */
  wall: PaletteKey[];
  signs: PaletteKey[];
  awnings: PaletteKey[];
  goods: PaletteKey[];
}

interface CuratedBazaar {
  id: string;
  name: string;
  trade: string;
  facade: { levels: number; bay: number; jharokha: string; chhatriSpacing: number; shutter: string; wall: string[] };
  signs?: string[];
  awnings?: string[];
  goods?: string[];
}

const isKey = (k: string): k is PaletteKey => k in palette;
function keys(list: string[] | undefined, fallback: PaletteKey[]): PaletteKey[] {
  const out = (list ?? []).filter(isKey);
  return out.length ? out : fallback;
}

/** Curated JSON -> styles (unknown colours fall back, so a typo never breaks a chunk build). */
export function parseBazaars(file: { bazaars: CuratedBazaar[] }): Map<string, BazaarStyle> {
  const out = new Map<string, BazaarStyle>();
  for (const b of file.bazaars) {
    const f = b.facade;
    out.set(b.id, {
      id: b.id,
      name: b.name,
      trade: (['jewellers', 'textiles', 'utensils', 'mixed'] as const).find((t) => t === b.trade) ?? 'mixed',
      levels: Math.max(2, Math.min(5, Math.round(f.levels))),
      bay: Math.max(2.2, f.bay),
      jharokha: (['alternate', 'all', 'pairs'] as const).find((p) => p === f.jharokha) ?? 'alternate',
      chhatriSpacing: Math.max(8, f.chhatriSpacing),
      shutter: isKey(f.shutter) ? f.shutter : 'bzShutter',
      wall: keys(f.wall, ['bzPink']),
      signs: keys(b.signs, ['bzTrim']),
      awnings: keys(b.awnings, ['awningCanvas']),
      goods: keys(b.goods, ['sacks']),
    });
  }
  return out;
}

export const BAZAARS: ReadonlyMap<string, BazaarStyle> = parseBazaars(curated as { bazaars: CuratedBazaar[] });

export function bazaarStyle(id: string | undefined): BazaarStyle | undefined {
  return id ? BAZAARS.get(id) : undefined;
}

/** Which bays of upper floor `floor` (1 = first floor) carry a jharokha. */
export function jharokhaRow(pattern: JharokhaPattern, bays: number, floor: number): boolean[] {
  return Array.from({ length: bays }, (_, i) => {
    if (pattern === 'all') return floor === 1 || i % 2 === 0;
    if (pattern === 'pairs') return floor === 1 ? Math.floor(i / 2) % 2 === 0 : i % 4 === 1 || i % 4 === 2;
    return (i + floor) % 2 === 1; // alternate, offset per floor
  });
}

/**
 * Chhatri positions on a front edge a -> b (offsets from a, metres): where the street
 * coordinate (the point projected on the edge direction) crosses a multiple of `spacing`.
 * Lots on one side of a street share the edge direction, so the rhythm runs on across lot
 * lines; the facing side runs the other way, which gives the same multiples. `margin` keeps
 * them off the lot corners.
 */
export function chhatriAlong(a: Pt, b: Pt, spacing: number, margin = 1.2): number[] {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (len < 2 * margin + 1.6) return [];
  const ux = (b[0] - a[0]) / len;
  const uy = (b[1] - a[1]) / len;
  const s0 = a[0] * ux + a[1] * uy;
  const out: number[] = [];
  for (let k = Math.ceil((s0 + margin) / spacing); k * spacing <= s0 + len - margin; k++) out.push(k * spacing - s0);
  return out;
}

export type Shutter = 'open' | 'half' | 'closed';

export interface BazaarBay {
  shutter: Shutter;
  sign: PaletteKey | null;
  awning: PaletteKey | null;
  /** Goods on the otla / hanging in the arch (trade-specific; empty = none). */
  goods: PaletteKey[];
}

/** Per-bay shop choices for one bazaar front (pure, seeded by building and edge). */
export function describeBazaarBays(style: BazaarStyle, id: string, edge: number, bays: number, worldSeed = 1): BazaarBay[] {
  const r = rngFor(`bazaar:${id}:${edge}`, worldSeed);
  // A shop spans 1-2 bays and keeps one board colour and awning across them.
  const out: BazaarBay[] = [];
  let shopLeft = 0;
  let sign: PaletteKey | null = null;
  let awning: PaletteKey | null = null;
  let closed = false;
  for (let i = 0; i < bays; i++) {
    if (shopLeft <= 0) {
      shopLeft = int(r, 1, 2);
      closed = chance(r, 0.1);
      sign = style.trade === 'jewellers' || chance(r, 0.8) ? pick(r, style.signs) : null;
      const pAwning = style.trade === 'jewellers' ? 0.1 : style.trade === 'utensils' ? 0.35 : 0.6;
      awning = !closed && chance(r, pAwning) ? pick(r, style.awnings) : null;
    }
    shopLeft--;
    const shutter: Shutter = closed ? 'closed' : chance(r, 0.15) ? 'half' : 'open';
    const goods: PaletteKey[] = [];
    if (shutter !== 'closed') {
      const n = style.trade === 'jewellers' ? 1 : int(r, 2, 5);
      for (let k = 0; k < n; k++) goods.push(pick(r, style.goods));
    }
    out.push({ shutter, sign, awning, goods });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Mesh building (instances only; shared module-level geometry)
// ---------------------------------------------------------------------------

/** Must match src/world/shopHouse.ts and src/world/roofs.ts (checked in tests/bazaars.test.ts). */
export const BZ = {
  groundH: 3.8,
  floorH: 3.4,
  parapetH: 0.9,
  otlaH: 0.35,
  otlaD: 1.2,
  /** Arch opening: share of the bay, rectangle height above the otla, rise of the stepped top. */
  archW: 0.74,
  archRect: 1.95,
  chhajjaY: 3.55,
  chhajjaD: 0.9,
} as const;

const _q = new Quaternion();
const _yaw = new Quaternion();
const _up = new Vector3(0, 1, 0);

/**
 * Box on an edge a -> b in the edge frame: `along` from a, centre `out` metres in front of the
 * wall (negative = behind it, on the roof), bottom at `y`, size w (along) x h x d (out).
 */
export function edgeBox(a: Pt, b: Pt, along: number, out: number, y: number, w: number, h: number, d: number, tiltDeg = 0): Matrix4 {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy);
  const ux = dx / len;
  const uy = dy / len;
  const px = a[0] + ux * along + uy * out;
  const py = a[1] + uy * along - ux * out;
  _yaw.setFromAxisAngle(_up, Math.atan2(dy, dx));
  if (tiltDeg) _q.setFromAxisAngle(new Vector3(1, 0, 0), (tiltDeg * Math.PI) / 180);
  else _q.identity();
  return new Matrix4().compose(new Vector3(px, y + h / 2, -py), _yaw.clone().multiply(_q), new Vector3(w, h, d));
}

/** On the wall face: protrudes `d` metres (like shopHouse onFace). */
const onWall = (a: Pt, b: Pt, along: number, y: number, w: number, h: number, d: number) =>
  edgeBox(a, b, along, d / 2 - 0.02, y, w, h, d);

/** Facade batches for every bazaar front of a chunk (one set, shared pools). */
export function bazaarFacadeBatches() {
  return {
    otla: new Batch('bz:otla', unitBox, 'bzOtla', false),
    trim: new Batch('bz:trim', unitBox, 'bzTrim', false),
    shop: new Batch('bz:shop', unitBox, 'bzShop', false),
    pier: new Batch('bz:pier', unitBox, 'bzPinkShade', false),
    shutter: new Batch('bz:shutter', unitBox, 'bzShutter', false),
    shutterBlue: new Batch('bz:shutterBlue', unitBox, 'bzShutterBlue', false),
    chhajja: new Batch('bz:chhajja', unitBox, 'sandstone'),
    bracket: new Batch('bz:bracket', unitBox, 'sandstoneShade', false),
    jharokha: new Batch('bz:jharokha', unitBox, 'bzPinkLight'),
    jharokhaCap: new Batch('bz:jharokhaCap', unitBox, 'sandstoneShade'),
    merlon: new Batch('bz:merlon', unitBox, 'bzTrim', false),
    chhatriPillar: new Batch('bz:chhatriPillar', unitBox, 'bzTrim'),
    chhatriDome: new Batch('bz:chhatriDome', unitDome, 'bzTrim'),
  };
}
export type BazaarFacadeBatches = ReturnType<typeof bazaarFacadeBatches>;

/** Pixel-art arch top: stacked boxes narrowing upwards (crisper than a curve at 3 px texels). */
function archTop(batch: Batch, a: Pt, b: Pt, c: number, y: number, w: number, rise: number, d: number) {
  const steps = 3;
  const h = rise / steps;
  for (let k = 0; k < steps; k++) {
    const t = (k + 0.5) / steps;
    batch.add(onWall(a, b, c, y + k * h, w * Math.sqrt(1 - t * t), h + 0.01, d));
  }
}

export interface BazaarFront {
  a: Pt;
  b: Pt;
  bays: number;
  jharokhas: boolean[][];
}

/**
 * The bazaar facade on one front: arcade, chhajja, upper floors, parapet details.
 * `height` = wall height (the roof parapet from roofs.ts sits on top of it).
 */
export function addBazaarFacade(
  B: BazaarFacadeBatches,
  f: BazaarFront,
  style: BazaarStyle,
  levels: number,
  height: number,
  bays: BazaarBay[],
): void {
  const { a, b } = f;
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const bw = len / f.bays;
  const shutter = style.shutter === 'bzShutterBlue' ? B.shutterBlue : B.shutter;

  // Raised stone otla the shopkeepers sit on, the full length of the front.
  B.otla.add(onWall(a, b, len / 2, 0, len + 0.02, BZ.otlaH, BZ.otlaD));

  // Arcade: arched openings with a lime-white outline, piers between them.
  const ow = bw * BZ.archW;
  const rise = Math.min(0.75, ow * 0.32);
  const y0 = BZ.otlaH;
  for (let i = 0; i < f.bays; i++) {
    const c = (i + 0.5) * bw;
    // outline: a slightly larger white arch behind the dark opening
    B.trim.add(onWall(a, b, c, y0, ow + 0.6, BZ.archRect, 0.06));
    archTop(B.trim, a, b, c, y0 + BZ.archRect, ow + 0.6, rise + 0.3, 0.06);
    B.shop.add(onWall(a, b, c, y0, ow, BZ.archRect, 0.09));
    archTop(B.shop, a, b, c, y0 + BZ.archRect, ow, rise, 0.09);
    // rolling shutter: rolled up under the arch, half down, or shut (in front of the night glow)
    const st = bays[i]?.shutter ?? 'open';
    const sh = st === 'closed' ? BZ.archRect : st === 'half' ? BZ.archRect * 0.45 : 0.16;
    shutter.add(onWall(a, b, c, y0 + BZ.archRect - sh, ow, sh, st === 'closed' ? 0.15 : 0.12));
  }
  for (let i = 0; i <= f.bays; i++) {
    B.pier.add(onWall(a, b, i * bw, y0, 0.42, BZ.chhajjaY - y0 - 0.2, 0.2));
    B.trim.add(onWall(a, b, i * bw, BZ.chhajjaY - 0.6, 0.55, 0.14, 0.24)); // pier capital
    B.bracket.add(onWall(a, b, i * bw, BZ.chhajjaY - 0.55, 0.22, 0.55, BZ.chhajjaD * 0.75));
  }
  // Deep continuous chhajja over the arcade with a white lip.
  B.chhajja.add(onWall(a, b, len / 2, BZ.chhajjaY, len + 0.06, 0.18, BZ.chhajjaD));
  B.trim.add(edgeBox(a, b, len / 2, BZ.chhajjaD - 0.05, BZ.chhajjaY - 0.05, len + 0.06, 0.1, 0.1));

  // Upper floors.
  for (let k = 0; k < levels - 1; k++) {
    const fy = BZ.groundH + BZ.floorH * k; // floor line
    const wy = fy + 0.6; // window sill line (as shopHouse / cityLights)
    if (k > 0) {
      B.chhajja.add(onWall(a, b, len / 2, fy - 0.2, len + 0.1, 0.16, 0.6));
      B.trim.add(onWall(a, b, len / 2, fy - 0.36, len, 0.14, 0.08));
    }
    // lime-white pilasters at the bay lines
    for (let i = 0; i <= f.bays; i++) B.trim.add(onWall(a, b, i * bw, fy, 0.22, BZ.floorH - 0.25, 0.05));
    const row = f.jharokhas[k] ?? [];
    for (let i = 0; i < f.bays; i++) {
      const c = (i + 0.5) * bw;
      if (row[i] && bw >= 2) {
        // Same footprint as the generic jharokha, so cityLights' window glow fits it.
        const w = Math.min(1.6, bw * 0.6);
        B.bracket.add(onWall(a, b, c, wy - 0.55, w * 0.7, 0.35, 0.55));
        B.jharokha.add(onWall(a, b, c, wy - 0.2, w, 1.9, 0.7));
        B.trim.add(onWall(a, b, c, wy + 0.05, w * 0.8, 1.35, 0.73));
        B.shop.add(onWall(a, b, c, wy + 0.25, w * 0.55, 1.05, 0.74));
        B.jharokhaCap.add(onWall(a, b, c, wy + 1.7, w * 1.3, 0.22, 0.95));
        B.trim.add(onWall(a, b, c, wy + 1.92, w * 1.1, 0.12, 0.8));
      } else {
        const w = Math.min(1.0, bw * 0.45);
        B.trim.add(onWall(a, b, c, wy - 0.18, w + 0.3, 1.68 + w * 0.3, 0.05));
        B.shop.add(onWall(a, b, c, wy, w, 1.5, 0.07));
        archTop(B.shop, a, b, c, wy + 1.5, w, w * 0.3, 0.07);
        B.trim.add(onWall(a, b, c, wy - 0.14, w + 0.4, 0.12, 0.16)); // sill
      }
    }
  }

  // Top cornice, kangura merlons on the parapet, chhatris at the street rhythm.
  B.chhajja.add(onWall(a, b, len / 2, height - 0.22, len + 0.2, 0.18, 0.7));
  B.trim.add(onWall(a, b, len / 2, height - 0.4, len, 0.14, 0.08));
  const top = height + BZ.parapetH;
  const nm = Math.max(1, Math.round(len / 1.0));
  for (let i = 0; i < nm; i++) B.merlon.add(edgeBox(a, b, ((i + 0.5) * len) / nm, 0.1, top + 0.1, 0.45, 0.4, 0.2));
  for (const t of chhatriAlong(a, b, style.chhatriSpacing)) {
    const base = top + 0.1;
    const h = 1.6;
    const s = 0.8;
    for (const [da, dout] of [[-s, -0.3], [s, -0.3], [-s, -0.3 - 2 * s], [s, -0.3 - 2 * s]]) {
      B.chhatriPillar.add(edgeBox(a, b, t + da, dout, base, 0.16, h, 0.16));
    }
    B.chhatriPillar.add(edgeBox(a, b, t, -0.3 - s, base + h, 2 * s + 0.5, 0.14, 2 * s + 0.5));
    B.chhatriDome.add(edgeBox(a, b, t, -0.3 - s, base + h + 0.14, 2 * s + 0.2, 0.95, 2 * s + 0.2));
  }
}

// ---------------------------------------------------------------------------
// Trade props (dressing.ts style: seeded, instanced, per-instance palette colour)
// ---------------------------------------------------------------------------

export class BazaarGoods {
  private readonly box = new Map<string, Batch>();
  private readonly cyl = new Map<string, Batch>();

  boxOf(c: PaletteKey, shadow = false): Batch {
    const k = `${c}:${shadow}`;
    let b = this.box.get(k);
    if (!b) this.box.set(k, (b = new Batch(`bzg:${k}`, unitBox, c, shadow)));
    return b;
  }

  cylOf(c: PaletteKey): Batch {
    let b = this.cyl.get(c);
    if (!b) this.cyl.set(c, (b = new Batch(`bzg:cyl:${c}`, unitCylinder, c, false)));
    return b;
  }

  get batches(): Batch[] {
    return [...this.box.values(), ...this.cyl.values()];
  }
}

/** Trade props, sign boards and awnings for one bazaar front. */
export function addBazaarGoods(G: BazaarGoods, f: BazaarFront, style: BazaarStyle, bays: BazaarBay[], r: Rng): void {
  const { a, b } = f;
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const bw = len / f.bays;
  const ow = bw * BZ.archW;
  const gy = BZ.otlaH; // goods stand on the otla
  for (let i = 0; i < f.bays; i++) {
    const bay = bays[i];
    if (!bay) continue;
    const c = (i + 0.5) * bw;
    // Sign board standing on the chhajja lip, a lettering strip across it.
    if (bay.sign) {
      G.boxOf(bay.sign).add(edgeBox(a, b, c, BZ.chhajjaD - 0.1, BZ.chhajjaY + 0.15, bw * 0.9, 0.8, 0.08));
      const ink: PaletteKey = bay.sign === 'bzSignRed' || bay.sign.startsWith('awning') ? 'bzTrim' : 'bzSignRed';
      G.boxOf(ink).add(edgeBox(a, b, c, BZ.chhajjaD - 0.05, BZ.chhajjaY + 0.4, bw * 0.6, 0.26, 0.04));
    }
    if (bay.awning) {
      G.boxOf(bay.awning, true).add(edgeBox(a, b, c, 0.75, BZ.otlaH + BZ.archRect - 0.05, bw * 0.92, 0.07, 1.4, 20));
    }
    if (bay.shutter === 'closed') continue;
    switch (style.trade) {
      case 'jewellers': {
        // Glass display counter at the arch mouth; a gilt band and the odd brass lamp.
        if (chance(r, 0.75)) {
          G.boxOf('cartWood').add(edgeBox(a, b, c, 0.45, gy, ow * 0.8, 0.7, 0.5));
          G.boxOf('bzGlass').add(edgeBox(a, b, c, 0.45, gy + 0.7, ow * 0.8, 0.28, 0.5));
          G.boxOf('bzGold').add(edgeBox(a, b, c, 0.72, gy + 0.3, ow * 0.8, 0.08, 0.04));
        }
        if (chance(r, 0.3)) G.boxOf('bzBrass').add(edgeBox(a, b, c, 0.4, gy + BZ.archRect - 0.55, 0.22, 0.3, 0.22));
        break;
      }
      case 'textiles': {
        // Bolts of cloth stacked on the otla, saris hanging in the arch.
        const stacks = bw > 2.6 ? 2 : 1;
        for (let s = 0; s < stacks; s++) {
          const along = c + (stacks === 2 ? (s - 0.5) * ow * 0.5 : 0);
          let y = gy;
          for (let k = 0; k < int(r, 3, 5); k++) {
            const h = range(r, 0.14, 0.2);
            G.boxOf(pick(r, bay.goods)).add(edgeBox(a, b, along + range(r, -0.05, 0.05), 0.55, y, ow * 0.42, h, 0.55));
            y += h;
          }
        }
        const hang = bay.goods.length;
        for (let k = 0; k < hang; k++) {
          const along = c - ow * 0.4 + ((k + 0.5) * ow * 0.8) / hang;
          const h = range(r, 1.1, 1.6);
          G.boxOf(bay.goods[k]).add(edgeBox(a, b, along, 0.16, gy + BZ.archRect - 0.05 - h, Math.min(0.36, (ow * 0.7) / hang), h, 0.04));
        }
        break;
      }
      case 'utensils': {
        // Towers of steel and copper pots on the otla, buckets hung along the arch.
        for (const side of [-0.28, 0.28]) {
          let y = gy;
          let w = range(r, 0.55, 0.7);
          const col = pick(r, bay.goods);
          for (let k = 0; k < int(r, 3, 5); k++) {
            const h = w * 0.55;
            G.cylOf(k % 2 ? col : pick(r, bay.goods)).add(edgeBox(a, b, c + side * ow, 0.55, y, w, h, w));
            y += h;
            w *= 0.86;
          }
        }
        const n = Math.max(2, Math.floor(ow / 0.45));
        for (let k = 0; k < n; k++) {
          G.cylOf(pick(r, bay.goods)).add(edgeBox(a, b, c - ow / 2 + ((k + 0.5) * ow) / n, 0.2, gy + BZ.archRect - 0.7, 0.32, 0.36, 0.32));
        }
        break;
      }
      default: {
        // Mixed trades: sacks, crates and the odd heap of goods on the otla.
        for (let k = 0; k < bay.goods.length; k++) {
          const along = c - ow * 0.4 + ((k + 0.5) * ow * 0.8) / bay.goods.length;
          const col = bay.goods[k];
          const w = Math.min(0.5, (ow * 0.75) / bay.goods.length);
          if (col === 'cartWood') G.boxOf(col).add(edgeBox(a, b, along, 0.55, gy, w, 0.4, 0.5));
          else G.boxOf(col).add(edgeBox(a, b, along, 0.55, gy, w, range(r, 0.4, 0.6), 0.45));
        }
      }
    }
  }
}
