import { BufferGeometry, Float32BufferAttribute, LatheGeometry, Matrix4, Vector2, Vector3 } from 'three';
import { JAIPUR } from '../core/clock';
import type { PaletteKey } from '../render/palette';
import { at, Batch } from '../world/instancing';
import { placementMatrix, type LandmarkDef, type LandmarkPlacement } from './registry';
import { unitBox, unitCylinder, unitFinial, unitHemisphere } from './shapes';

/*
 * Jantar Mantar (1734): Sawai Jai Singh II's open-air observatory, an instrument field of
 * plastered masonry and marble scales between the City Palace and Tripolia Bazaar.
 *
 * Positions come from OSM (man_made=observatory nodes and ways, converted to local metres with
 * the same UTM 43N transform as build_slice.py): Vrihat Samrat Yantra (way/102878289), the 12
 * Rashivalaya nodes, Jai Prakash, Kapali, Chakra, Ram Yantra, Nadivalaya, Dhruva Darshak
 * Pattika, Kranti Vritta, Dakshinottara Bhitti, observer's room. Sizes are from published
 * dimensions where known (Vrihat Samrat: 22.6 m gnomon, ~15 m quadrants; Jai Prakash 5.4 m bowls).
 *
 * The instruments are aligned to the SCENE's north (local data +y), which is what the live sun
 * (src/sky) uses, so every gnomon is a working sundial under the day cycle. (UTM grid north is
 * 0.37 deg east of true north here; the sun model ignores that too, so they agree.) The compound
 * wall follows the reserved plot ring, which follows the city grid (~ -12 deg).
 *
 * The builder works in a "true" frame (three.js axes: x east, y up, z south; origin at the
 * anchor) and turns the result back by the placement's rotation, so `facingDeg` doesn't matter.
 * Everything is boxes, cylinders and two module-level shapes below (wedge, bowl): 2 extra pools.
 */

// ---------------------------------------------------------------------------------------------
// Shared module-level geometries (each one = one city pool = one draw call + shadow pass)
// ---------------------------------------------------------------------------------------------

/**
 * Unit right-triangle prism (gnomons): x -0.5..0.5 across, y -0.5..0.5, z -0.5..0.5.
 * The vertical face is at z = -0.5 (the high end), the slope runs from (y -0.5, z +0.5) up to
 * (y +0.5, z -0.5). Flat-shaded (non-indexed).
 */
export const unitWedge = (() => {
  const A = [-0.5, -0.5, 0.5], B = [0.5, -0.5, 0.5], C = [-0.5, -0.5, -0.5], D = [0.5, -0.5, -0.5];
  const E = [-0.5, 0.5, -0.5], F = [0.5, 0.5, -0.5];
  // prettier-ignore
  const tris = [A, C, D, A, D, B, C, E, F, C, F, D, A, B, F, A, F, E, A, E, C, B, D, F];
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(tris.flat(), 3));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
})();

/**
 * Unit sunken bowl (Jai Prakash, Kapali): 1 m across, rim top at y = 0, outer wall down to
 * y = -0.5, hemispherical inside down to y = -0.45 (faces point into the bowl).
 */
export const unitBowl = (() => {
  const pts = [new Vector2(0.5, -0.5), new Vector2(0.5, 0), new Vector2(0.45, 0)];
  const n = 6;
  for (let i = 1; i <= n; i++) {
    const t = (i / n) * (Math.PI / 2);
    pts.push(new Vector2(Math.max(0.0001, 0.45 * Math.cos(t)), -0.45 * Math.sin(t)));
  }
  return new LatheGeometry(pts, 16);
})();

// ---------------------------------------------------------------------------------------------
// Layout (data coords: x east, y north, metres; local origin Badi Chaupar)
// ---------------------------------------------------------------------------------------------

