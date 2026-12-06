import { Matrix4, Quaternion, Vector3 } from 'three';
import type { PaletteKey } from '../render/palette';
import { Batch } from '../world/instancing';
import { placementMatrix, type LandmarkDef, type LandmarkPlacement } from './registry';
import { unitArch, unitBox, unitCylinder, unitDome, unitFinial, unitHemisphere } from './shapes';

/*
 * City Palace (1727-): a ring of courtyards inside the walled city.
 *
 *   Mubarak Mahal courtyard (south): the ivory 2-storey Mubarak Mahal on a terrace, inside a
 *     pink 2-storey ring with Virendra Pol (east) and Rajendra Pol (north, marble elephants).
 *   Sarvato Bhadra courtyard (north of Rajendra Pol): the open pink Diwan-i-Khas hall.
 *   Diwan-i-Aam (east of it): the hall of public audience, arcaded on its long sides.
 *   Pritam Niwas Chowk (west of it): the four painted season gates (Peacock, Lotus, Leheriya, Rose).
 *   Chandra Mahal (north): seven stepped storeys, pale cream, Mukut Mandir's curved roof and
 *     the five-colour flag on top.
 *   Zenana wings (west): plain 2-storey ochre blocks from their OSM footprints.
 *
 * Everything is authored in a PALACE FRAME that follows the palace's own grid, which is
 * rotated -12.6 deg from east (OSM footprints come out axis-aligned in it):
 *   u = metres along the grid towards ~east, v = metres along the grid towards ~north,
 *   origin = data point PALACE.origin (just south of Rajendra Pol).
 * Footprints are OSM ways (way ids in comments), cleaned to rectilinear polygons.
 * In three.js the palace frame is (x = u, y = up, z = -v); build() maps it onto the
 * registry's local frame, so the data anchor/facing can change without moving anything.
 *
 * Only shared module-level geometries (unit box/arch/dome/hemisphere/finial/cylinder).
 * Change constants, not code.
 */

type UV = [number, number];
/** u0, u1, v0, v1 */
export type Rect = [number, number, number, number];

interface Wing {
  id: string;
  poly: UV[];
  storeys: number;
  colour: PaletteKey;
  /** Ground floor as a tall arcade instead of windows. */
  arcade?: boolean;
}

const rect = (u0: number, u1: number, v0: number, v1: number): UV[] => [
  [u0, v0],
  [u1, v0],
  [u1, v1],
  [u0, v1],
];

