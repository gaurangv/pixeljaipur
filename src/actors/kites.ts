import {
  BufferAttribute,
  BufferGeometry,
  DynamicDrawUsage,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  LineBasicMaterial,
  LineSegments,
  Color,
} from 'three';
import type { WorldTime } from '../core/clock';
import type { System, WorldContext } from '../core/systems';
import { cameraBasis } from '../render/camera';
import { toonVertex } from '../render/materials';
import { palette, type PaletteKey } from '../render/palette';
import { effectiveAltitude, sunPosition } from '../sky/sunModel';
import { parseKind, presetState } from '../sky/weatherModel';
import { pointInRing, type Pt } from '../world/geometry';
import { hashString, mulberry32 } from '../world/rng';
import { describeRoof } from '../world/roofs';
import type { ShopHouseSpec } from '../world/shopHouse';
import type { FootprintCollection } from '../world/footprints';
import { sharedSprites } from '../paint/paintedActors';
import { KITE_COLOURS, kiteVariant, personLookFor, personVariant } from '../paint/spriteSheets';
import { Boxes, KITE, KITE_CENTRE_H, OUTFITS, kiteTail, type SpriteSink } from './render';

/*
 * Rooftop kite flyers (feat-kites). Jaipur flies kites from its flat roofs every winter afternoon,
 * and on Makar Sankranti (14 January) the whole walled city is on its terraces from sunrise.
 *
 *   who    flat roofs (>= 2 storeys, >= 40 m²; no temples, no named buildings) picked by a seeded
 *          hash of the building id; a roof flies when its hash is under today's density, so the
 *          same roofs always go up first. Some roofs have a kid with the spool (charkhi).
 *   when   day only: 08:00-18:30 IST, most in the late afternoon; 13-15 January from sunrise to
 *          sunset at five times the density; rain over 0.3 brings everything in.
 *   look   flyers = 4 boxes (street-walker outfit + a raised arm); kites = camera-facing diamonds
 *          (one shared quad geometry, instanced) 20-45 m up and downwind, drifting on seeded sines
 *          with lazy loops and the odd dive; strings and paper tails = one LineSegments buffer.
 *   cost   3 draw calls while kites are up (people, kites, strings), none otherwise. Painted mode:
 *          flyers and kites with a painted sprite go through traffic's sprite mesh (no extra call).
 *
 * Shot mode: kite motion comes from the frozen clock only; animating() stays false.
 */

/** Share of candidate roofs flying a kite at the peak: an ordinary afternoon, and Makar Sankranti. */
export const NORMAL_SHARE = 0.05;
export const FESTIVAL_SHARE = 0.25;
/** At most this many kites (flyer roofs) at once, the nearest to the view. */
export const MAX_KITES = 250;
/** Roof filter. */
export const MIN_LEVELS = 2;
export const MIN_ROOF_AREA = 40;
/** Rain above this brings the kites down. */
export const RAIN_STOP = 0.3;
/** Big roofs: one flyer chance per this many m² of terrace, up to MAX_SLOTS. */
const ROOF_SLOT = 150;
const MAX_SLOTS = 6;
/** Share of flyer roofs with a kid holding the spool. */
const KID_SHARE = 0.35;
/** Default wind when the weather system says nothing: a light westerly (from 270°). */
export const DEFAULT_WIND = { windDirDeg: 270, wind: 3 };

const smooth = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const ramp = (h: number, a: number, b: number) => smooth((h - a) / (b - a));

/** Makar Sankranti weight by day of the year (13-15 January; the 14th is the big day). */
export function festivalWeight(dayOfYear: number): number {
  return dayOfYear === 14 ? 1 : dayOfYear === 13 ? 0.6 : dayOfYear === 15 ? 0.75 : 0;
}