const RASHI = [
  ['Aries', 0, -230.2, 207.5],
  ['Taurus', 30, -228.7, 197.9],
  ['Gemini', 60, -221.8, 194.3],
  ['Cancer', 90, -237.4, 195.8],
  ['Leo', 120, -254.0, 203.3],
  ['Virgo', 150, -246.3, 197.4],
  ['Libra', 180, -244.7, 208.1],
  ['Scorpio', 210, -244.7, 215.5],
  ['Sagittarius', 240, -252.9, 214.2],
  ['Capricorn', 270, -237.7, 214.6],
  ['Aquarius', 300, -221.9, 204.4],
  ['Pisces', 330, -229.9, 216.7],
] as const;

export const JM = {
  /** Gnomon angle = latitude (the gnomon edge is parallel to the Earth's axis). */
  latDeg: JAIPUR.lat,
  /** Obliquity of the ecliptic (Rashivalaya gnomons point at the ecliptic pole). */
  obliquityDeg: 23.44,
  /** Vrihat Samrat Yantra: the giant sundial (OSM area 41 x 44 m). L = horizontal gnomon length. */
  vrihat: { at: [-182, 209.4], L: 44.5, W: 4.4, R: 15.5, Wq: 4, th: 0.9, platformH: 0.8, platform: [41, 46], segs: 18, stairs: true },
  /** Laghu Samrat Yantra: the small sundial near the entrance. */
  laghu: { at: [-241, 267], L: 10, W: 1.4, R: 3.6, Wq: 1.3, th: 0.4, platformH: 0.5, platform: [11, 13], segs: 8, stairs: true },
  /** One Rashivalaya instrument (12 of them, one per zodiac sign). */
  rashi: { L: 4.6, W: 0.8, R: 1.6, Wq: 0.9, th: 0.3, platformH: 0.4, platform: [5.2, 6], segs: 6, stairs: false },
  rashis: RASHI.map(([sign, lonDeg, x, y]) => ({ sign, lonDeg, at: [x, y] as [number, number] })),
  jaiPrakash: { at: [[-237.4, 241.0], [-237.4, 232.0]], d: 5.4, rim: 1.5 },
  kapali: { at: [[-261.0, 237.8], [-268.8, 237.8]], d: 3.2, rim: 1.2 },
  chakra: { at: [[-264.9, 241.6], [-264.9, 234.0]], r: 1.3 },
  ram: { at: [[-277.2, 228.7], [-301.1, 228.9]], r: 4.2, h: 4.2, pillars: 12 },
  digamsa: { at: [-287.0, 237.1], r1: 2.0, r2: 3.3 },
  kranti: { at: [-286.7, 254.2] },
  dhruva: { at: [-256.0, 262.0], L: 9, W: 0.8 },
  nadivalaya: { at: [-237.1, 257.4] },
  bhitti: { at: [-185.0, 282.0], L: 6, h: 4.6 },
  observer: { at: [-225.5, 258.0], w: 5, d: 4 },
  /** Compound wall along the plot ring; gaps at the OSM entrance and exit. */
  wall: { h: 2.4, th: 0.6, inset: 0.6, gates: [[-231.5, 289.0], [-270.0, 280.0]], gateW: 5 },
} as const;

const D2R = Math.PI / 180;

/**
 * Where a Rashivalaya gnomon points: the ecliptic pole at the moment the first point of its
 * sign (ecliptic longitude `lonDeg`) crosses the meridian. Azimuth clockwise from north.
 */
export function eclipticPoleAt(lonDeg: number, latDeg = JM.latDeg, eps = JM.obliquityDeg): { azDeg: number; altDeg: number } {
  const lam = lonDeg * D2R;
  const ra = Math.atan2(Math.sin(lam) * Math.cos(eps * D2R), Math.cos(lam)); // RA of the sign's first point = LST
  const H = ra - (3 * Math.PI) / 2; // hour angle of the north ecliptic pole (RA 18h)
  const dec = (90 - eps) * D2R;
  const phi = latDeg * D2R;
  const e = -Math.cos(dec) * Math.sin(H);
  const n = Math.sin(dec) * Math.cos(phi) - Math.cos(dec) * Math.cos(H) * Math.sin(phi);
  const u = Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H);
  return { azDeg: ((Math.atan2(e, n) / D2R) % 360 + 360) % 360, altDeg: Math.asin(u) / D2R };
}

