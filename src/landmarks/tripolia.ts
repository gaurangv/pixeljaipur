import { at, Batch } from '../world/instancing';
import { applyFrame, siteMatrix } from './isarlat';
import type { LandmarkDef } from './registry';
import { unitArch, unitBox, unitDome, unitFinial, unitHemisphere } from './shapes';

/*
 * Tripolia Gate (1734): the City Palace's ceremonial "three gates" on the north side of
 * Tripolia Bazaar, opened only for the royal family. A tall pink gate block with three
 * arched passages (the middle one tallest), a row of jharokha balconies above, small
 * chhatris on the roof and a taller chhatri-topped tower at each shoulder; lower palace
 * ranges either side run back round a courtyard.
 *
 * Proportions from photos (Wikimedia Commons, "Tripolia Gate, Jaipur") and the OSM
 * city_gate footprint (way/631482568, about 54 m along the bazaar and 37 m deep).
 * Change constants, not code.
 *
 * Local (site) frame: x along the bazaar, y up, +z towards the bazaar; the front is z = 0.
 */

/**
 * Front centre of the gate on the bazaar (data coords) and its facing. The seam anchors the
 * plot at the footprint centroid (about 26 m behind the street), so `siteMatrix` moves the
 * front onto the street line from here.
 */
export const TRIPOLIA_SITE = { xy: [-400.4, 150.6] as [number, number], facingDeg: -102 };

export const TRIPOLIA = {
  /** Central gate block. */
  gateW: 26,
  gateD: 16,
  gateH: 15,
  /** Palace ranges either side, running back to `wingD`. */
  wingW: 14,
  wingD: 36,
  wingH: 9.5,
  /** Back range closing the courtyard. */
  backD: 7,
  backH: 8,
  /** The three passages: [width, height to the springing of the arch]. Middle first. */
  midArch: [5.4, 7.0],
  sideArch: [3.6, 5.2],
  sideArchX: 7.2,
  /** Jharokha balconies across the upper storey. */
  jharokhas: 7,
  jharokhaY: 10.6,
  /** Shoulder towers, where the gate meets the wings. */
  towerW: 3.4,
  towerH: 18.5,
  /** Small roof chhatris along the gate's front parapet. */
  roofChhatris: 5,
  /** Shop-arch niches along each wing front. */
  wingNiches: 4,
} as const;

export type ChhatriBatches = { pillar: Batch; cap: Batch; dome: Batch; finial: Batch };

/** A small four-pillar chhatri of width `w` standing on y = `y`, centred on (x, z). */
export function chhatri(b: ChhatriBatches, x: number, y: number, z: number, w: number): void {
  const h = w * 0.9;
  const p = w * 0.12;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.pillar.add(at(x + sx * (w / 2 - p / 2), y + h / 2, z + sz * (w / 2 - p / 2), p, h, p));
  b.cap.add(at(x, y + h + w * 0.06, z, w * 1.15, w * 0.12, w * 1.15));
  const dh = w * 0.7;
  b.dome.add(at(x, y + h + w * 0.12 + dh / 2, z, w, dh * 2, w));
  b.finial.add(at(x, y + h + w * 0.12 + dh + w * 0.2, z, w * 0.18, w * 0.45, w * 0.18));
}

/** A dark arched opening (frame, recess, arch top) on a face at depth z, facing +z (dir 1) or -z (dir -1). */
export function archOpening(frame: Batch, hole: Batch, holeTop: Batch, frameTop: Batch, x: number, z: number, w: number, h: number, dir: 1 | -1): void {
  const fz = z + dir * 0.03;
  const hz = z + dir * 0.06;
  frame.add(at(x, (h + 0.4) / 2, fz, w + 0.9, h + 0.4, 0.06));
  frameTop.add(at(x, h + 0.4 + (w + 0.9) / 4, fz, w + 0.9, (w + 0.9) / 2, 0.06));
  hole.add(at(x, h / 2, hz, w, h, 0.06));
  holeTop.add(at(x, h + w / 4, hz, w, w / 2, 0.06));
}

