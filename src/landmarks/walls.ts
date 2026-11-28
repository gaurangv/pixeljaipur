import { Matrix4, Quaternion, Vector3 } from 'three';
import { Batch } from '../world/instancing';
import { addGate, GATE, gateLayout, makeGateBatches, type GateLayout, type GateSpec } from './gates';
import type { LandmarkDef, LandmarkPlacement } from './registry';
import { unitBox, unitCylinder } from './shapes';

/*
 * The city wall (1727, Sawai Jai Singh II): about 6 m of pink-washed rubble masonry, ~3 m
 * thick, a walkway on top behind a crenellated outer parapet, a darker weathered base, and
 * round bastions (burj) at intervals. Built along the OSM barrier=city_wall lines that
 * build_slice.py passes in the placement data; cut wherever a gate stands (gates.ts), with
 * short wing walls from each gate to the edge of its plot so even gates without a mapped
 * wall sit in a stretch of wall.
 *
 * The placement has no anchor, so everything is in the WORLD frame (three.js: x east,
 * y up, -z north); data points are (x east, y north) metres.
 *
 * Long and repeated: every part is an instance of the shared unit box / cylinder.
 */

export const WALL = {
  height: 6,
  thick: 3,
  plinthH: 0.9,
  /** Base course juts out this much each side. */
  plinthOut: 0.3,
  /** Walkway slab on top (overhangs a little). */
  walkT: 0.2,
  /** Outer parapet, under the merlons. */
  parapetH: 0.5,
  parapetT: 0.5,
  merlonW: 1.0,
  merlonH: 0.9,
  merlonStep: 1.9,
  /** Low inner parapet on the city side. */
  innerH: 0.55,
  innerT: 0.35,
  /** Arrow slits / drain holes on the outer face, one every this many metres. */
  slitStep: 5.7,
  /** Round bastions: spacing along a run, radius, how far they push outwards, extra height. */
  bastionEvery: 110,
  bastionR: 3.6,
  bastionOut: 0.5,
  bastionUp: 1.0,
  bastionMerlons: 10,
  /** Runs shorter than this get no bastion. */
  bastionMinRun: 70,
  /** Joints turning more than this get a round post to close the corner. */
  postTurnDeg: 50,
} as const;

export interface WallLine {
  id: string;
  pts: [number, number][];
}

export interface WallsPlacement extends LandmarkPlacement {
  data: { lines: WallLine[]; gates: GateSpec[] };
}

type P2 = [number, number];

/** A gate's footprint for cutting the wall lines: centre, unit direction out of the city, half-sizes. */
export interface Zone {
  c: P2;
  u: P2;
  along: number;
  across: number;
}

export const gateZone = (L: GateLayout): Zone => {
  const f = (L.facingDeg * Math.PI) / 180;
  return { c: L.at, u: [Math.cos(f), Math.sin(f)], along: GATE.plotAlong, across: L.wingTo };
};

/** Parameter interval [t0, t1] of segment a->b inside a zone (Liang-Barsky in the zone frame), or null. */
function insideInterval(a: P2, b: P2, z: Zone): [number, number] | null {
  const v: P2 = [-z.u[1], z.u[0]];
  const pa = [(a[0] - z.c[0]) * z.u[0] + (a[1] - z.c[1]) * z.u[1], (a[0] - z.c[0]) * v[0] + (a[1] - z.c[1]) * v[1]];
  const pb = [(b[0] - z.c[0]) * z.u[0] + (b[1] - z.c[1]) * z.u[1], (b[0] - z.c[0]) * v[0] + (b[1] - z.c[1]) * v[1]];
  let t0 = 0, t1 = 1;
  const lim = [z.along, z.across];
  for (let k = 0; k < 2; k++) {
    const d = pb[k] - pa[k];
    for (const [p, q] of [
      [-d, pa[k] + lim[k]],
      [d, lim[k] - pa[k]],
    ]) {
      if (Math.abs(p) < 1e-12) {
        if (q < 0) return null;
      } else {
        const r = q / p;
        if (p < 0) t0 = Math.max(t0, r);
        else t1 = Math.min(t1, r);
      }
    }
  }
  return t0 < t1 ? [t0, t1] : null;
}