// ---------------------------------------------------------------------------------------------
// Matrix helpers (matrices are per instance; geometry is always shared)
// ---------------------------------------------------------------------------------------------

const _c = new Vector3();
/** Box/shape with its local axes X, Y, Z (orthonormal) scaled by sx, sy, sz at `pos`. Keeps det > 0. */
function basis(pos: Vector3, X: Vector3, Y: Vector3, Z: Vector3, sx: number, sy: number, sz: number): Matrix4 {
  const flip = _c.crossVectors(X, Y).dot(Z) < 0 ? -1 : 1;
  const m = new Matrix4().makeBasis(X.clone().multiplyScalar(sx), Y.clone().multiplyScalar(sy), Z.clone().multiplyScalar(sz * flip));
  return m.setPosition(pos);
}

/** Rotation about +y by `rad` with a translation. */
function yaw(x: number, y: number, z: number, rad: number): Matrix4 {
  return new Matrix4().makeRotationY(rad).setPosition(x, y, z);
}

type Parts = Record<
  'paving' | 'plaster' | 'plasterShade' | 'marble' | 'scale' | 'metal' | 'gnomon' | 'bowl' | 'cyl' | 'cylMarble' | 'dome' | 'finial' | 'marks',
  Batch
>;

function newParts(): Parts {
  const B = (n: string, g: BufferGeometry, c: PaletteKey, shadow = true) => new Batch(`jm:${n}`, g, c, shadow);
  return {
    paving: B('paving', unitBox, 'jmPaving'),
    plaster: B('plaster', unitBox, 'jmPlaster'),
    plasterShade: B('plasterShade', unitBox, 'jmPlasterShade'),
    marble: B('marble', unitBox, 'jmMarble'),
    scale: B('scale', unitBox, 'jmScale'),
    metal: B('metal', unitBox, 'jmMetal'),
    gnomon: B('gnomon', unitWedge, 'jmPlaster'),
    bowl: B('bowl', unitBowl, 'jmMarble'),
    cyl: B('cyl', unitCylinder, 'jmPlaster'),
    cylMarble: B('cylMarble', unitCylinder, 'jmMarble'),
    dome: B('dome', unitHemisphere, 'jmPlaster'),
    finial: B('finial', unitFinial, 'jmPlasterShade'),
    marks: B('marks', unitBox, 'jmScale', false),
  };
}

/** Adds instances in an instrument frame F (instrument-local -> true frame). */
const put = (b: Batch, F: Matrix4, m: Matrix4) => b.add(F.clone().multiply(m));

/**
 * Instrument frame: origin at data point (x, y), turned so local -z points at azimuth `azDeg`
 * (clockwise from north), local +x to its right (east for a north-pointing gnomon), y up.
 */
function frameAt(o: [number, number], azDeg = 0): Matrix4 {
  return yaw(o[0], 0, o[1], -azDeg * D2R);
}

// ---------------------------------------------------------------------------------------------
// Instruments
// ---------------------------------------------------------------------------------------------

export interface SamratSpec {
  L: number;
  W: number;
  R: number;
  Wq: number;
  th: number;
  platformH: number;
  platform: readonly [number, number];
  segs: number;
  stairs: boolean;
}

export interface SamratLayout {
  /** Height of the gnomon edge's low (south) end. */
  foot: number;
  /** Gnomon rise. */
  H: number;
  /** Quadrant centre on the gnomon edge: height and z (instrument frame). */
  hc: number;
  zc: number;
}