/** Ordinary days: a few kites in the morning, more after lunch, most from 16:00, none after 18:30. */
export function normalHourShape(h: number): number {
  if (h < 8 || h > 18.5) return 0;
  return Math.max(0.3 * ramp(h, 8, 9.5), 0.35 + 0.65 * ramp(h, 14, 16)) * (1 - ramp(h, 17.75, 18.5));
}

/**
 * Share of candidate roofs with a kite up (0..FESTIVAL_SHARE). Pure: the time (IST hours, day of
 * the year, sun altitude from the date) and the rain.
 */
export function kiteDensity(t: WorldTime, rain = 0): number {
  if (rain > RAIN_STOP) return 0;
  const h = t.hoursIST;
  const normal = NORMAL_SHARE * normalHourShape(h);
  const fw = festivalWeight(t.dayOfYearIST);
  if (!fw) return normal;
  // Festival: from sunrise to sunset (sun altitude), building up through the day.
  const sun = smooth(effectiveAltitude(sunPosition(t.date)) / 3);
  const fest = FESTIVAL_SHARE * fw * sun * (0.55 + 0.45 * ramp(h, 11, 15.5));
  return Math.max(normal, fest);
}

/** Wind direction the kites fly towards (data frame unit vector) from where it blows from (° clockwise from north). */
export function downwind(windDirDeg: number): [number, number] {
  const b = ((windDirDeg + 180) * Math.PI) / 180;
  return [Math.sin(b), Math.cos(b)];
}

export interface Flyer {
  /** building id (+ ':kid') */
  id: string;
  /** feet: data x, y and roof height */
  x: number;
  y: number;
  z: number;
  /** selection hash 0..1: up when below the density */
  h: number;
  /** render.ts OUTFITS index */
  look: number;
  /** the spool holder (no kite of their own); `of` = index of the flyer whose kite it is (set by the system) */
  kid: boolean;
  colour: number;
  /** kite: horizontal distance downwind, height above the roof */
  dist: number;
  height: number;
  /** drift: crosswind sway amplitude and period, loop radius and period, dive period, phases */
  amp: number;
  period: number;
  loop: number;
  loopPeriod: number;
  divePeriod: number;
  ph: [number, number, number, number];
}

function ringArea(r: Pt[]): number {
  let a = 0;
  for (let i = 0; i < r.length - 1; i++) a += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1];
  return a / 2;
}

function onRoof(spec: ShopHouseSpec, x: number, y: number, margin: number): boolean {
  for (const [px, py] of [[x, y], [x + margin, y], [x - margin, y], [x, y + margin], [x, y - margin]]) {
    if (!pointInRing(px, py, spec.rings[0])) return false;
    for (let k = 1; k < spec.rings.length; k++) if (pointInRing(px, py, spec.rings[k])) return false;
  }
  return true;
}

/** A building that may fly a kite: flat roof, >= 2 storeys, >= 40 m² of terrace; not a temple or a named building. */
export function kiteRoof(spec: ShopHouseSpec, named?: ReadonlySet<string>): boolean {
  if (spec.levels < MIN_LEVELS || spec.type === 'temple' || spec.type === 'kiosk' || spec.faith) return false;
  if (named?.has(spec.id)) return false;
  return roofArea(spec) >= MIN_ROOF_AREA;
}

/** Terrace area: the outer ring minus courtyards, m². */
function roofArea(spec: ShopHouseSpec): number {
  let area = Math.abs(ringArea(spec.rings[0]));
  for (let k = 1; k < spec.rings.length; k++) area -= Math.abs(ringArea(spec.rings[k]));
  return area;
}

/** Selection hash of a building, 0..1 (seeded). */
export const roofHash = (id: string, seed: number) => hashString(`kite:${seed}:${id}`) / 4294967296;

/**
 * Flyers for some buildings: every candidate roof whose hash is under FESTIVAL_SHARE (the most
 * that ever fly), standing clear of the parapet, the stair room, tanks and dishes. Pure and
 * deterministic (seed + building ids); a kid follows its flyer in the list.
 */