export const PALACE = {
  /** Palace-frame origin in data coords (x east, y north), local metres. */
  origin: [-300, 380] as UV,
  /** Palace grid direction (u axis), degrees CCW from east. */
  gridDeg: -12.6,
  plinthH: 0.6,
  storeyH: 4.2,
  /** Opening (window) along a wall: width, height, sill above the storey floor, spacing. */
  window: { w: 1.1, h: 1.7, sill: 1.0, every: 3.2 },
  arcade: { w: 2.2, h: 2.4, sill: 0.3, every: 3.6 },
  merlonEvery: 1.7,
  /** Small domed kiosks on every outside corner of a wing roof. */
  kioskSize: 1.7,
  kioskInset: 1.1,

  /** Plain courtyard wings (OSM footprints). */
  wings: [
    {
      id: 'mubarakRing', // way/170191933: pink ring round the Mubarak Mahal courtyard
      poly: [
        [-48, 9], [-35, 9], [-35, 14.5], [57.5, 14.5], [57.5, -30.5], [62, -30.5], [62, -38], [57.5, -38],
        [57.5, -80.5], [-19, -80.5], [-19, -85], [-48, -85], [-48, -75.5], [-34.5, -75.5], [-34.5, -70],
        [50, -70], [50, -14.5], [45.5, -14.5], [45.5, 3.5], [-48, 3.5],
      ],
      storeys: 2,
      colour: 'palaceRose',
      arcade: true,
    },
    {
      id: 'westWing', // way/170191932: west side of the Mubarak Mahal courtyard
      poly: [[-48, -81.5], [-48, 3], [-62.5, 3], [-62.5, -3.5], [-65, -3.5], [-65, -81.5]],
      storeys: 2,
      colour: 'palaceRose',
      arcade: true,
    },
    {
      id: 'northWestWing', // way/170191934: south side of Pritam Niwas Chowk
      poly: [[-75.5, 31], [-35, 31], [-35, 9], [-48, 9], [-48, 3], [-69.5, 3], [-69.5, 9], [-75.5, 9]],
      storeys: 3,
      colour: 'palaceCream',
    },
    { id: 'pritamWest', poly: rect(-75.5, -58, 31, 82), storeys: 2, colour: 'palaceCream' },
    { id: 'pritamNorth', poly: rect(-58, -19.5, 65, 82), storeys: 3, colour: 'palaceCream' },
    { id: 'pritamEast', poly: rect(-30.5, -26, 31, 65), storeys: 1, colour: 'palaceCream', arcade: true },
    // Zenana and service wings (OSM way/488400468, way/488423528..537).
    { id: 'z468', poly: [[-124, -92], [-95, -92], [-95, -73.5], [-103, -73.5], [-103, -82.5], [-124, -82.5]], storeys: 2, colour: 'palaceOchre' },
    { id: 'z528', poly: rect(-116.5, -106, 55, 65.5), storeys: 2, colour: 'palaceOchre' },
    { id: 'z529', poly: rect(-128.5, -123, 56, 67), storeys: 2, colour: 'palaceOchre' },
    { id: 'z530', poly: [[-123.5, 33], [-117.5, 33], [-117.5, 44.5], [-104, 44.5], [-104, 54.5], [-123.5, 54.5]], storeys: 2, colour: 'palaceOchre' },
    {
      id: 'z531',
      poly: [[-151, 36.5], [-143, 36.5], [-143, 46], [-131.5, 46], [-131.5, 66.5], [-144.5, 66.5], [-144.5, 73.5], [-151, 73.5]],
      storeys: 2,
      colour: 'palaceOchre',
    },
    {
      id: 'z532',
      poly: [[-121.5, 13.5], [-117.5, 13.5], [-117.5, 27], [-104, 27], [-104, 13.5], [-99.5, 13.5], [-99.5, 30], [-121.5, 30]],
      storeys: 2,
      colour: 'palaceOchre',
    },
    {
      id: 'z533',
      poly: [[-148.5, 18], [-145, 18], [-145, 24], [-129.5, 24], [-129.5, 17], [-125.5, 17], [-125.5, 30.5], [-144, 30.5], [-144, 28.5], [-148.5, 28.5]],
      storeys: 2,
      colour: 'palaceOchre',
    },
    {
      id: 'z534',
      poly: [[-150, -2.5], [-143, -2.5], [-143, 12.5], [-134, 12.5], [-134, -2.5], [-127, -2.5], [-127, 15.5], [-150, 15.5]],
      storeys: 2,
      colour: 'palaceOchre',
    },
    {
      id: 'z535',
      poly: [[-147.5, -18], [-141, -18], [-141, -8], [-132.5, -8], [-132.5, -18], [-126, -18], [-126, -5], [-147.5, -5]],
      storeys: 2,
      colour: 'palaceOchre',
    },
    { id: 'z536', poly: [[-122, -17.5], [-90.5, -17.5], [-90.5, -0.5], [-100.5, -0.5], [-100.5, 4], [-122, 4]], storeys: 2, colour: 'palaceOchre' },
    { id: 'z537', poly: rect(-122.5, -86.5, -36.5, -19), storeys: 2, colour: 'palaceOchre' },
  ] as Wing[],

  /** Paved courtyards: Mubarak Mahal, Sarvato Bhadra, Pritam Niwas Chowk. */
  courts: [
    [-48, 50, -75.5, 3.5],
    [-30.5, 22, 14.5, 81],
    [-58, -30.5, 31, 65],
  ] as Rect[],

  /** Mubarak Mahal (way/170191935): cross plan with a bay on each side, on a terrace. */
  mubarak: {
    poly: [
      [4, -47.5], [4, -44.5], [10, -44.5], [10, -38.2], [13, -38.2], [13, -30.2], [10, -30.2], [10, -23.5],
      [4, -23.5], [4, -20.5], [-5, -20.5], [-5, -23.5], [-11, -23.5], [-11, -30.2], [-14.5, -30.2],
      [-14.5, -38.2], [-11, -38.2], [-11, -44.5], [-5, -44.5], [-5, -47.5],
    ] as UV[],
    terrace: [-22.5, 19.2, -53, -14.8] as Rect, // way/1464081024
    terraceH: 0.45,
    plinthH: 1.0,
    storeyH: 4.6,
  },

  /** Diwan-i-Khas / Sarvato Bhadra (way/455721904): open arcaded hall on a raised floor. */
  diwanIKhas: { rect: [-10.2, 17.2, 36, 64] as Rect, plinthH: 1.3, h: 6.8, bays: 5 },

  /**
   * Diwan-i-Aam / Sabha Niwas (way/520999484): the hall of public audience east of the
   * Sarvato Bhadra court, on a raised plinth, open arcades on its long (north and south) sides,
   * solid end walls, flat roof with a parapet and corner kiosks.
   */
  diwanIAam: {
    rect: [56.2, 85, 26.7, 51.7] as Rect,
    plinthH: 1.2,
    plinthGrow: 1.4,
    /** Arcade: bays along each long side, pier width, arch spring height above the floor. */
    bays: 7,
    pierW: 1.2,
    /** Arch head rise as a share of its width (0.5 = round; taller reads as a cusped/pointed arch). */
    archRise: 0.65,
    springH: 4.4,
    /** Upper wall (spandrels) from the spring to the cornice. */
    h: 7.4,
    /** Dark interior seen through the arcade, set back from the long sides. */
    depth: 2.2,
    endWall: 1.0,
    steps: { w: 7, n: 3, tread: 0.5 },
    kiosk: 2.6,
  },

  /** Chandra Mahal (way/521002319): seven storeys, stepping back, front (south) on the chowk. */
  chandra: {
    rect: [-67, -19.5, 82, 105] as Rect,
    plinthH: 1.0,
    /** Per storey, bottom to top: width (u), depth (v), height. */
    tiers: [
      [47.5, 23, 5.2],
      [47.5, 23, 4.2],
      [47.5, 23, 4.2],
      [41, 19, 4.0],
      [33, 15, 4.0],
      [21, 11, 3.8],
      [12, 8, 3.6],
    ] as [number, number, number][],
    jharokhaEvery: 4.6,
    /** Mukut Mandir's curved bangaldar roof height, and the flag pole. */
    roofH: 3.2,
    poleH: 7,
    poleW: 0.4,
    flagLen: 4.8,
    stripeH: 0.55,
    /** Pachranga, the five-colour Kachwaha flag, top to bottom. */
    flag: ['awningRed', 'awningYellow', 'awningGreen', 'awningBlue', 'limeWhite'] as PaletteKey[],
  },

  /** Courtyard gates: rect, height, which faces have the arch (n/s/e/w). */
  gates: [
    { id: 'rajendraPol', rect: [-7.7, 5, 0.7, 15] as Rect, h: 13.5, faces: 'ns', archW: 4.2, archH: 5.2 },
    { id: 'virendraPol', rect: [57, 63, -39, -29.5] as Rect, h: 12.5, faces: 'ew', archW: 3.6, archH: 4.8 },
  ],
  /** The two marble elephants either side of Rajendra Pol, facing into the Mubarak Mahal court. */
  elephants: [[-10.5, -3.5], [8, -3.5]] as UV[],

  /** Pritam Niwas Chowk season gates on the north wall (v = 65), u positions and colours. */
  seasonGates: [
    { u: -54, colour: 'palaceLeheriya' },
    { u: -47.5, colour: 'palacePeacock' },
    { u: -41, colour: 'palaceLotus' },
    { u: -34.5, colour: 'palaceRoseGate' },
  ] as { u: number; colour: PaletteKey }[],
} as const;