/** Pure: where the gnomon edge and the quadrant centres go for a gnomon tilted `altDeg`. */
export function layoutSamrat(s: SamratSpec, altDeg: number): SamratLayout {
  const a = altDeg * D2R;
  const H = s.L * Math.tan(a);
  // The quadrants hang R*cos(a) below their centre on the edge; centre them 60% of the way up the
  // edge, raising the whole gnomon on a block where the gnomon is too flat for that (Rashivalayas).
  const need = 0.3 + s.R * Math.cos(a);
  const foot = Math.max(s.platformH, s.platformH + need - 0.6 * H);
  const hc = s.platformH + need;
  const zc = s.L / 2 - (hc - foot) / Math.tan(a);
  return { foot, H, hc, zc };
}

/**
 * A Samrat-type sundial in frame F: the gnomon edge rises along local -z at `altDeg`, the two
 * quadrant scales lie in the plane perpendicular to it (the equatorial plane), one each side.
 */
function samrat(p: Parts, F: Matrix4, s: SamratSpec, altDeg: number, chhatri: boolean): void {
  const a = altDeg * D2R;
  const { foot, H, hc, zc } = layoutSamrat(s, altDeg);
  const { L, W } = s;
  // Platform and the block the gnomon stands on.
  put(p.paving, F, at(0, s.platformH / 2, -s.R * Math.sin(a) * 0.3, s.platform[0], s.platformH, s.platform[1]));
  if (foot > s.platformH + 0.01) put(p.plasterShade, F, at(0, foot / 2, 0, W, foot, L));

  // Gnomon: parapet walls each side with stairs between, or one solid wedge.
  const gy = foot + H / 2;
  if (s.stairs) {
    const pw = Math.min(0.8, W * 0.25);
    for (const sx of [-1, 1]) put(p.gnomon, F, at(sx * (W / 2 - pw / 2), gy, 0, pw, H, L));
    const sw = W - 2 * pw;
    const n = Math.max(4, Math.round(H / 0.55));
    const run = L / n;
    for (let i = 0; i < n; i++) {
      const top = foot + ((i + 1) * H) / n - Math.min(0.7, (H / n) * 1.2);
      if (top <= foot) continue;
      put(p.plasterShade, F, at(0, top / 2, L / 2 - (i + 0.5) * run, sw, top, run + 0.01));
    }
    // Marble coping along each parapet's slope: the shadow-casting edges.
    const edge = new Vector3(0, Math.sin(a), -Math.cos(a));
    const up = new Vector3(0, Math.cos(a), Math.sin(a));
    const east = new Vector3(1, 0, 0);
    for (const sx of [-1, 1]) {
      const c = new Vector3(sx * (W / 2 - pw / 2), gy, 0).addScaledVector(up, 0.05);
      put(p.marble, F, basis(c, east, up, edge, pw + 0.04, 0.1, Math.hypot(L, H)));
    }
  } else {
    put(p.gnomon, F, at(0, gy, 0, W, H, L));
  }

  // Quadrants: arcs of radius R centred on each side edge of the gnomon at (±W/2, hc, zc).
  const d = new Vector3(0, Math.sin(a), -Math.cos(a)); // edge direction (towards the pole)
  const n0 = new Vector3(0, -Math.cos(a), -Math.sin(a)); // "noon": straight down the equatorial plane
  const dth = Math.PI / 2 / s.segs;
  const chord = 2 * s.R * Math.sin(dth / 2) * 1.08;
  for (const side of [-1, 1]) {
    const v = new Vector3(side, 0, 0);
    const C = new Vector3((side * W) / 2, hc, zc);
    for (let i = 0; i < s.segs; i++) {
      const th = (i + 0.5) * dth;
      const r = v.clone().multiplyScalar(Math.cos(th)).addScaledVector(n0, Math.sin(th)); // outward radial
      const t = v.clone().multiplyScalar(-Math.sin(th)).addScaledVector(n0, Math.cos(th)); // tangent
      const P = C.clone().addScaledVector(r, s.R);
      const centre = P.clone().addScaledVector(r, s.th / 2);
      put(p.marble, F, basis(centre, t, r.clone().negate(), d, chord, s.th, s.Wq));
      // Solid masonry from the ground up to the underside of the band.
      const hx = Math.abs(t.x) * chord + Math.abs(r.x) * s.th;
      const hy = Math.abs(t.y) * chord + Math.abs(r.y) * s.th + Math.abs(d.y) * s.Wq;
      const hz = Math.abs(t.z) * chord + Math.abs(r.z) * s.th + Math.abs(d.z) * s.Wq;
      const bottom = centre.y - hy / 2;
      if (bottom > 0.05) put(p.plaster, F, at(centre.x + side * 0.05, bottom / 2, centre.z, hx + 0.1, bottom, hz));
    }
    // Hour lines across the band (every hour = 15 deg of hour angle).
    if (s.segs >= 8) {
      for (let k = 1; k < 6; k++) {
        const th = k * 15 * D2R;
        const r = v.clone().multiplyScalar(Math.cos(th)).addScaledVector(n0, Math.sin(th));
        const t = v.clone().multiplyScalar(-Math.sin(th)).addScaledVector(n0, Math.cos(th));
        const P = C.clone().addScaledVector(r, s.R - 0.02);
        put(p.marks, F, basis(P, t, r.clone().negate(), d, 0.14, 0.06, s.Wq * 0.96));
      }
    }
  }

  if (chhatri) {
    // Flat landing and a small domed pavilion on top of the gnomon's high end.
    const top = foot + H;
    const z0 = -L / 2 + 1.8;
    put(p.plaster, F, at(0, top / 2 + foot / 2, z0, W, top - foot, 3.6));
    const ph = 2.4;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) put(p.plaster, F, at(sx * (W / 2 - 0.3), top + ph / 2, z0 + sz * 1.4, 0.4, ph, 0.4));
    put(p.plasterShade, F, at(0, top + ph + 0.15, z0, W + 0.4, 0.3, 3.8));
    put(p.dome, F, at(0, top + ph + 0.3 + 0.7, z0, W * 0.85, 2.8, 3.2));
    put(p.finial, F, at(0, top + ph + 0.3 + 1.4 + 0.5, z0, 0.35, 1, 0.35));
  }
}

