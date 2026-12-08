/**
 * The jeep ride along a simplified Amer Road (p4-amber). Pure: path smoothing, arc-length
 * sampling and the ride timeline, tested in tests/amber.test.ts. Data coords (x east, y north),
 * metres, in the island scene's frame (island centre = origin).
 *
 * The real road runs ~11 km north from the walled city past Jal Mahal; here it is a few hundred
 * metres of floating road strip that ends on the island at the parking by Maota Lake.
 */

export type P2 = readonly [number, number];

/** Hand-placed control points, south (start) to the parking below the fort (end). */
export const RIDE_POINTS: readonly P2[] = [
  [70, -660],
  [78, -575],
  [30, -490],
  [-45, -435],
  [-112, -350],
  [-118, -260],
  [-104, -175],
  [-102, -112],
  [-96, -72],
  [-80, -46],
];

/** Where the floating road strip hands over to the island (the strip stops a little inside it). */
export const STRIP_END_Y = -104;

/** Ride length on screen (ms) before the camera settles on the island. */
export const RIDE_MS = 9000;
/** Camera ease from the parked jeep to the island view (ms). */
export const SETTLE_MS = 1400;
/** The camera looks this far ahead of the jeep (m), so the road ahead is in view. */
export const LOOK_AHEAD = 14;

/** Chaikin corner cutting, endpoints kept. Each pass doubles the points and rounds the corners. */
export function smoothPath(pts: readonly P2[], passes = 3): P2[] {
  let cur = pts.map((p) => [p[0], p[1]] as P2);
  for (let k = 0; k < passes; k++) {
    if (cur.length < 3) break;
    const out: P2[] = [cur[0]];
    for (let i = 0; i < cur.length - 1; i++) {
      const [ax, ay] = cur[i];
      const [bx, by] = cur[i + 1];
      out.push([0.75 * ax + 0.25 * bx, 0.75 * ay + 0.25 * by], [0.25 * ax + 0.75 * bx, 0.25 * ay + 0.75 * by]);
    }
    out.push(cur[cur.length - 1]);
    cur = out;
  }
  return cur;
}

export interface PathSample {
  x: number;
  y: number;
  /** Direction of travel, radians CCW from +x (east), data coords. */
  heading: number;
  /** Distance along the path, metres. */
  s: number;
}

/** A polyline sampled by arc length. */
export class RidePath {
  readonly pts: P2[];
  /** Cumulative length at each point. */
  readonly cum: number[];
  readonly length: number;

  constructor(points: readonly P2[] = RIDE_POINTS, passes = 3) {
    this.pts = smoothPath(points, passes);
    this.cum = [0];
    for (let i = 1; i < this.pts.length; i++) {
      const [ax, ay] = this.pts[i - 1];
      const [bx, by] = this.pts[i];
      this.cum.push(this.cum[i - 1] + Math.hypot(bx - ax, by - ay));
    }
    this.length = this.cum[this.cum.length - 1];
  }

  /** Point at distance `s` (clamped to the path). */
  at(s: number): PathSample {
    const d = Math.min(this.length, Math.max(0, s));
    // Binary search for the segment that holds d.
    let lo = 0;
    let hi = this.cum.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (this.cum[mid] <= d) lo = mid;
      else hi = mid;
    }
    const [ax, ay] = this.pts[lo];
    const [bx, by] = this.pts[hi];
    const seg = this.cum[hi] - this.cum[lo] || 1;
    const k = (d - this.cum[lo]) / seg;
    return { x: ax + (bx - ax) * k, y: ay + (by - ay) * k, heading: Math.atan2(by - ay, bx - ax), s: d };
  }

  /** Point at fraction t (0..1) of the length. */
  sample(t: number): PathSample {
    return this.at(Math.min(1, Math.max(0, t)) * this.length);
  }

  /** Shortest distance from (x, y) to the path. */
  distance(x: number, y: number): number {
    let best = Infinity;
    for (let i = 1; i < this.pts.length; i++) {
      const [ax, ay] = this.pts[i - 1];
      const [bx, by] = this.pts[i];
      const dx = bx - ax;
      const dy = by - ay;
      const l2 = dx * dx + dy * dy || 1;
      const k = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / l2));
      best = Math.min(best, Math.hypot(x - ax - dx * k, y - ay - dy * k));
    }
    return best;
  }
}

/** Smooth start and stop: the jeep pulls away and brakes into the parking. */
export function rideEase(k: number): number {
  const t = Math.min(1, Math.max(0, k));
  return t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
}

export interface RideFrame {
  jeep: PathSample;
  /** Camera target, data coords. */
  camera: { x: number; y: number };
}

/**
 * The ride at time fraction `k` (0..1 of RIDE_MS): where the jeep is and where the camera looks.
 * The camera leads the jeep along the road; the lead shrinks to zero as the jeep parks.
 */
export function rideFrame(path: RidePath, k: number): RideFrame {
  const e = rideEase(k);
  const jeep = path.sample(e);
  const lead = LOOK_AHEAD * Math.min(1, (1 - e) * 6);
  const ahead = path.at(jeep.s + lead);
  return { jeep, camera: { x: ahead.x, y: ahead.y } };
}