// ---------------------------------------------------------------- pure geometry helpers

/** Signed area (positive = counter-clockwise with u right, v up). */
export function polyArea(poly: UV[]): number {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x0, y0] = poly[i];
    const [x1, y1] = poly[(i + 1) % poly.length];
    a += x0 * y1 - x1 * y0;
  }
  return a / 2;
}

/**
 * Split a rectilinear polygon into rectangles: horizontal slabs between consecutive v values,
 * merged upwards while a slab keeps the same u interval.
 */
export function rectsOf(poly: UV[]): Rect[] {
  const vs = [...new Set(poly.map((p) => p[1]))].sort((a, b) => a - b);
  const done: Rect[] = [];
  let open: Rect[] = [];
  for (let i = 0; i + 1 < vs.length; i++) {
    const vm = (vs[i] + vs[i + 1]) / 2;
    const xs: number[] = [];
    for (let k = 0; k < poly.length; k++) {
      const a = poly[k];
      const b = poly[(k + 1) % poly.length];
      if (a[0] === b[0] && (a[1] - vm) * (b[1] - vm) < 0) xs.push(a[0]);
    }
    xs.sort((a, b) => a - b);
    const next: Rect[] = [];
    for (let j = 0; j + 1 < xs.length; j += 2) {
      const prev = open.find((r) => r[0] === xs[j] && r[1] === xs[j + 1]);
      if (prev) {
        prev[3] = vs[i + 1];
        next.push(prev);
      } else next.push([xs[j], xs[j + 1], vs[i], vs[i + 1]]);
    }
    for (const r of open) if (!next.includes(r)) done.push(r);
    open = next;
  }
  return [...done, ...open];
}

/** A wall edge: start point, unit direction along it, outward normal, length. */
export interface Edge {
  a: UV;
  t: UV;
  n: UV;
  len: number;
}

/** Edges of a polygon with outward normals (either winding). */
export function edgesOf(poly: UV[]): Edge[] {
  const s = Math.sign(polyArea(poly));
  const out: Edge[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 1e-6) continue;
    const t: UV = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    out.push({ a, t, n: [s * t[1], -s * t[0]], len });
  }
  return out;
}