const lerp = (a: P2, b: P2, t: number): P2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/**
 * Pure: the wall lines with the gate footprints cut out, as connected polylines ("runs").
 * Bits shorter than `minLen` are dropped.
 */
export function cutWallLines(lines: WallLine[], zones: Zone[], minLen = 1): P2[][] {
  const runs: P2[][] = [];
  for (const line of lines) {
    let cur: P2[] = [];
    const flush = () => {
      if (cur.length >= 2 && runLength(cur) >= minLen) runs.push(cur);
      cur = [];
    };
    for (let i = 0; i + 1 < line.pts.length; i++) {
      const a = line.pts[i], b = line.pts[i + 1];
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 1e-6) continue;
      // Intervals of this segment inside any zone, merged; keep the complement.
      const ins = zones.map((z) => insideInterval(a, b, z)).filter((x): x is [number, number] => !!x).sort((p, q) => p[0] - q[0]);
      let t = 0;
      const keep: [number, number][] = [];
      for (const [t0, t1] of ins) {
        if (t0 > t) keep.push([t, t0]);
        t = Math.max(t, t1);
      }
      if (t < 1) keep.push([t, 1]);
      for (const [k0, k1] of keep) {
        const p0 = lerp(a, b, k0), p1 = lerp(a, b, k1);
        if (k0 > 0 || !cur.length) {
          flush();
          cur.push(p0);
        }
        cur.push(p1);
        if (k1 < 1) flush();
      }
    }
    flush();
  }
  return runs;
}

export function runLength(run: P2[]): number {
  let s = 0;
  for (let i = 0; i + 1 < run.length; i++) s += Math.hypot(run[i + 1][0] - run[i][0], run[i + 1][1] - run[i][1]);
  return s;
}

/** Middle of the bounding box of all wall points and gates: "inside the city" for the outward side. */
export function wallCentre(lines: WallLine[], gates: { at: P2 }[]): P2 {
  const pts = [...lines.flatMap((l) => l.pts), ...gates.map((g) => g.at)];
  if (!pts.length) return [0, 0];
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
}

export interface WallSeg {
  a: P2;
  b: P2;
  len: number;
  /** Extension at each end so corners close (mitre). */
  ext0: number;
  ext1: number;
  /** +1: the outer face is on the LEFT of a->b (data coords); -1: on the right. */
  out: 1 | -1;
}

export interface WallLayout {
  segs: WallSeg[];
  posts: P2[];
  bastions: { at: P2; dir: P2; out: 1 | -1 }[];
  gates: GateLayout[];
  /** Wing walls beside each gate, as extra segments (already in `segs`). */
  wings: number;
}