export function selectFlyers(specs: readonly ShopHouseSpec[], seed: number, named?: ReadonlySet<string>): Flyer[] {
  const out: Flyer[] = [];
  for (const s of specs) {
    const area = roofArea(s);
    // Big terraces (bazaar rows, havelis) hold several families: one chance per ROOF_SLOT m².
    const slots = Math.max(1, Math.min(MAX_SLOTS, Math.floor(area / ROOF_SLOT)));
    const hs = Array.from({ length: slots }, (_, i) => roofHash(i ? `${s.id}#${i}` : s.id, seed));
    if (hs.every((h) => h >= FESTIVAL_SHARE) || !kiteRoof(s, named)) continue;
    const roof = describeRoof(s, seed);
    const taken: Pt[] = [];
    const clear = (x: number, y: number, gap = 5) =>
      (!roof.mumty || Math.hypot(x - roof.mumty.at[0], y - roof.mumty.at[1]) > 2.6) &&
      roof.tanks.every((t) => Math.hypot(x - t.at[0], y - t.at[1]) > 1.3) &&
      roof.dishes.every((d) => Math.hypot(x - d[0], y - d[1]) > 1.2) &&
      taken.every((p) => Math.hypot(x - p[0], y - p[1]) > gap);
    const ring = s.rings[0];
    let cx = 0, cy = 0, best = 0;
    for (let i = 0; i < ring.length - 1; i++) {
      cx += ring[i][0];
      cy += ring[i][1];
      best = Math.max(best, Math.hypot(ring[i + 1][0] - ring[i][0], ring[i + 1][1] - ring[i][1]));
    }
    cx /= ring.length - 1;
    cy /= ring.length - 1;
    const [ax, ay] = roof.axis;
    hs.forEach((h, slot) => {
      if (h >= FESTIVAL_SHARE) return;
      const id = slot ? `${s.id}#${slot}` : s.id;
      const rng = mulberry32(hashString(`kiteflyer:${seed}:${id}`));
      // slot i stands at its own stretch of the roof's long axis
      const t0 = slots > 1 ? (((slot + 0.5) / slots) - 0.5) * best * 0.8 : 0;
      const tries: Pt[] = [];
      for (const t of [0, -3, 3, -6, 6, -9, 9]) for (const u of [0, -2, 2]) tries.push([cx + ax * (t0 + t) - ay * u, cy + ay * (t0 + t) + ax * u]);
      const at = tries.find(([x, y]) => onRoof(s, x, y, 1.2) && clear(x, y));
      if (!at) return;
      taken.push(at);
      const f: Flyer = {
        id,
        x: at[0],
        y: at[1],
        z: s.height,
        h,
        look: Math.floor(rng() * OUTFITS.length),
        kid: false,
        colour: Math.floor(rng() * KITE_COLOURS.length),
        dist: 22 + 18 * rng(),
        height: 20 + 25 * rng(),
        amp: 3 + 4 * rng(),
        period: 7 + 6 * rng(),
        loop: 1 + 1.5 * rng(),
        loopPeriod: 4 + 3 * rng(),
        divePeriod: 25 + 35 * rng(),
        ph: [rng() * 6.283, rng() * 6.283, rng() * 6.283, rng() * 6.283],
      };
      out.push(f);
      if (rng() < KID_SHARE) {
        const spot = ([[-ay, ax], [ay, -ax], [ax, ay], [-ax, -ay]] as Pt[])
          .map(([dx, dy]): Pt => [at[0] + dx * 1.1, at[1] + dy * 1.1])
          .find(([x, y]) => onRoof(s, x, y, 0.8) && clear(x, y, 0.9));
        if (spot) out.push({ ...f, id: `${id}:kid`, x: spot[0], y: spot[1], kid: true, look: Math.floor(rng() * OUTFITS.length) });
      }
    });
  }
  return out;
}