/** Convex (outside) corners of a polygon, moved `inset` metres into it along both walls. */
export function convexCorners(poly: UV[], inset: number): UV[] {
  const s = Math.sign(polyArea(poly));
  const es = edgesOf(poly);
  const out: UV[] = [];
  for (let i = 0; i < es.length; i++) {
    const prev = es[(i + es.length - 1) % es.length];
    const e = es[i];
    if (s * (prev.t[0] * e.t[1] - prev.t[1] * e.t[0]) > 0) {
      out.push([e.a[0] - (prev.n[0] + e.n[0]) * inset, e.a[1] - (prev.n[1] + e.n[1]) * inset]);
    }
  }
  return out;
}

/** Evenly spaced centres along a length (none if shorter than `min`). */
export function spaced(len: number, every: number, margin = 0.8, min = 2.5): number[] {
  if (len < min) return [];
  const n = Math.max(1, Math.floor((len - 2 * margin) / every));
  const step = (len - 2 * margin) / n;
  return Array.from({ length: n }, (_, i) => margin + (i + 0.5) * step);
}

// ---------------------------------------------------------------- instancing helpers

const Y = new Vector3(0, 1, 0);
const qFlat = new Quaternion();
const qTurn = new Quaternion().setFromAxisAngle(Y, Math.PI / 2);
const _p = new Vector3();
const _s = new Vector3();

/** Axis-aligned box in the palace frame: u/v/y ranges. */
function boxUV(b: Batch, r: Rect, y0: number, y1: number, grow = 0): void {
  b.add(
    new Matrix4().compose(
      _p.set((r[0] + r[1]) / 2, (y0 + y1) / 2, -(r[2] + r[3]) / 2),
      qFlat,
      _s.set(r[1] - r[0] + 2 * grow, y1 - y0, r[3] - r[2] + 2 * grow),
    ),
  );
}

/**
 * A part on a wall face: centred `s` metres along edge `e`, centre height y, `w` wide along
 * the wall, `h` tall, `thick` deep, its centre `out` metres outside the wall plane. Geometry
 * that faces local z (arches, domes) is turned to face along the edge normal.
 */
function onFace(b: Batch, e: Edge, s: number, y: number, w: number, h: number, thick: number, out: number): void {
  const u = e.a[0] + e.t[0] * s + e.n[0] * out;
  const v = e.a[1] + e.t[1] * s + e.n[1] * out;
  const alongU = Math.abs(e.t[0]) > 0.5;
  b.add(new Matrix4().compose(_p.set(u, y, -v), alongU ? qFlat : qTurn, _s.set(w, h, thick)));
}

/** At (u, v) with height y and size (su along u, sy, sv along v). */
function atUV(b: Batch, u: number, y: number, v: number, su: number, sy: number, sv: number): void {
  b.add(new Matrix4().compose(_p.set(u, y, -v), qFlat, _s.set(su, sy, sv)));
}

// ---------------------------------------------------------------- the parts

type Parts = ReturnType<typeof makeBatches>;

function makeBatches() {
  return {
    mass: new Batch('cp:mass', unitBox, 'palaceRose'), // per-batch colours below
    massCream: new Batch('cp:massCream', unitBox, 'palaceCream'),
    massOchre: new Batch('cp:massOchre', unitBox, 'palaceOchre'),
    marble: new Batch('cp:marble', unitBox, 'palaceMarble'),
    plinth: new Batch('cp:plinth', unitBox, 'sandstoneShade'),
    roof: new Batch('cp:roof', unitBox, 'palaceRoof', false),
    paving: new Batch('cp:paving', unitBox, 'palacePaving', false),
    terrace: new Batch('cp:terrace', unitBox, 'sandstone'),
    trim: new Batch('cp:trim', unitBox, 'palaceMarble'),
    trimShade: new Batch('cp:trimShade', unitBox, 'palaceCreamShade'),
    opening: new Batch('cp:opening', unitBox, 'palaceOpening', false),
    openingTop: new Batch('cp:openingTop', unitArch, 'palaceOpening', false),
    gold: new Batch('cp:gold', unitBox, 'palaceGold', false),
    goldArch: new Batch('cp:goldArch', unitArch, 'palaceGold', false),
    seasonGate: [] as Batch[],
    bangaldar: new Batch('cp:bangaldar', unitArch, 'palaceGold', false),
    jharokhaCap: new Batch('cp:jharokhaCap', unitDome, 'palaceGold'),
    chhatriDome: new Batch('cp:chhatriDome', unitHemisphere, 'palaceMarble'),
    finial: new Batch('cp:finial', unitFinial, 'palaceGold'),
    pole: new Batch('cp:pole', unitCylinder, 'palacePole'),
    flag: [] as Batch[],
  };
}

const massFor = (P: Parts, c: PaletteKey): Batch =>
  c === 'palaceCream' ? P.massCream : c === 'palaceOchre' ? P.massOchre : c === 'palaceMarble' ? P.marble : P.mass;