/** Pure layout of the whole wall: segments, corner posts, bastions, gates. */
export function layoutWalls(p: Pick<WallsPlacement, 'data'>, w = WALL): WallLayout {
  const lines = p.data?.lines ?? [];
  const gateSpecs = p.data?.gates ?? [];
  const gates = gateSpecs.map((g) => gateLayout(g));
  const centre = wallCentre(lines, gateSpecs);
  const runs = cutWallLines(lines, gates.map(gateZone));

  // Wing walls: from each gate tower's outer face to the edge of the gate plot.
  let wings = 0;
  const firstWing = runs.length;
  for (const L of gates) {
    const f = (L.facingDeg * Math.PI) / 180;
    const v: P2 = [-Math.sin(f), Math.cos(f)];
    for (const s of [-1, 1]) {
      const a: P2 = [L.at[0] + v[0] * s * (L.half - 0.5), L.at[1] + v[1] * s * (L.half - 0.5)];
      const b: P2 = [L.at[0] + v[0] * s * L.wingTo, L.at[1] + v[1] * s * L.wingTo];
      runs.push(s > 0 ? [b, a] : [a, b]); // oriented so the outer face (+u) is on the left
      wings++;
    }
  }

  const segs: WallSeg[] = [];
  const posts: P2[] = [];
  const bastions: WallLayout['bastions'] = [];
  const half = w.thick / 2;
  for (const [ri, run] of runs.entries()) {
    const dirs = run.slice(1).map((q, i) => {
      const dx = q[0] - run[i][0], dy = q[1] - run[i][1];
      const l = Math.hypot(dx, dy);
      return [dx / l, dy / l] as P2;
    });
    const ext = (i: number) => {
      // Mitre extension at interior vertex i (between dirs[i-1] and dirs[i]).
      if (i <= 0 || i >= run.length - 1) return 0;
      const c = Math.max(-1, Math.min(1, dirs[i - 1][0] * dirs[i][0] + dirs[i - 1][1] * dirs[i][1]));
      const turn = Math.acos(c);
      if ((turn * 180) / Math.PI > w.postTurnDeg) posts.push(run[i]);
      return Math.min(half * Math.tan(turn / 2), half);
    };
    for (let i = 0; i + 1 < run.length; i++) {
      const a = run[i], b = run[i + 1];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 1e-6) continue;
      const mid: P2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const left: P2 = [-dirs[i][1], dirs[i][0]];
      const out = ri >= firstWing || left[0] * (mid[0] - centre[0]) + left[1] * (mid[1] - centre[1]) >= 0 ? 1 : -1;
      segs.push({ a, b, len, ext0: ext(i), ext1: ext(i + 1), out });
    }
    // Bastions every `bastionEvery` metres along long runs, starting half a spacing in.
    const total = runLength(run);
    if (total >= w.bastionMinRun) {
      const n = Math.max(1, Math.floor(total / w.bastionEvery));
      const step = total / n;
      for (let k = 0; k < n; k++) {
        let s = step * (k + 0.5);
        for (let i = 0; i + 1 < run.length; i++) {
          const l = Math.hypot(run[i + 1][0] - run[i][0], run[i + 1][1] - run[i][1]);
          if (s <= l || i + 2 === run.length) {
            const at = lerp(run[i], run[i + 1], Math.min(1, s / l));
            const seg = segs[segs.length - (run.length - 1) + i];
            bastions.push({ at, dir: dirs[i], out: seg?.out ?? 1 });
            break;
          }
          s -= l;
        }
      }
    }
  }
  return { segs, posts, bastions, gates, wings };
}

const _q = new Quaternion();
const _y = new Vector3(0, 1, 0);

/**
 * Box in a frame running along `dir` from data point `o`: `s` metres along, `w` metres to the
 * LEFT, centre height `h`; size (along, up, across). Returns a world matrix.
 */
function along(o: P2, dir: P2, s: number, w: number, h: number, sx: number, sy: number, sz: number): Matrix4 {
  const x = o[0] + dir[0] * s - dir[1] * w;
  const y = o[1] + dir[1] * s + dir[0] * w;
  _q.setFromAxisAngle(_y, Math.atan2(dir[1], dir[0]));
  return new Matrix4().compose(new Vector3(x, h, -y), _q, new Vector3(sx, sy, sz));
}