export interface KiteAt {
  x: number;
  y: number;
  z: number;
  /** roll in the kite's plane, radians (+ = top leans screen-left, the sprite's `bank` pose) */
  roll: number;
}

const TAU = Math.PI * 2;
/** Where a flyer's kite is at time t (seconds): downwind, up high, swaying, looping, sometimes diving. */
export function kitePosition(f: Flyer, t: number, wind: { windDirDeg: number; wind: number }, out: KiteAt = { x: 0, y: 0, z: 0, roll: 0 }): KiteAt {
  const [dx, dy] = downwind(wind.windDirDeg);
  const cx = -dy, cy = dx; // crosswind
  const w = Math.min(Math.max(wind.wind, 0), 8) / 8;
  const sa = TAU / f.period, la = TAU / f.loopPeriod;
  const sway = f.amp * Math.sin(sa * t + f.ph[0]);
  const lat = sway + f.loop * Math.cos(la * t + f.ph[1]);
  const d = Math.sin((TAU / f.divePeriod) * t + f.ph[3]);
  const dive = d > 0 ? 10 * d ** 14 : 0; // a sharp swoop every few tens of seconds
  const up = f.height * (0.9 + 0.2 * w) + f.loop * Math.sin(la * t + f.ph[1]) + 1.2 * Math.sin(sa * 0.7 * t + f.ph[2]) - dive;
  const along = f.dist * (0.95 + 0.15 * w) + 0.25 * dive;
  out.x = f.x + dx * along + cx * lat;
  out.y = f.y + dy * along + cy * lat;
  out.z = f.z + up;
  // roll follows the crosswind velocity (and the dive tilts it hard)
  const vel = f.amp * sa * Math.cos(sa * t + f.ph[0]) - f.loop * la * Math.sin(la * t + f.ph[1]);
  out.roll = Math.max(-0.45, Math.min(0.45, -0.1 * vel + (d > 0 ? 0.5 * d ** 10 : 0)));
  return out;
}

// --- rendering ---------------------------------------------------------------------------------

const PERSON_PARTS = 4;
/** Hand height of an adult flyer (top of the raised arm). */
const HAND_H = 2.0;
/** String: 3 segments from the hand to the kite, sagging (fraction of its length at the middle). */
const SAG = 0.06;
const STRING_SEGS = 3;
/** Tail: 3 segments hanging from the kite's bottom corner. */
const TAIL_SEGS = 3;
/** Zoomed out, pixel kites grow to keep at least this half-diagonal in texels (a kite, not a speck). */
const KITE_MIN_TEXELS = 6;

/**
 * Shared kite geometry, in the xy plane, centred: a diamond in two shades (alternate quadrants,
 * like a two-tone patang) inside a dark rim, and a dark bamboo spine. Shades are vertex colours
 * multiplied by the kite's instance colour, so one geometry serves every colour.
 */
const kiteGeo = (() => {
  const a = KITE.half;
  const RIM = 0.78; // inner diamond, fraction of the outer one
  const SPINE = 0.05 * a;
  const pos: number[] = [];
  const col: number[] = [];
  const tri = (p: Pt, q: Pt, r: Pt, k: number, z = 0) => {
    for (const v of [p, q, r]) pos.push(v[0], v[1], z), col.push(k, k, k);
  };
  const outer: Pt[] = [[0, a], [-a, 0], [0, -a], [a, 0]];
  const inner = outer.map(([x, y]): Pt => [x * RIM, y * RIM]);
  const shade = [1, 0.74, 1, 0.74];
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    tri([0, 0], inner[i], inner[j], shade[i]);
    tri(outer[i], outer[j], inner[j], 0.32);
    tri(outer[i], inner[j], inner[i], 0.32);
  }
  // spine: top to bottom corner, just in front of the paper
  const t = a * RIM, z = 0.02;
  tri([-SPINE, t], [-SPINE, -t], [SPINE, -t], 0.4, z);
  tri([-SPINE, t], [SPINE, -t], [SPINE, t], 0.4, z);
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  // lit like a flat roof: local (0, cos30, sin30) maps to world up for an unrolled kite
  const nor: number[] = [];
  for (let i = 0; i < pos.length / 3; i++) nor.push(0, Math.cos(Math.PI / 6), 0.5);
  g.setAttribute('normal', new Float32BufferAttribute(nor, 3));
  return g;
})();