/** Low parapet with merlons along every edge of a roof outline at height y. */
function parapet(poly: UV[], y: number, b: Batch, h = 0.55): void {
  for (const e of edgesOf(poly)) {
    onFace(b, e, e.len / 2, y + h / 2, e.len, h, 0.35, -0.12);
    for (const s of spaced(e.len, PALACE.merlonEvery, 0.4, 1.2)) onFace(b, e, s, y + h + 0.25, 0.55, 0.5, 0.4, -0.12);
  }
}

/** Dark arched openings on every wall of a polygon for one storey band (floor height y). */
function openings(P: Parts, poly: UV[], y: number, o: { w: number; h: number; sill: number; every: number }): void {
  for (const e of edgesOf(poly)) {
    for (const s of spaced(e.len, o.every)) {
      onFace(P.opening, e, s, y + o.sill + o.h / 2, o.w, o.h, 0.08, 0.04);
      onFace(P.openingTop, e, s, y + o.sill + o.h + o.w / 4, o.w, o.w, 0.08, 0.04);
    }
  }
}

/** Storey ledges (lime-white bands) round each rectangle of a footprint. */
function ledges(P: Parts, rects: Rect[], y: number): void {
  for (const r of rects) boxUV(P.trim, r, y - 0.22, y, 0.18);
}

/** A small rooftop pavilion: platform, four posts, slab, dome and finial. Base at y. */
function chhatri(P: Parts, u: number, v: number, y: number, size: number, posts: Batch): void {
  const half = size / 2 - 0.15;
  atUV(P.trimShade, u, y + 0.15, v, size, 0.3, size);
  for (const [du, dv] of [[-half, -half], [half, -half], [-half, half], [half, half]]) {
    atUV(posts, u + du, y + 0.3 + 0.65 * size * 0.5, v + dv, 0.22, 0.65 * size, 0.22);
  }
  const top = y + 0.3 + 0.65 * size;
  atUV(P.trim, u, top + 0.1, v, size + 0.3, 0.2, size + 0.3);
  atUV(P.chhatriDome, u, top + 0.2 + size * 0.25, v, size, size, size);
  atUV(P.finial, u, top + 0.2 + size * 0.5 + 0.3, v, 0.25, 0.6, 0.25);
}

function wing(P: Parts, w: Wing): void {
  const rects = rectsOf(w.poly);
  const H = PALACE.storeyH;
  const top = PALACE.plinthH + w.storeys * H;
  for (const r of rects) {
    boxUV(P.plinth, r, 0, PALACE.plinthH, 0.2);
    boxUV(massFor(P, w.colour), r, PALACE.plinthH, top);
    boxUV(P.roof, r, top, top + 0.06);
  }
  for (let k = 0; k < w.storeys; k++) {
    const y = PALACE.plinthH + k * H;
    openings(P, w.poly, y, k === 0 && w.arcade ? PALACE.arcade : PALACE.window);
    ledges(P, rects, y + H);
  }
  parapet(w.poly, top, P.trim);
  if (w.storeys >= 2) for (const [u, v] of convexCorners(w.poly, PALACE.kioskInset)) chhatri(P, u, v, top, PALACE.kioskSize, P.marble);
}

function mubarakMahal(P: Parts): void {
  const m = PALACE.mubarak;
  boxUV(P.terrace, m.terrace, 0, m.terraceH);
  const rects = rectsOf(m.poly);
  const y0 = m.terraceH + m.plinthH;
  const top = y0 + 2 * m.storeyH;
  for (const r of rects) {
    boxUV(P.plinth, r, m.terraceH, y0, 0.4);
    boxUV(P.massCream, r, y0, top);
    boxUV(P.roof, r, top, top + 0.06);
    // projecting first-floor balcony band, and the top cornice
    boxUV(P.marble, r, y0 + m.storeyH - 0.3, y0 + m.storeyH, 0.6);
    boxUV(P.marble, r, top - 0.3, top, 0.35);
  }
  openings(P, m.poly, y0, { w: 1.6, h: 2.3, sill: 0.25, every: 2.6 });
  openings(P, m.poly, y0 + m.storeyH, { w: 1.0, h: 1.9, sill: 0.8, every: 2.0 });
  parapet(m.poly, top, P.marble, 0.7);
  // small domed kiosks on the four projecting bays
  for (const [u, v] of [[-0.5, -46], [-0.5, -22], [-13, -34.2], [11.5, -34.2]] as UV[]) chhatri(P, u, v, top, 1.8, P.marble);
}