export function wallParts(p: Pick<WallsPlacement, 'data'>, w = WALL): Batch[] {
  const L = layoutWalls(p, w);
  const b = {
    plinth: new Batch('wall:plinth', unitBox, 'wallPlinth'),
    body: new Batch('wall:body', unitBox, 'wallPink'),
    walk: new Batch('wall:walk', unitBox, 'wallCoping'),
    parapet: new Batch('wall:parapet', unitBox, 'wallPinkShade'),
    merlon: new Batch('wall:merlon', unitBox, 'wallPink'),
    slit: new Batch('wall:slit', unitBox, 'gateDark', false),
    tower: new Batch('wall:tower', unitCylinder, 'wallPink'),
    towerBand: new Batch('wall:towerBand', unitCylinder, 'wallPlinth'),
    towerCap: new Batch('wall:towerCap', unitCylinder, 'wallCoping'),
  };
  const H = w.height;
  const T = w.thick;
  for (const s of L.segs) {
    const dir: P2 = [(s.b[0] - s.a[0]) / s.len, (s.b[1] - s.a[1]) / s.len];
    const full = s.len + s.ext0 + s.ext1;
    const c = s.len / 2 + (s.ext1 - s.ext0) / 2; // centre along, from a
    const o = s.out; // outer side: +1 = left
    b.plinth.add(along(s.a, dir, c, 0, w.plinthH / 2, full, w.plinthH, T + 2 * w.plinthOut));
    b.body.add(along(s.a, dir, c, 0, H / 2, full, H, T));
    b.walk.add(along(s.a, dir, c, 0, H + w.walkT / 2, full, w.walkT, T + 0.2));
    const outW = o * (T / 2 - w.parapetT / 2);
    b.parapet.add(along(s.a, dir, c, outW, H + w.parapetH / 2, full, w.parapetH, w.parapetT));
    const inW = -o * (T / 2 - w.innerT / 2);
    b.parapet.add(along(s.a, dir, c, inW, H + w.innerH / 2, full, w.innerH, w.innerT));
    // Merlons on the outer parapet, spread evenly over the segment's own length.
    const nm = Math.floor(s.len / w.merlonStep);
    const step = nm ? s.len / nm : 0;
    for (let i = 0; i < nm; i++) {
      b.merlon.add(along(s.a, dir, (i + 0.5) * step, outW, H + w.parapetH + w.merlonH / 2, w.merlonW, w.merlonH, w.parapetT));
    }
    // Slits on the outer face, two rows offset.
    const ns = Math.floor(s.len / w.slitStep);
    const ss = ns ? s.len / ns : 0;
    for (let i = 0; i < ns; i++) {
      b.slit.add(along(s.a, dir, (i + 0.5) * ss, o * (T / 2 + 0.02), H - 1.3, 0.3, 0.8, 0.06));
    }
  }
  for (const q of L.posts) {
    const m = new Matrix4().compose(new Vector3(q[0], (H + 0.3) / 2, -q[1]), new Quaternion(), new Vector3(T * 1.15, H + 0.3, T * 1.15));
    b.body.add(m);
  }
  const R = w.bastionR;
  const tH = H + w.bastionUp;
  for (const bs of L.bastions) {
    const c: P2 = [bs.at[0] - bs.dir[1] * bs.out * w.bastionOut, bs.at[1] + bs.dir[0] * bs.out * w.bastionOut];
    const cyl = (h: number, sy: number, d: number) => new Matrix4().compose(new Vector3(c[0], h, -c[1]), new Quaternion(), new Vector3(d, sy, d));
    b.towerBand.add(cyl(w.plinthH / 2, w.plinthH, 2 * R + 2 * w.plinthOut));
    b.tower.add(cyl(tH / 2, tH, 2 * R));
    b.towerCap.add(cyl(tH + 0.12, 0.24, 2 * R + 0.3));
    for (let k = 0; k < w.bastionMerlons; k++) {
      const a = (k / w.bastionMerlons) * Math.PI * 2;
      const r = R - 0.3;
      const pos = new Vector3(c[0] + Math.cos(a) * r, tH + 0.24 + w.merlonH / 2, -(c[1] + Math.sin(a) * r));
      b.merlon.add(new Matrix4().compose(pos, _q.setFromAxisAngle(_y, a + Math.PI / 2).clone(), new Vector3(w.merlonW, w.merlonH, 0.5)));
    }
  }

  const g = makeGateBatches();
  for (const spec of p.data?.gates ?? []) addGate(g, spec);
  return [...Object.values(b), ...Object.values(g)];
}

export const walls: LandmarkDef<WallsPlacement> = {
  id: 'walls',
  build: (p) => ({ batches: wallParts(p) }),
};
