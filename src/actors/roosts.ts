import { Group } from 'three';
import type { System, WorldContext } from '../core/systems';
import type { WorldTime } from '../core/clock';
import { effectiveAltitude, sunPosition } from '../sky/sunModel';
import { PARAPET_H } from '../world/roofs';
import { hashString, mulberry32, type Rng } from '../world/rng';
import type { ShopHouseSpec } from '../world/shopHouse';
import { Flock, type FlockSite, type Perch } from './pigeons';
import { Boxes, type SpriteSink } from './render';
import { birdSprites } from '../paint/paintedActors';
import { pigeonVariant, type PigeonPose } from '../paint/spriteSheets';

/*
 * Pigeons and black kites across the whole city (feedback 2026-12-08).
 *
 *   roosts  a seeded few roofs per chunk (ROOST_SHARE of the >= 2-storey ones) hold a small flock on
 *           their parapet. Now and then a flock takes off, circles its roof and settles again; more
 *           often at dusk, never at night. A click near a roof scares its flock. Flocks are the same
 *           Flock logic as the Hawa Mahal pigeons (pigeons.ts), and take-offs near the view emit
 *           `pigeonsBurst`, so the flutter sound plays.
 *   cheels  black kites (Milvus migrans, "cheel"), Jaipur's everyday raptor: a few soar in slow,
 *           wide circles high over the view by day, more at dusk.
 *   cost    one instanced box mesh for all of them (1 draw call), hidden when zoomed out past
 *           HIDE_MPP (a bird would be under a texel). Painted mode draws the pigeons as painted
 *           sprites (birdSprites(): traffic's sprite mesh, no extra call) once the pigeon sheets are
 *           in the atlas; cheels stay boxes.
 *   shot    deterministic: flocks perched, cheels at their seeded place on the circle, no events.
 */

/** Share of candidate roofs (>= 2 storeys, >= 30 m²) with a roosting flock. */
export const ROOST_SHARE = 0.05;
const MIN_ROOF_AREA = 30;
/** Centre of the parapet wall, outward of the ring edge (roofs.ts: 0.22 m thick, starting 0.02 m inside). */
const PARAPET_OUT = 0.09;
/** Flocks simulated and drawn at once: the nearest to the view. */
export const MAX_ROOSTS = 28;
const BIRDS_PER_ROOST: [number, number] = [4, 10];
export const MAX_ROOST_BIRDS = MAX_ROOSTS * BIRDS_PER_ROOST[1];
/** Cheels soaring by day / at dusk. */
const CHEELS_DAY = 4;
const CHEELS_DUSK = 9;
/** Mean seconds between a perched flock's take-offs (by day); dusk is DUSK_BOOST times livelier. */
const TAKEOFF_EVERY = 150;
const DUSK_BOOST = 4;
/** Smallest drawn size in texels: a pigeon's length, a cheel's wingspan. */
const BIRD_MIN_TEXELS = 3;
const CHEEL_MIN_TEXELS = 7;
/** Hide all birds when a texel is coarser than this (m). */
export const HIDE_MPP = 1;
/** Take-offs farther than this from the view centre make no sound. */
const SOUND_RANGE = 120;
/** A ground click this close to a roof scares its flock. */
const SCARE_RADIUS = 25;

function ringArea(r: [number, number][]): number {
  let a = 0;
  for (let i = 0; i < r.length - 1; i++) a += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1];
  return a / 2;
}