function diwanIKhas(P: Parts): void {
  const d = PALACE.diwanIKhas;
  const r = d.rect;
  const poly = rect(r[0], r[1], r[2], r[3]);
  boxUV(P.marble, r, 0, d.plinthH, 1.2);
  const top = d.plinthH + d.h;
  boxUV(P.mass, r, d.plinthH, top);
  boxUV(P.roof, r, top, top + 0.06);
  boxUV(P.trim, r, top - 0.35, top, 0.25);
  // open arcade: tall dark multi-cusped arches between the piers on every side
  const span = (r[1] - r[0]) / d.bays;
  for (const e of edgesOf(poly)) {
    for (let i = 0; i < d.bays; i++) {
      const s = (i + 0.5) * span;
      const w = span - 1.3;
      onFace(P.opening, e, s, d.plinthH + 3.9 / 2, w, 3.9, 0.08, 0.04);
      onFace(P.openingTop, e, s, d.plinthH + 3.9 + w / 4, w, w, 0.08, 0.04);
    }
  }
  parapet(poly, top, P.trim, 0.6);
  for (const [u, v] of [[r[0] + 1.5, r[2] + 1.5], [r[1] - 1.5, r[2] + 1.5], [r[0] + 1.5, r[3] - 1.5], [r[1] - 1.5, r[3] - 1.5]] as UV[]) {
    chhatri(P, u, v, top, 2.4, P.marble);
  }
}

function diwanIAam(P: Parts): void {
  const d = PALACE.diwanIAam;
  const r = d.rect;
  const poly = rect(r[0], r[1], r[2], r[3]);
  const y0 = d.plinthH;
  const spring = y0 + d.springH;
  const top = y0 + d.h;
  // plinth, its marble edge, and steps up the middle of both long sides
  boxUV(P.plinth, r, 0, y0, d.plinthGrow);
  boxUV(P.marble, r, y0 - 0.15, y0, d.plinthGrow + 0.05);
  const cu = (r[0] + r[1]) / 2;
  for (let k = 0; k < d.steps.n; k++) {
    const out = d.plinthGrow + (k + 1) * d.steps.tread;
    const h = y0 * (1 - (k + 1) / (d.steps.n + 1));
    const hw = d.steps.w / 2;
    boxUV(P.terrace, [cu - hw, cu + hw, r[2] - out, r[2]], 0, h);
    boxUV(P.terrace, [cu - hw, cu + hw, r[3], r[3] + out], 0, h);
  }
  // floor, dark interior, solid end walls, the upper wall over the arcades
  boxUV(P.marble, r, y0, y0 + 0.08);
  boxUV(P.opening, [r[0] + d.endWall, r[1] - d.endWall, r[2] + d.depth, r[3] - d.depth], y0, spring);
  for (const [u0, u1] of [[r[0], r[0] + d.endWall], [r[1] - d.endWall, r[1]]]) boxUV(P.mass, [u0, u1, r[2], r[3]], y0, spring);
  boxUV(P.mass, r, spring, top);
  boxUV(P.roof, r, top, top + 0.06);
  boxUV(P.trim, r, top - 0.4, top, 0.35); // cornice
  // open arcades: piers along the long sides, a dark cusped arch head between each pair
  const span = (r[1] - r[0]) / d.bays;
  for (const e of edgesOf(poly)) {
    if (Math.abs(e.n[1]) < 0.5) continue;
    for (let i = 0; i <= d.bays; i++) {
      const s = Math.min(Math.max(i * span, d.pierW / 2), e.len - d.pierW / 2);
      onFace(P.massCream, e, s, (y0 + spring) / 2, d.pierW, spring - y0, d.pierW, -d.pierW / 2 + 0.05);
      onFace(P.trim, e, s, y0 + 0.2, d.pierW + 0.3, 0.4, d.pierW + 0.3, -d.pierW / 2 + 0.05); // pier base
    }
    for (let i = 0; i < d.bays; i++) {
      const w = span - d.pierW;
      onFace(P.openingTop, e, (i + 0.5) * span, spring + (w * d.archRise) / 2, w, 2 * w * d.archRise, 0.08, 0.04);
    }
  }
  // end walls: three tall blind arches below, small windows above
  for (const e of edgesOf(poly)) {
    if (Math.abs(e.n[0]) < 0.5) continue;
    for (const s of [0.25, 0.5, 0.75].map((f) => f * e.len)) {
      onFace(P.opening, e, s, y0 + 0.4 + 1.3, 2.2, 2.6, 0.08, 0.04);
      onFace(P.openingTop, e, s, y0 + 3.0 + 0.55, 2.2, 2.2, 0.08, 0.04);
    }
    for (const s of spaced(e.len, 3.4, 1.4)) onFace(P.opening, e, s, spring + 1.4, 0.8, 1.1, 0.08, 0.04);
  }
  parapet(poly, top, P.trim, 0.6);
  const k = d.kiosk / 2 + 0.3;
  for (const [u, v] of [[r[0] + k, r[2] + k], [r[1] - k, r[2] + k], [r[0] + k, r[3] - k], [r[1] - k, r[3] - k]] as UV[]) {
    chhatri(P, u, v, top, d.kiosk, P.marble);
  }
}