/** n boxes around a ring (tangential), centre (cx, cz) of frame F, from y0 up h. */
function ring(b: Batch, F: Matrix4, cx: number, cz: number, y0: number, r: number, n: number, frac: number, h: number, th: number, phase = 0): void {
  const w = 2 * r * Math.sin(Math.PI / n) * frac;
  for (let i = 0; i < n; i++) {
    const ang = phase + (i * 2 * Math.PI) / n;
    const m = yaw(cx + r * Math.cos(ang), y0 + h / 2, cz + r * Math.sin(ang), Math.PI / 2 - ang).multiply(new Matrix4().makeScale(w, h, th));
    put(b, F, m);
  }
}

function ramYantra(p: Parts, F: Matrix4): void {
  const { r, h, pillars: n } = JM.ram;
  // 12 pillars with two tiers of openings between them, a central pillar, raised scale sectors.
  ring(p.plaster, F, 0, 0, 0, r, n, 0.5, h, 0.7);
  ring(p.plasterShade, F, 0, 0, h * 0.5 - 0.2, r, n, 0.55, 0.4, 0.6, Math.PI / n);
  ring(p.plasterShade, F, 0, 0, h - 0.45, r, n, 0.55, 0.45, 0.6, Math.PI / n);
  ring(p.plaster, F, 0, 0, h, r, n * 2, 1.05, 0.2, 0.9);
  for (let i = 0; i < n; i++) {
    const ang = ((i + 0.5) * 2 * Math.PI) / n;
    const rm = (r - 0.6) / 2 + 0.4;
    put(p.marble, F, yaw(rm * Math.cos(ang), 0.45, rm * Math.sin(ang), -ang).multiply(new Matrix4().makeScale(r - 0.9, 0.9, 1.0)));
  }
  put(p.cyl, F, at(0, h / 2, 0, 0.8, h, 0.8));
}