const _c = new Color();
const TO_CAM_DATA: [number, number] = [Math.SQRT1_2, -Math.SQRT1_2]; // rot-0 camera, data frame

export function createKites(): System {
  let shot = false;
  let reduced = false;
  const group = new Group();
  group.name = 'kites';
  let people: Boxes | null = null;
  let kites: InstancedMesh | null = null;
  let strings: LineSegments | null = null;
  let strPos: Float32Array | null = null;
  let strCol: Float32Array | null = null;
  let sink: SpriteSink | null = null;
  /** per chunk (or 'slice'): its flyers */
  const byChunk = new Map<string, Flyer[]>();
  /** flyers up right now (nearest MAX_KITES roofs), and each kid's flyer index in this list */
  let up: Flyer[] = [];
  let owner: Int32Array = new Int32Array(0);
  let density = 0;
  let rain = 0;
  let wind = { ...DEFAULT_WIND };
  let dirty = true;
  let lastHour = -1;
  let lastDay = -1;
  let weatherDirty = false;
  let lastView: [number, number] | null = null;
  /** kite clock: seconds; the world clock at init, plus real time while animating */
  let t = 0;
  const k: KiteAt = { x: 0, y: 0, z: 0, roll: 0 };
  let peopleDirty = true;

  const all = () => {
    const out: Flyer[] = [];
    for (const id of [...byChunk.keys()].sort()) out.push(...byChunk.get(id)!);
    return out;
  };

  /** Pick the flyers that are up: under the density, the nearest MAX_KITES roofs to the view. */
  const choose = (ctx: WorldContext) => {
    dirty = false;
    peopleDirty = true;
    const v = ctx.screenView().target;
    lastView = [v.x, -v.z];
    const cand = density > 0 ? all().filter((f) => f.h < density) : [];
    const d2 = (f: Flyer) => (f.x - v.x) ** 2 + (f.y + v.z) ** 2;
    const roofs = cand.filter((f) => !f.kid).sort((a, b) => d2(a) - d2(b) || (a.id < b.id ? -1 : 1)).slice(0, MAX_KITES);
    const keep = new Set(roofs.map((f) => f.id));
    up = [];
    const index = new Map<string, number>();
    for (const f of cand) {
      const base = f.kid ? f.id.slice(0, -4) : f.id;
      if (!keep.has(base)) continue;
      if (!f.kid) index.set(f.id, up.length);
      up.push(f);
    }
    owner = new Int32Array(up.length);
    up.forEach((f, i) => (owner[i] = f.kid ? (index.get(f.id.slice(0, -4)) ?? -1) : i));
  };

  const ensureMeshes = (ctx: WorldContext) => {
    if (people) return;
    const maxPeople = Math.ceil(MAX_KITES * (1 + KID_SHARE)) + 20;
    people = new Boxes('kites:people', maxPeople * PERSON_PARTS);
    kites = new InstancedMesh(kiteGeo, toonVertex(), MAX_KITES);
    kites.name = 'kites:kites';
    kites.frustumCulled = false;
    kites.castShadow = false;
    kites.receiveShadow = false;
    kites.count = 0;
    kites.instanceMatrix.setUsage(DynamicDrawUsage);
    for (let i = 0; i < MAX_KITES; i++) kites.setColorAt(i, _c.setHex(palette.kiteRed));
    const segs = MAX_KITES * (STRING_SEGS + TAIL_SEGS);
    strPos = new Float32Array(segs * 2 * 3);
    strCol = new Float32Array(segs * 2 * 3);
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(strPos, 3).setUsage(DynamicDrawUsage));
    g.setAttribute('color', new BufferAttribute(strCol, 3).setUsage(DynamicDrawUsage));
    g.setDrawRange(0, 0);
    strings = new LineSegments(g, new LineBasicMaterial({ vertexColors: true }));
    strings.name = 'kites:strings';
    strings.frustumCulled = false;
    group.add(people.mesh, kites, strings);
    ctx.scene.add(group);
  };

  /** Flyers' boxes (or sprites) and the kites' colours: only when the set changes. */
  const placePeople = () => {
    peopleDirty = false;
    const P = people!;
    const [dx, dy] = downwind(wind.windDirDeg);
    let n = 0;
    const kitesM = kites!;
    let ki = 0;
    for (let i = 0; i < up.length; i++) {
      const f = up[i];
      const o = OUTFITS[f.look % OUTFITS.length];
      const b = n * PERSON_PARTS;
      if (b + PERSON_PARTS > P.capacity) break;
      n++;
      const s = f.kid ? 0.72 : 1;
      // the kite's colour first: a flyer drawn as a painted sprite skips the boxes below
      if (!f.kid) kitesM.setColorAt(ki++, _c.setHex(palette[KITE_COLOURS[f.colour] as PaletteKey]));
      if (sink && sink.has(personVariant(personLookFor(OUTFITS, f.look)))) {
        for (let q = 0; q < PERSON_PARTS; q++) P.hide(b + q);
        continue;
      }
      P.colour(b, o[0]);
      P.colour(b + 1, o[1]);
      P.colour(b + 2, o[2]);
      P.colour(b + 3, f.kid ? 'kiteSpool' : o[1]);
      // face the kite (downwind); kids face it too, spool held in front
      P.set(b, f.x, f.y, f.z, dx, dy, 0.28 * s, 0.85 * s, 0.4 * s);
      P.set(b + 1, f.x, f.y, f.z + 0.85 * s, dx, dy, 0.3 * s, 0.6 * s, 0.46 * s);
      P.set(b + 2, f.x, f.y, f.z + 1.45 * s, dx, dy, 0.26 * s, 0.28 * s, 0.26 * s);
      if (f.kid) P.set(b + 3, f.x + dx * 0.3, f.y + dy * 0.3, f.z + 0.9 * s, dx, dy, 0.22, 0.22, 0.3);
      else P.set(b + 3, f.x + dx * 0.24 - dy * 0.12, f.y + dy * 0.24 + dx * 0.12, f.z + 1.3, dx, dy, 0.13, HAND_H - 1.3, 0.13); // raised arm
    }
    for (let q = n * PERSON_PARTS; q < P.capacity; q++) P.hide(q);
    P.commit();
    P.commitColours();
    if (kitesM.instanceColor) kitesM.instanceColor.needsUpdate = true;
  };

  /** Kites, strings and tails at time t. */
  const placeKites = (ctx: WorldContext) => {
    const view = ctx.screenView();
    const { right, up: camUp } = cameraBasis(view.rot);
    const sz = Math.max(1, (KITE_MIN_TEXELS * view.mpp) / KITE.half); // pixel kites only (sprites keep their size)
    const half = KITE.half * sz;
    const fwd = right.clone().cross(camUp); // towards the camera
    const m = kites!.instanceMatrix.array as Float32Array;
    const sp = strPos!, sc = strCol!;
    const str = _c.setHex(palette.kiteString);
    const sr = str.r, sg = str.g, sb = str.b;
    const [dx, dy] = downwind(wind.windDirDeg);
    let ki = 0;
    let v = 0;
    sink?.begin();
    const seg = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, r: number, g: number, b: number) => {
      const o = v * 3;
      sp[o] = x0; sp[o + 1] = z0; sp[o + 2] = -y0;
      sp[o + 3] = x1; sp[o + 4] = z1; sp[o + 5] = -y1;
      sc[o] = sc[o + 3] = r;
      sc[o + 1] = sc[o + 4] = g;
      sc[o + 2] = sc[o + 5] = b;
      v += 2;
    };
    for (let i = 0; i < up.length; i++) {
      const f = up[i];
      if (sink) {
        const pv = personVariant(personLookFor(OUTFITS, f.look));
        if (sink.has(pv)) sink.put(pv, f.x, f.y, dx, dy, f.z);
      }
      if (f.kid || ki >= MAX_KITES) continue;
      kitePosition(f, t, wind, k);
      // instance matrix: the diamond in the camera plane, rolled
      const c = Math.cos(k.roll) * sz, s = Math.sin(k.roll) * sz;
      const o = ki * 16;
      m[o] = right.x * c + camUp.x * s; m[o + 1] = right.y * c + camUp.y * s; m[o + 2] = right.z * c + camUp.z * s; m[o + 3] = 0;
      m[o + 4] = -right.x * s + camUp.x * c; m[o + 5] = -right.y * s + camUp.y * c; m[o + 6] = -right.z * s + camUp.z * c; m[o + 7] = 0;
      m[o + 8] = fwd.x; m[o + 9] = fwd.y; m[o + 10] = fwd.z; m[o + 11] = 0;
      m[o + 12] = k.x; m[o + 13] = k.z; m[o + 14] = -k.y; m[o + 15] = 1;
      const variant = kiteVariant(f.colour, k.roll > 0.25 ? 'bank' : 'flat');
      const sprite = !!sink && sink.has(variant);
      const kh = sprite ? KITE.half : half;
      if (sprite) {
        // hide the quad (zero scale), draw the painted kite: its ground point is the tail end
        for (let q = 0; q < 12; q++) m[o + q] = 0;
        sink!.put(variant, k.x, k.y, TO_CAM_DATA[0], TO_CAM_DATA[1], k.z - KITE_CENTRE_H);
      }
      ki++;
      // string: hand -> bottom corner of the kite, sagging
      const hx = f.x + dx * 0.24 - dy * 0.12, hy = f.y + dy * 0.24 + dx * 0.12, hz = f.z + HAND_H;
      // bottom corner (rolled) in world: centre - up' * half
      const bx = k.x, by = k.y, bz = k.z;
      const r = kh / (KITE.half * sz); // c, s carry sz
      const ux = (-right.x * s + camUp.x * c) * KITE.half * r, uy = (-right.y * s + camUp.y * c) * KITE.half * r, uz = (-right.z * s + camUp.z * c) * KITE.half * r;
      // world (three) offset -> data: x, -z; height y
      const kx = bx - ux, ky = by + uz, kz = bz - uy; // bridle point at the bottom corner
      const L = Math.hypot(kx - hx, ky - hy, kz - hz);
      let px = hx, py = hy, pz = hz;
      for (let q = 1; q <= STRING_SEGS; q++) {
        const a = q / STRING_SEGS;
        const nx = hx + (kx - hx) * a, ny = hy + (ky - hy) * a, nz = hz + (kz - hz) * a - SAG * L * 4 * a * (1 - a);
        seg(px, py, pz, nx, ny, nz, sr, sg, sb);
        px = nx; py = ny; pz = nz;
      }
      // paper tail: hangs below the bottom corner, flicking with the sway (pixel kites only)
      if (!sprite) {
        const tc = _c.setHex(palette[kiteTail(f.colour)]);
        const tr = tc.r, tg = tc.g, tb = tc.b;
        let qx = kx, qy = ky, qz = kz;
        const step = (KITE.tail * sz * 1.3) / TAIL_SEGS;
        for (let q = 1; q <= TAIL_SEGS; q++) {
          const wig = 0.25 * sz * Math.sin(t * 5 + q * 1.7 + f.ph[2]);
          const nx = qx + dx * 0.15 * sz + right.x * wig, ny = qy + dy * 0.15 * sz - right.z * wig, nz = qz - step;
          seg(qx, qy, qz, nx, ny, nz, tr, tg, tb);
          qx = nx; qy = ny; qz = nz;
        }
      }
    }
    sink?.end();
    kites!.count = ki;
    kites!.instanceMatrix.needsUpdate = true;
    const g = strings!.geometry;
    g.setDrawRange(0, v);
    (g.getAttribute('position') as BufferAttribute).needsUpdate = true;
    (g.getAttribute('color') as BufferAttribute).needsUpdate = true;
  };

  const show = (on: boolean) => {
    group.visible = on;
  };

  const namedIn = (data: FootprintCollection | undefined) => {
    const s = new Set<string>();
    for (const f of data?.features ?? []) if (f.properties?.name) s.add(f.properties.id);
    return s;
  };

  return {
    id: 'kites',
    init(ctx: WorldContext) {
      shot = ctx.shot;
      reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
      const now = ctx.clock.now();
      t = now.hoursIST * 3600;
      // The weather system emits its forced state during its own init (before ours): read it the same way.
      const forced = parseKind(ctx.params.get('weather'));
      if (forced) {
        const w = ctx.params.get('wind');
        const st = presetState(forced, ctx.seed, w !== null && Number.isFinite(Number(w)) ? Math.max(0, Number(w)) : undefined);
        rain = st.rain;
        wind = { windDirDeg: st.windDirDeg, wind: st.wind };
      }
      ctx.events.on('weather', (e) => {
        rain = e.rain;
        wind = { windDirDeg: e.windDirDeg, wind: e.wind };
        weatherDirty = true;
        peopleDirty = true;
        ctx.invalidate();
      });
      density = kiteDensity(now, rain);
      lastHour = now.hoursIST;
      lastDay = now.dayOfYearIST;
      if (ctx.paint) sink = sharedSprites();
      // Single-slice mode: the specs are all here at once.
      if (ctx.specs.length) byChunk.set('slice', selectFlyers(ctx.specs, ctx.seed, namedIn(ctx.slice)));
      ensureMeshes(ctx);
      show(false);
      if (typeof window !== 'undefined') (window as unknown as { __pjKites?: () => object }).__pjKites = () => ({ up: up.length, density, roofs: all().length });
    },
    update(dt, now, ctx) {
      if (weatherDirty || Math.abs(now.hoursIST - lastHour) > 1 / 60 || now.dayOfYearIST !== lastDay) {
        weatherDirty = false;
        const d = kiteDensity(now, rain);
        if (d !== density) dirty = true;
        density = d;
        lastHour = now.hoursIST;
        lastDay = now.dayOfYearIST;
      }
      if (!dirty && lastView && up.length) {
        const v = ctx.screenView().target;
        if (Math.hypot(v.x - lastView[0], -v.z - lastView[1]) > 64) dirty = true;
      }
      if (dirty) choose(ctx);
      if (!up.length) {
        if (group.visible) {
          show(false);
          sink?.begin();
          sink?.end();
        }
        return;
      }
      show(true);
      if (peopleDirty) placePeople();
      if (!shot && !reduced) t += dt;
      placeKites(ctx);
    },
    onChunk(id, type, chunk, ctx) {
      if (type === 'load') {
        if ((chunk.detail ?? 'full') !== 'full') return;
        const fl = selectFlyers(chunk.specs, ctx.seed, namedIn(chunk.data));
        if (fl.length) byChunk.set(id, fl);
        else return;
      } else if (!byChunk.delete(id)) return;
      dirty = true;
    },
    animating() {
      return !shot && !reduced && up.length > 0;
    },
  };
}