function chandraMahal(P: Parts): void {
  const c = PALACE.chandra;
  const cu = (c.rect[0] + c.rect[1]) / 2;
  const cv = (c.rect[2] + c.rect[3]) / 2;
  boxUV(P.plinth, c.rect, 0, c.plinthH, 0.4);
  let y = c.plinthH;
  let tierPoly: UV[] = [];
  c.tiers.forEach(([w, d, h], i) => {
    const r: Rect = [cu - w / 2, cu + w / 2, cv - d / 2, cv + d / 2];
    tierPoly = rect(r[0], r[1], r[2], r[3]);
    boxUV(P.massCream, r, y, y + h);
    boxUV(P.trim, r, y + h - 0.25, y + h, 0.2);
    openings(P, tierPoly, y, i === 0 ? { w: 2.2, h: 2.8, sill: 0.4, every: 3.4 } : { w: 1.0, h: 1.8, sill: 0.9, every: 2.6 });
    const next = c.tiers[i + 1];
    if (next && (next[0] < w - 1 || next[1] < d - 1)) {
      boxUV(P.roof, r, y + h, y + h + 0.06);
      parapet(tierPoly, y + h, P.trim, 0.5);
      // corner kiosks on the setback terraces (storeys 3..6)
      if (i >= 2) for (const [u, v] of [[r[0] + 1.2, r[2] + 1.2], [r[1] - 1.2, r[2] + 1.2], [r[0] + 1.2, r[3] - 1.2], [r[1] - 1.2, r[3] - 1.2]] as UV[]) {
        chhatri(P, u, v, y + h, 1.8, P.marble);
      }
    }
    // projecting jharokha balconies on the front (south) of storeys 2..5
    if (i >= 1 && i <= 4) {
      const front = edgesOf(tierPoly).find((e) => e.n[1] < -0.5)!;
      for (const s of spaced(front.len, c.jharokhaEvery, 2.0)) {
        onFace(P.marble, front, s, y + 0.5 + 1.1, 1.8, 2.2, 0.9, 0.45);
        onFace(P.opening, front, s, y + 0.8 + 0.8, 1.0, 1.4, 0.06, 0.92);
        onFace(P.jharokhaCap, front, s, y + 2.7 + 0.35, 1.8, 0.7, 0.9, 0.45);
      }
    }
    y += h;
  });
  // Mukut Mandir: the crowning curved bangaldar roof, finials along its ridge, and the flag.
  const [tw, td] = c.tiers[c.tiers.length - 1];
  atUV(P.bangaldar, cu, y + c.roofH / 2, cv, tw + 0.8, 2 * c.roofH, td + 0.8);
  for (const du of [-tw / 2 + 0.6, -tw / 4, tw / 4, tw / 2 - 0.6]) atUV(P.finial, cu + du, y + c.roofH * 0.6 + 0.4, cv, 0.35, 0.9, 0.35);
  const yRidge = y + c.roofH;
  atUV(P.finial, cu, yRidge + 0.6, cv, 0.6, 1.2, 0.6);
  atUV(P.pole, cu, yRidge + c.poleH / 2, cv, c.poleW, c.poleH, c.poleW);
  const yFlag = yRidge + c.poleH - 0.25;
  c.flag.forEach((colour, i) => {
    let b = P.flag.find((f) => f.colour === colour);
    if (!b) P.flag.push((b = new Batch(`cp:flag:${colour}`, unitBox, colour, false)));
    atUV(b, cu + c.poleW / 2 + c.flagLen / 2, yFlag - (i + 0.5) * c.stripeH, cv, c.flagLen, c.stripeH, 0.06);
  });
}

function gate(P: Parts, g: (typeof PALACE.gates)[number]): void {
  const r = g.rect;
  const poly = rect(r[0], r[1], r[2], r[3]);
  boxUV(P.plinth, r, 0, PALACE.plinthH, 0.2);
  boxUV(P.mass, r, PALACE.plinthH, g.h);
  boxUV(P.roof, r, g.h, g.h + 0.06);
  boxUV(P.trim, r, g.h - 0.4, g.h, 0.25);
  boxUV(P.trim, r, g.h * 0.55 - 0.25, g.h * 0.55, 0.2);
  for (const e of edgesOf(poly)) {
    const dir = e.n[1] > 0.5 ? 'n' : e.n[1] < -0.5 ? 's' : e.n[0] > 0.5 ? 'e' : 'w';
    if (g.faces.includes(dir)) {
      // marble frame, gilt arch panel, dark passage
      onFace(P.marble, e, e.len / 2, (g.archH + g.archW / 2 + 1.2) / 2, g.archW + 1.4, g.archH + g.archW / 2 + 1.2, 0.2, 0.1);
      onFace(P.opening, e, e.len / 2, g.archH / 2, g.archW, g.archH, 0.1, 0.22);
      onFace(P.openingTop, e, e.len / 2, g.archH + g.archW / 4, g.archW, g.archW, 0.1, 0.22);
      for (const s of [1.2, e.len - 1.2]) onFace(P.opening, e, s, g.h * 0.72, 0.9, 1.6, 0.06, 0.04);
    }
  }
  parapet(poly, g.h, P.trim, 0.6);
  for (const [u, v] of [[r[0] + 1.3, r[2] + 1.3], [r[1] - 1.3, r[2] + 1.3], [r[0] + 1.3, r[3] - 1.3], [r[1] - 1.3, r[3] - 1.3]] as UV[]) {
    chhatri(P, u, v, g.h, 2.0, P.marble);
  }
}