function bowl(p: Parts, F: Matrix4, d: number, rim: number): void {
  // Rim top at `rim`; the bowl is squashed so its bottom stays above ground (y = 0).
  const sy = (rim + 0.05) / 0.5;
  put(p.bowl, F, at(0, rim, 0, d, sy, d));
  // Plastered drum around the marble bowl, so it reads as a basin and not a white drum.
  ring(p.plaster, F, 0, 0, 0, d / 2 + 0.25, 16, 1.08, rim + 0.04, 0.5);
  // Cross-wires: their shadow on the bowl marks the sun's position.
  put(p.metal, F, at(0, rim + 0.05, 0, d, 0.06, 0.06));
  put(p.metal, F, at(0, rim + 0.05, 0, 0.06, 0.06, d));
}

function chakra(p: Parts, F: Matrix4, turnDeg: number): void {
  const a = JM.latDeg * D2R;
  const r = JM.chakra.r;
  const d = new Vector3(0, Math.sin(a), -Math.cos(a)); // polar axis
  const n0 = new Vector3(0, -Math.cos(a), -Math.sin(a));
  const east = new Vector3(1, 0, 0);
  const t0 = turnDeg * D2R;
  const q = n0.clone().multiplyScalar(Math.cos(t0)).addScaledVector(east, Math.sin(t0)); // ring plane = (d, q)
  const normal = new Vector3().crossVectors(d, q).normalize();
  const C = new Vector3(0, r + 1.1, 0);
  const segs = 16;
  const chord = 2 * r * Math.sin(Math.PI / segs) * 1.1;
  for (let i = 0; i < segs; i++) {
    const psi = ((i + 0.5) * 2 * Math.PI) / segs;
    const rad = d.clone().multiplyScalar(Math.cos(psi)).addScaledVector(q, Math.sin(psi));
    const tan = d.clone().multiplyScalar(-Math.sin(psi)).addScaledVector(q, Math.cos(psi));
    put(p.metal, F, basis(C.clone().addScaledVector(rad, r), tan, rad, normal, chord, 0.12, 0.12));
  }
  // Polar axle and its two piers (north pier taller).
  put(p.metal, F, basis(C, east, n0.clone().negate(), d, 0.1, 0.1, 2 * r + 1.2));
  const ends = [C.clone().addScaledVector(d, r + 0.6), C.clone().addScaledVector(d, -(r + 0.6))];
  for (const e of ends) put(p.plaster, F, at(e.x, e.y / 2, e.z, 0.6, e.y, 0.6));
}

function digamsa(p: Parts, F: Matrix4): void {
  const { r1, r2 } = JM.digamsa;
  put(p.cyl, F, at(0, 1.3, 0, 0.9, 2.6, 0.9));
  ring(p.plaster, F, 0, 0, 0, r1, 16, 1.06, 2.6, 0.4);
  ring(p.plasterShade, F, 0, 0, 0, r2, 24, 1.06, 1.3, 0.5);
  ring(p.marble, F, 0, 0, 1.3, r2, 24, 1.06, 0.08, 0.55);
  ring(p.marble, F, 0, 0, 2.6, r1, 16, 1.06, 0.08, 0.45);
}

/** Dial in the equatorial plane at height y (Nadivalaya, Kranti Vritta). */
function equatorialDial(p: Parts, F: Matrix4, y: number, size: number, tiltDeg = 0): void {
  const a = (JM.latDeg + tiltDeg) * D2R;
  const d = new Vector3(0, Math.sin(a), -Math.cos(a));
  const n0 = new Vector3(0, -Math.cos(a), -Math.sin(a));
  const east = new Vector3(1, 0, 0);
  const C = new Vector3(0, y, 0);
  put(p.plaster, F, basis(C, east, n0, d, size, size, 0.9));
  for (const s of [-1, 1]) put(p.cylMarble, F, basis(C.clone().addScaledVector(d, s * 0.47), east, d, n0, size * 0.92, 0.06, size * 0.92));
  put(p.metal, F, basis(C, east, n0, d, 0.08, 0.08, 1.6)); // pin along the polar axis
}