/** All instanced parts in the site frame. */
export function tripoliaParts(t = TRIPOLIA): Batch[] {
  const b = {
    plinth: new Batch('tri:plinth', unitBox, 'sandstoneShade'),
    gate: new Batch('tri:gate', unitBox, 'templePink'),
    wing: new Batch('tri:wing', unitBox, 'templePinkShade'),
    tower: new Batch('tri:tower', unitBox, 'templePink'),
    band: new Batch('tri:band', unitBox, 'limeWhite'),
    parapet: new Batch('tri:parapet', unitBox, 'limeWhiteShade'),
    frame: new Batch('tri:frame', unitBox, 'limeWhite', false),
    frameTop: new Batch('tri:frameTop', unitArch, 'limeWhite', false),
    hole: new Batch('tri:hole', unitBox, 'templeArch', false),
    holeTop: new Batch('tri:holeTop', unitArch, 'templeArch', false),
    jharokha: new Batch('tri:jharokha', unitBox, 'templePinkDeep'),
    jharokhaCap: new Batch('tri:jharokhaCap', unitDome, 'limeWhiteShade'),
    window: new Batch('tri:window', unitBox, 'templeArch', false),
    pillar: new Batch('tri:pillar', unitBox, 'templeCream'),
    cap: new Batch('tri:cap', unitBox, 'limeWhite'),
    dome: new Batch('tri:dome', unitHemisphere, 'limeWhite'),
    finial: new Batch('tri:finial', unitFinial, 'templeGold'),
  };
  const ch: ChhatriBatches = b;
  const hw = t.gateW / 2;

  // Gate block, with a white band at each storey line and a parapet.
  b.plinth.add(at(0, 0.25, -t.wingD / 2 + 0.6, t.gateW + 2 * t.wingW + 1.2, 0.5, t.wingD + 1.2));
  b.gate.add(at(0, t.gateH / 2, -t.gateD / 2, t.gateW, t.gateH, t.gateD));
  for (const y of [8.6, t.gateH - 0.7]) b.band.add(at(0, y, -t.gateD / 2, t.gateW + 0.3, 0.3, t.gateD + 0.3));
  b.parapet.add(at(0, t.gateH + 0.5, -0.2, t.gateW, 1.0, 0.4));

  // The three passages, front and back.
  const arches: [number, number, number][] = [
    [0, t.midArch[0], t.midArch[1]],
    [-t.sideArchX, t.sideArch[0], t.sideArch[1]],
    [t.sideArchX, t.sideArch[0], t.sideArch[1]],
  ];
  for (const [x, w, h] of arches) {
    archOpening(b.frame, b.hole, b.holeTop, b.frameTop, x, 0, w, h, 1);
    archOpening(b.frame, b.hole, b.holeTop, b.frameTop, x, -t.gateD, w, h, -1);
  }

  // Jharokha balconies across the upper storey: projecting body, window, little domed cap.
  const step = (t.gateW - 3) / t.jharokhas;
  for (let i = 0; i < t.jharokhas; i++) {
    const x = -hw + 1.5 + (i + 0.5) * step;
    const w = step * 0.7;
    b.jharokha.add(at(x, t.jharokhaY, 0.45, w, 2.6, 0.9));
    b.window.add(at(x, t.jharokhaY + 0.1, 0.92, w * 0.55, 1.6, 0.05));
    b.band.add(at(x, t.jharokhaY - 1.4, 0.5, w + 0.3, 0.2, 1.1));
    b.jharokhaCap.add(at(x, t.jharokhaY + 1.75, 0.45, w * 0.95, 0.9, 0.9));
  }

  // Small chhatris along the front parapet (the middle one larger).
  for (let i = 0; i < t.roofChhatris; i++) {
    const x = -hw + 3 + (i * (t.gateW - 6)) / (t.roofChhatris - 1);
    const mid = i === (t.roofChhatris - 1) / 2;
    chhatri(ch, x, t.gateH, -1.6, mid ? 3.4 : 2.0);
  }

  // Shoulder towers, a little proud of the front, each with a chhatri.
  for (const sx of [-1, 1]) {
    const x = sx * (hw + t.towerW / 2 - 0.4);
    b.tower.add(at(x, t.towerH / 2, -t.towerW / 2 + 0.6, t.towerW, t.towerH, t.towerW));
    for (const y of [8.6, t.gateH - 0.7, t.towerH - 0.7]) b.band.add(at(x, y, -t.towerW / 2 + 0.6, t.towerW + 0.3, 0.3, t.towerW + 0.3));
    b.window.add(at(x, 12.2, 0.64, 0.9, 1.6, 0.05));
    chhatri(ch, x, t.towerH, -t.towerW / 2 + 0.6, t.towerW * 0.85);
  }

  // Palace ranges either side, running back round a courtyard, and the back range.
  for (const sx of [-1, 1]) {
    const x = sx * (hw + t.wingW / 2);
    b.wing.add(at(x, t.wingH / 2, -t.wingD / 2, t.wingW, t.wingH, t.wingD));
    b.band.add(at(x, t.wingH - 0.7, -t.wingD / 2, t.wingW + 0.3, 0.3, t.wingD + 0.3));
    b.parapet.add(at(x, t.wingH + 0.4, -0.2, t.wingW, 0.8, 0.4));
    // Shop-arch niches along the bazaar front, small windows above.
    const nStep = (t.wingW - 2) / t.wingNiches;
    for (let i = 0; i < t.wingNiches; i++) {
      const nx = x - t.wingW / 2 + 1 + (i + 0.5) * nStep;
      archOpening(b.frame, b.hole, b.holeTop, b.frameTop, nx, 0, nStep * 0.55, 2.6, 1);
      b.window.add(at(nx, 6.6, 0.03, nStep * 0.35, 1.3, 0.05));
    }
  }
  b.wing.add(at(0, t.backH / 2, -t.wingD + t.backD / 2, t.gateW, t.backH, t.backD));
  b.band.add(at(0, t.backH - 0.7, -t.wingD + t.backD / 2, t.gateW + 0.3, 0.3, t.backD + 0.3));

  return Object.values(b);
}

export const tripolia: LandmarkDef = {
  id: 'tripolia',
  build: (p) => ({ batches: applyFrame(tripoliaParts(), siteMatrix(p, TRIPOLIA_SITE)) }),
};