function inRing(x: number, y: number, r: readonly (readonly number[])[]): boolean {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Is (x, y) under another building of about its height or taller (an OSM part inside a haveli's court, ...)? Then its roof is hidden. */
function underTaller(specs: readonly ShopHouseSpec[], self: ShopHouseSpec, x: number, y: number): boolean {
  for (const o of specs) {
    if (o === self || o.height < self.height - 0.5) continue;
    const r = o.rings[0];
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const [px, py] of r) {
      x0 = Math.min(x0, px);
      x1 = Math.max(x1, px);
      y0 = Math.min(y0, py);
      y1 = Math.max(y1, py);
    }
    if (x < x0 || x > x1 || y < y0 || y > y1) continue;
    if (inRing(x, y, r)) return true;
  }
  return false;
}

/**
 * Roofs that hold a flock, with perches on their street-front parapet. Pure: seed + building ids.
 * A roof under another building's footprint (a part inside a haveli's courtyard) is skipped: its
 * birds would be hidden.
 */
export function roostSites(specs: readonly ShopHouseSpec[], seed: number): FlockSite[] {
  const out: FlockSite[] = [];
  for (const s of specs) {
    if (s.levels < 2 || s.type === 'kiosk') continue;
    if (hashString(`roost:${seed}:${s.id}`) / 4294967296 >= ROOST_SHARE) continue;
    const ring = s.rings[0] as [number, number][];
    if (ring.length < 4 || Math.abs(ringArea(ring)) < MIN_ROOF_AREA) continue;
    // Street-front parapets only: a shared wall may have a taller neighbour that hides the birds,
    // a front never does (and pigeons line the parapets over the bazaars).
    const edges = [...new Set(s.fronts.map((f) => f.edge))].filter((e) => e >= 0 && e < ring.length - 1).sort((a, b) => a - b);
    if (!edges.length) continue;
    let cx = 0, cy = 0;
    for (let i = 0; i < ring.length - 1; i++) {
      cx += ring[i][0];
      cy += ring[i][1];
    }
    cx /= ring.length - 1;
    cy /= ring.length - 1;
    if (underTaller(specs, s, cx, cy)) continue;
    const rng = mulberry32(hashString(`roostperch:${seed}:${s.id}`));
    const lens = edges.map((e) => Math.hypot(ring[e + 1][0] - ring[e][0], ring[e + 1][1] - ring[e][1]));
    const total = lens.reduce((a, b) => a + b, 0);
    if (total < 2) continue;
    const n = BIRDS_PER_ROOST[0] + Math.floor(rng() * (BIRDS_PER_ROOST[1] - BIRDS_PER_ROOST[0] + 1));
    const perches: Perch[] = [];
    // a flock sits together: one stretch of parapet, birds spread along it
    let along = rng() * total;
    for (let b = 0; b < n; b++) {
      along = (along + 0.4 + rng() * 0.8) % total;
      let k = 0, acc = 0;
      while (k < lens.length - 1 && acc + lens[k] < along) acc += lens[k++];
      const e = edges[k];
      const t = lens[k] > 0 ? (along - acc) / lens[k] : 0;
      const [ax, ay] = ring[e], [bx, by] = ring[e + 1];
      const ux = (bx - ax) / (lens[k] || 1), uy = (by - ay) / (lens[k] || 1);
      // on the parapet's top: it stands just outside the edge (roofs.ts onFace, 0.22 m thick)
      perches.push({ x: ax + (bx - ax) * t + uy * PARAPET_OUT, y: ay + (by - ay) * t - ux * PARAPET_OUT, z: s.height + PARAPET_H });
    }
    out.push({
      anchor: [cx, cy],
      perches,
      centre: [cx, cy],
      radius: [5, 13],
      height: [s.height + 7, s.height + 16],
      key: s.id,
    });
  }
  return out;
}

/** 0 at night, 1 by day, DUSK_BOOST at dusk and dawn (sun between -6° and 8°). */
export function birdActivity(t: WorldTime): number {
  const alt = effectiveAltitude(sunPosition(t.date));
  if (alt < -6) return 0;
  if (alt < 8) return DUSK_BOOST;
  return 1;
}

/** A soaring black kite: a slow circle around a point that drifts with the view. */
interface Cheel {
  ox: number;
  oy: number;
  r: number;
  z: number;
  omega: number;
  phase: number;
}

export function makeCheels(seed: number, n: number): Cheel[] {
  const rng: Rng = mulberry32(hashString(`cheel:${seed}`));
  return Array.from({ length: n }, () => ({
    ox: (rng() - 0.5) * 220,
    oy: (rng() - 0.5) * 220,
    r: 25 + 40 * rng(),
    z: 35 + 35 * rng(),
    omega: (0.1 + 0.12 * rng()) * (rng() < 0.5 ? -1 : 1),
    phase: rng() * Math.PI * 2,
  }));
}

export function createRoosts(): System {
  const group = new Group();
  group.name = 'roosts';
  let boxes: Boxes | null = null;
  let sink: SpriteSink | null = null;
  /** which pigeon poses have painted sprites */
  let pose: Record<PigeonPose, boolean> = { s: false, f: false };
  let shot = false;
  let reduced = false;
  let seed = 1;
  let rng: Rng = mulberry32(1);
  /** per chunk (or 'slice'): its roost sites */
  const byChunk = new Map<string, FlockSite[]>();
  /** live flocks, by site key (kept while chosen, so a flight in progress isn't reset) */
  let flocks = new Map<string, Flock>();
  let dirty = true;
  let lastView: [number, number] | null = null;
  let activity = 1;
  let lastHour = -1;
  let t = 0;
  const cheels = makeCheels(1, CHEELS_DUSK);
  let cheelCount = CHEELS_DAY;
  let cheelOrigin: [number, number] = [0, 0];

  const viewXY = (ctx: WorldContext): [number, number] => {
    const v = ctx.screenView().target;
    return [v.x, -v.z];
  };

  const choose = (ctx: WorldContext) => {
    dirty = false;
    const [vx, vy] = (lastView = viewXY(ctx));
    const sites: FlockSite[] = [];
    for (const id of [...byChunk.keys()].sort()) sites.push(...byChunk.get(id)!);
    const d2 = (s: FlockSite) => (s.anchor[0] - vx) ** 2 + (s.anchor[1] - vy) ** 2;
    const near = sites.sort((a, b) => d2(a) - d2(b) || (a.key < b.key ? -1 : 1)).slice(0, MAX_ROOSTS);
    const next = new Map<string, Flock>();
    for (const s of near) next.set(s.key, flocks.get(s.key) ?? new Flock(s, { seed }));
    flocks = next;
  };

  const draw = (ctx: WorldContext) => {
    const B = boxes!;
    const mpp = ctx.screenView().mpp;
    const hidden = mpp > HIDE_MPP;
    group.visible = !hidden;
    const sp = !!sink && (pose.s || pose.f);
    if (sp) sink!.begin();
    if (hidden) {
      if (sp) sink!.end();
      return;
    }
    // True to scale a pigeon is one texel at the default zoom: draw it at least BIRD_MIN_TEXELS long
    // (like the kites), true size once zoomed in close.
    const k = Math.max(1, (BIRD_MIN_TEXELS * mpp) / 0.5);
    let i = 0;
    for (const f of flocks.values()) {
      for (const b of f.birds) {
        if (i >= MAX_ROOST_BIRDS) break;
        const flying = b.mode === 1 && b.t >= 0;
        const up = flying && Math.sin(b.flap * 22) > 0;
        if (sp) {
          B.hide(2 * i);
          B.hide(2 * i + 1);
          const want: PigeonPose = up ? 'f' : 's';
          sink!.put(pigeonVariant(pose[want] ? want : want === 'f' ? 's' : 'f'), b.x, b.y, b.hx, b.hy, b.z);
          i++;
          continue;
        }
        B.set(2 * i, b.x, b.y, b.z, b.hx, b.hy, 0.5 * k, 0.3 * k, 0.3 * k);
        if (flying) B.set(2 * i + 1, b.x, b.y, b.z + (up ? 0.2 : 0.05) * k, b.hx, b.hy, 0.22 * k, 0.06 * k, (up ? 0.5 : 0.85) * k);
        else B.set(2 * i + 1, b.x - b.hx * 0.06 * k, b.y - b.hy * 0.06 * k, b.z + 0.18 * k, b.hx, b.hy, 0.3 * k, 0.07 * k, 0.26 * k);
        i++;
      }
    }
    for (let k = i; k < MAX_ROOST_BIRDS; k++) {
      B.hide(2 * k);
      B.hide(2 * k + 1);
    }
    const base = 2 * MAX_ROOST_BIRDS;
    for (let c = 0; c < cheels.length; c++) {
      if (c >= cheelCount) {
        B.hide(base + 2 * c);
        B.hide(base + 2 * c + 1);
        continue;
      }
      const ch = cheels[c];
      const a = ch.phase + ch.omega * t;
      const x = cheelOrigin[0] + ch.ox + Math.cos(a) * ch.r;
      const y = cheelOrigin[1] + ch.oy + Math.sin(a) * ch.r;
      const s = Math.sign(ch.omega); // tangent of the circle
      const hx = -Math.sin(a) * s, hy = Math.cos(a) * s;
      const z = ch.z + Math.sin(t * 0.21 + ch.phase) * 3;
      const kc = Math.max(1, (CHEEL_MIN_TEXELS * mpp) / 1.6);
      B.set(base + 2 * c, x, y, z, hx, hy, 0.7 * kc, 0.16 * kc, 0.22 * kc); // body and forked tail
      B.set(base + 2 * c + 1, x - hx * 0.05 * kc, y - hy * 0.05 * kc, z + 0.08 * kc, hx, hy, 0.34 * kc, 0.04 * kc, 1.6 * kc); // long, flat wings
    }
    B.commit();
    if (sp) sink!.end();
  };

  return {
    id: 'roosts',
    init(ctx) {
      shot = ctx.shot;
      seed = ctx.seed;
      rng = mulberry32(hashString(`roosts:${seed}`));
      cheels.splice(0, cheels.length, ...makeCheels(seed, CHEELS_DUSK));
      reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
      const now = ctx.clock.now();
      activity = birdActivity(now);
      lastHour = now.hoursIST;
      cheelCount = activity === 0 ? 0 : activity > 1 ? CHEELS_DUSK : CHEELS_DAY;
      t = now.hoursIST * 3600; // cheels' place on their circles follows the world clock (deterministic in shots)
      cheelOrigin = viewXY(ctx);
      if (ctx.paint) {
        sink = birdSprites();
        pose = { s: !!sink?.has(pigeonVariant('s')), f: !!sink?.has(pigeonVariant('f')) };
      }
      boxes = new Boxes('roosts:birds', 2 * (MAX_ROOST_BIRDS + CHEELS_DUSK));
      for (let i = 0; i < MAX_ROOST_BIRDS; i++) {
        boxes.colour(2 * i, 'pigeon');
        boxes.colour(2 * i + 1, 'pigeonDark');
      }
      for (let c = 0; c < CHEELS_DUSK; c++) {
        boxes.colour(2 * (MAX_ROOST_BIRDS + c), 'cheel');
        boxes.colour(2 * (MAX_ROOST_BIRDS + c) + 1, 'cheelWing');
      }
      boxes.commitColours();
      group.add(boxes.mesh);
      ctx.scene.add(group);
      if (ctx.specs.length) byChunk.set('slice', roostSites(ctx.specs, seed));
      if (!shot) {
        ctx.events.on('groundClick', ({ x, y }) => {
          for (const f of flocks.values()) {
            if (Math.hypot(x - f.at.anchor[0], y - f.at.anchor[1]) > SCARE_RADIUS) continue;
            if (f.burst()) ctx.events.emit('pigeonsBurst', { x: f.at.anchor[0], y: f.at.anchor[1] });
          }
        });
      }
      choose(ctx);
      draw(ctx);
      // debug / scripts: the flocks drawn now
      if (typeof window !== 'undefined')
        (window as unknown as { __pjRoosts?: () => object }).__pjRoosts = () => ({
          flocks: [...flocks.values()].map((f) => ({ at: f.at.anchor.map(Math.round), birds: f.birds.length, flying: f.flying, perch: [f.birds[0].px, f.birds[0].py, f.birds[0].pz].map((v) => +v.toFixed(1)) })),
          cheels: cheelCount,
        });
    },
    update(dt, now, ctx) {
      if (!boxes) return;
      if (Math.abs(now.hoursIST - lastHour) > 1 / 60) {
        lastHour = now.hoursIST;
        activity = birdActivity(now);
        cheelCount = activity === 0 ? 0 : activity > 1 ? CHEELS_DUSK : CHEELS_DAY;
      }
      const [vx, vy] = viewXY(ctx);
      if (!dirty && lastView && Math.hypot(vx - lastView[0], vy - lastView[1]) > 64) dirty = true;
      if (dirty) {
        choose(ctx);
        ctx.invalidate(); // new flocks (chunks streamed in): draw them even when nothing else animates
      }
      if (!shot && !reduced) {
        t += dt;
        // cheels drift after the view (they soar over wherever you look), slowly
        const k = Math.min(1, dt * 0.05);
        cheelOrigin = [cheelOrigin[0] + (vx - cheelOrigin[0]) * k, cheelOrigin[1] + (vy - cheelOrigin[1]) * k];
        const p = activity > 0 ? Math.min(1, (dt * activity) / TAKEOFF_EVERY) : 0;
        for (const f of flocks.values()) {
          if (p > 0 && f.flying === 0 && rng() < p && f.burst()) {
            if (Math.hypot(f.at.anchor[0] - vx, f.at.anchor[1] - vy) < SOUND_RANGE) ctx.events.emit('pigeonsBurst', { x: f.at.anchor[0], y: f.at.anchor[1] });
          }
          f.step(dt);
        }
      }
      draw(ctx);
    },
    onChunk(id, type, chunk) {
      if (type === 'load') {
        if ((chunk.detail ?? 'full') !== 'full') return;
        const sites = roostSites(chunk.specs, seed);
        if (!sites.length) return;
        byChunk.set(id, sites);
      } else if (!byChunk.delete(id)) return;
      dirty = true;
    },
    animating() {
      return !shot && !reduced && group.visible && (flocks.size > 0 || cheelCount > 0);
    },
  };
}