function compoundWall(p: Parts, ring0: number[][], toTrue: (q: readonly number[]) => [number, number]): void {
  const W = JM.wall;
  const pts = ring0.map(toTrue);
  if (pts.length > 1 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]) pts.pop();
  // Signed area in the true frame (x east, z south) tells which side is inside.
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, z1] = pts[i];
    const [x2, z2] = pts[(i + 1) % pts.length];
    area += x1 * z2 - x2 * z1;
  }
  const gates = W.gates.map(toTrue);
  const I = new Matrix4();
  for (let i = 0; i < pts.length; i++) {
    const [x1, z1] = pts[i];
    const [x2, z2] = pts[(i + 1) % pts.length];
    const len = Math.hypot(x2 - x1, z2 - z1);
    if (len < 0.5) continue;
    const ux = (x2 - x1) / len;
    const uz = (z2 - z1) / len;
    // Inward normal: left of the edge for a positive (x, z) area, right otherwise.
    const s = area > 0 ? 1 : -1;
    const nx = s * -uz;
    const nz = s * ux;
    // Gaps where a gate lies near this edge.
    const cuts: [number, number][] = [];
    for (const [gx, gz] of gates) {
      const tt = (gx - x1) * ux + (gz - z1) * uz;
      const dist = Math.abs((gx - x1) * -uz + (gz - z1) * ux);
      if (tt > 0 && tt < len && dist < 9) cuts.push([tt - W.gateW / 2, tt + W.gateW / 2]);
    }
    const spans: [number, number][] = [];
    let s0 = -W.th / 2;
    for (const [c0, c1] of cuts.sort((a, b) => a[0] - b[0])) {
      if (c0 > s0) spans.push([s0, c0]);
      s0 = Math.max(s0, c1);
    }
    if (len + W.th / 2 > s0) spans.push([s0, len + W.th / 2]);
    const rot = Math.atan2(-uz, ux);
    for (const [a0, a1] of spans) {
      const mid = (a0 + a1) / 2;
      const cx = x1 + ux * mid + nx * W.inset;
      const cz = z1 + uz * mid + nz * W.inset;
      put(p.plasterShade, I, yaw(cx, W.h / 2, cz, rot).multiply(new Matrix4().makeScale(a1 - a0, W.h, W.th)));
      put(p.plaster, I, yaw(cx, W.h + 0.08, cz, rot).multiply(new Matrix4().makeScale(a1 - a0, 0.16, W.th + 0.2)));
    }
    for (const [c0, c1] of cuts) {
      for (const e of [c0, c1]) {
        const cx = x1 + ux * e + nx * W.inset;
        const cz = z1 + uz * e + nz * W.inset;
        put(p.plaster, I, yaw(cx, (W.h + 0.8) / 2, cz, rot).multiply(new Matrix4().makeScale(1.0, W.h + 0.8, 1.0)));
        put(p.finial, I, at(cx, W.h + 0.8 + 0.4, cz, 0.5, 0.8, 0.5));
      }
    }
  }
}