/** A marble elephant on a plinth, facing -v (south), at (u, v). */
function elephant(P: Parts, u: number, v: number): void {
  const b = P.marble;
  atUV(P.plinth, u, 0.5, v, 2.0, 1.0, 3.4);
  for (const [du, dv] of [[-0.45, -0.85], [0.45, -0.85], [-0.45, 0.85], [0.45, 0.85]]) atUV(b, u + du, 1.0 + 0.55, v + dv, 0.45, 1.1, 0.45);
  atUV(b, u, 2.75, v, 1.4, 1.4, 2.6); // body
  atUV(b, u, 3.1, v - 1.6, 1.1, 1.1, 0.8); // head
  atUV(b, u, 2.4, v - 2.1, 0.3, 1.5, 0.3); // trunk
  atUV(b, u, 3.1, v - 1.4, 1.9, 1.0, 0.12); // ears
  atUV(P.gold, u, 3.5, v, 1.45, 0.25, 1.6); // howdah cloth
}

/** The four painted Pritam Niwas Chowk gates on the courtyard's north wall (face v = 65). */
function seasonGates(P: Parts): void {
  const wall = edgesOf(PALACE.wings.find((w) => w.id === 'pritamNorth')!.poly).find((e) => e.n[1] < -0.5)!;
  const y0 = PALACE.plinthH;
  for (const g of PALACE.seasonGates) {
    let b = P.seasonGate.find((x) => x.colour === g.colour);
    if (!b) P.seasonGate.push((b = new Batch(`cp:gate:${g.colour}`, unitBox, g.colour)));
    const along = (g.u - wall.a[0]) * wall.t[0];
    onFace(b, wall, along, y0 + 2.6, 3.4, 5.2, 0.3, 0.15); // painted frame
    onFace(P.goldArch, wall, along, y0 + 3.4 + 0.65, 2.6, 2.6, 0.08, 0.33); // fan above the door
    onFace(P.opening, wall, along, y0 + 1.7, 1.5, 3.0, 0.06, 0.33); // door
    onFace(P.openingTop, wall, along, y0 + 3.2 + 0.375, 1.5, 1.5, 0.06, 0.34);
  }
}

/** All parts in the PALACE frame (x = u, y up, z = -v). */
export function cityPalaceParts(): Batch[] {
  const P = makeBatches();
  for (const c of PALACE.courts) boxUV(P.paving, c, 0, 0.12);
  for (const w of PALACE.wings) wing(P, w);
  mubarakMahal(P);
  diwanIKhas(P);
  diwanIAam(P);
  chandraMahal(P);
  for (const g of PALACE.gates) gate(P, g);
  for (const [u, v] of PALACE.elephants) elephant(P, u, v);
  seasonGates(P);
  const { seasonGate, flag, ...rest } = P;
  return [...Object.values(rest), ...seasonGate, ...flag];
}

/** Palace frame -> world (three.js), independent of the placement. */
export function palaceFrameMatrix(): Matrix4 {
  return new Matrix4().compose(
    new Vector3(PALACE.origin[0], 0, -PALACE.origin[1]),
    new Quaternion().setFromAxisAngle(Y, (PALACE.gridDeg * Math.PI) / 180),
    new Vector3(1, 1, 1),
  );
}

/** Palace frame -> data coords (x east, y north), for tests and tools. */
export function palaceToData(u: number, v: number): UV {
  const g = (PALACE.gridDeg * Math.PI) / 180;
  const c = Math.cos(g);
  const s = Math.sin(g);
  return [PALACE.origin[0] + u * c - v * s, PALACE.origin[1] + u * s + v * c];
}

export const cityPalace: LandmarkDef<LandmarkPlacement> = {
  id: 'cityPalace',
  build: (p) => {
    // The registry maps local -> world with the placement; ours are authored in the palace
    // frame (world-anchored), so pre-apply inverse(placement) * palaceFrame.
    const m = placementMatrix(p).invert().multiply(palaceFrameMatrix());
    const batches = cityPalaceParts();
    for (const b of batches) for (const x of b.matrices) x.premultiply(m);
    return { batches };
  },
};