/** All parts in the landmark's local frame (see registry.ts) for a placement. */
export function jantarMantarParts(pl: Pick<LandmarkPlacement, 'anchor' | 'facingDeg' | 'reserved'>): Batch[] {
  const [ax, ay] = pl.anchor ?? [0, 0];
  /** Data coords -> true frame (three axes, origin at the anchor). */
  const T = (q: readonly number[]): [number, number] => [q[0] - ax, -(q[1] - ay)];
  const p = newParts();
  const lat = JM.latDeg;

  samrat(p, frameAt(T(JM.vrihat.at)), JM.vrihat, lat, true);
  samrat(p, frameAt(T(JM.laghu.at)), JM.laghu, lat, false);
  for (const r of JM.rashis) {
    const pole = eclipticPoleAt(r.lonDeg);
    samrat(p, frameAt(T(r.at), pole.azDeg), JM.rashi, pole.altDeg, false);
  }
  for (const o of JM.jaiPrakash.at) bowl(p, frameAt(T(o)), JM.jaiPrakash.d, JM.jaiPrakash.rim);
  for (const o of JM.kapali.at) bowl(p, frameAt(T(o)), JM.kapali.d, JM.kapali.rim);
  JM.chakra.at.forEach((o, i) => chakra(p, frameAt(T(o)), i ? 50 : 0));
  for (const o of JM.ram.at) ramYantra(p, frameAt(T(o)));
  digamsa(p, frameAt(T(JM.digamsa.at)));

  // Nadivalaya: a block carrying two dials in the equatorial plane (north and south faces).
  const Fn = frameAt(T(JM.nadivalaya.at));
  put(p.plasterShade, Fn, at(0, 0.6, 0, 3.6, 1.2, 2.2));
  equatorialDial(p, Fn, 2.6, 3.0);
  // Kranti Vritta: a dial on a pier, tilted towards the ecliptic.
  const Fk = frameAt(T(JM.kranti.at));
  put(p.plasterShade, Fk, at(0, 1.0, 0, 1.4, 2.0, 1.4));
  equatorialDial(p, Fk, 2.9, 2.4, JM.obliquityDeg);
  // Dhruva Darshak Pattika: a slender wall sloping up at the latitude, pointing at the pole star.
  const { L: dl, W: dw } = JM.dhruva;
  const Fd = frameAt(T(JM.dhruva.at));
  put(p.gnomon, Fd, at(0, 0.2 + (dl * Math.tan(lat * D2R)) / 2, 0, dw, dl * Math.tan(lat * D2R), dl));
  put(p.plasterShade, Fd, at(0, 0.1, 0, dw + 0.4, 0.2, dl + 0.4));
  // Dakshinottara Bhitti: the meridian wall, steps at both ends, marble coping.
  const { L: bl, h: bh } = JM.bhitti;
  const Fb = frameAt(T(JM.bhitti.at));
  put(p.plaster, Fb, at(0, bh / 2, 0, 1.0, bh, bl));
  put(p.marble, Fb, at(0, bh + 0.06, 0, 1.2, 0.12, bl));
  for (const s of [-1, 1]) for (let k = 0; k < 5; k++) put(p.plasterShade, Fb, at(0, ((k + 1) * bh) / 12, s * (bl / 2 + 2.2 - k * 0.45), 1.0, ((k + 1) * bh) / 6, 0.45));
  // Observer's room: a small flat-roofed pavilion with a chhatri dome.
  const { w: ow, d: od } = JM.observer;
  const Fo = frameAt(T(JM.observer.at));
  put(p.plaster, Fo, at(0, 1.8, 0, ow, 3.6, od));
  put(p.plasterShade, Fo, at(0, 3.75, 0, ow + 0.4, 0.3, od + 0.4));
  put(p.scale, Fo, at(0, 1.2, od / 2 + 0.01, 1.2, 2.2, 0.05));
  put(p.dome, Fo, at(0, 4.5, 0, 2.2, 2.0, 2.2));

  const reserved = pl.reserved?.[0];
  if (reserved && reserved.length > 2) compoundWall(p, reserved, T);

  // Back from the true frame to the landmark's local frame (undo the placement rotation).
  const undo = placementMatrix({ anchor: [0, 0], facingDeg: pl.facingDeg }).invert();
  const out = Object.values(p);
  for (const b of out) for (const m of b.matrices) m.premultiply(undo);
  return out;
}

export interface JantarMantarPlacement extends LandmarkPlacement {
  anchor: [number, number];
}

export const jantarMantar: LandmarkDef<JantarMantarPlacement> = {
  id: 'jantarMantar',
  build: (pl) => ({ batches: jantarMantarParts(pl) }),
};
