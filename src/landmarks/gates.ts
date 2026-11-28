import { Matrix4 } from 'three';
import { at, Batch } from '../world/instancing';
import { placementMatrix } from './registry';
import { unitArch, unitBox, unitFinial, unitHemisphere } from './shapes';

/*
 * City gates (pol) of the walled city: Chandpol, Sanganeri, Ajmeri, New Gate, Ghat Gate,
 * Suraj Pol, Zorawar Singh, Gangapol. All share one recipe, read from photos of Sanganeri
 * Gate, Chandpol and New Gate (Wikimedia Commons): a deep pink block pierced by a tall
 * arch the road runs through, a lime-white line painted round the arch and a rectangular
 * frame (alfiz) above it, blind arched niches on the flanking towers, a crenellated top,
 * a chhatri on each tower and a vaulted pavilion over the arch.
 *
 * Local frame (per gate): x across the road, y up, +z along the road OUT of the city
 * (= the placement's facingDeg). The walls builder (walls.ts) adds the wing walls and
 * cuts the OSM wall lines where a gate stands, using `gateLayout`.
 *
 * Everything is box/arch/dome/finial instances of the shared unit shapes.
 * Proportions are first guesses: change constants, not code.
 */

export const GATE = {
  /** Depth of the gate block along the road (the plot is 2 x plotAlong deep). */
  depth: 10,
  /** Arch springing height above the road. */
  springH: 5,
  /** Arch rise is half its width, capped here (wide arches turn segmental). */
  maxRise: 3.2,
  /** Solid masonry above the arch crown. */
  crown: 2.2,
  /** Passage = road width + this (kerb room either side). */
  clear: 1.2,
  /** Flanking tower width (across the road), and how much taller than the body they stand. */
  towerW: 5.5,
  towerUp: 1.6,
  /** Pier between arches when a gate has more than one. */
  pierW: 2.2,
  /** Steps that draw each arch curve (pixel-art arch: one box per step and side). */
  archSteps: 4,
  /** Half-size of the reserved gate plot (build_slice.py: gate = [across_pad, along_half]). */
  plotAcross: 12,
  plotAlong: 8,
  merlonStep: 1.6,
  /** Chhatri on each tower: column height, dome width. */
  chhatriPostH: 2.0,
  chhatriW: 3.2,
} as const;

/** Per-gate corrections to the data placement (metres / degrees). */
export interface GateTweak {
  /** Move the gate along the road (+ = out of the city). */
  shift?: number;
  /** Move the gate across the road (+ = local +x). */
  side?: number;
  /** Rotate the gate (degrees CCW). */
  turn?: number;
  /** Passage width override (default road width + GATE.clear). */
  passage?: number;
  /** Number of arches across the passage. */
  arches?: number;
}

/**
 * Data fixes until build_slice.py is rerun with corrected anchors (see docs/decisions/p3-walls.md).
 * Checked against the lane graph so no traffic lane runs through a pier or tower:
 * - Sanganeri: the anchor snapped ~40 m north of the OSM wall wings that flank Johari Bazar;
 *   there the road is a dual carriageway, so two arches.
 * - Ajmeri and New Gate: dual carriageways through the gate, two arches, centred on both.
 * - Ghat Gate (boundary anchor only): a junction lane forks inside the gate, so a wider arch.
 */
export const GATE_TWEAKS: Record<string, GateTweak> = {
  'sanganeri-gate': { shift: 40, side: -2.75, passage: 20, arches: 2 },
  'ajmeri-gate': { side: -6.3, passage: 20, arches: 2 },
  'new-gate-man-gate': { side: 6.3, passage: 20, arches: 2 },
  'ghat-gate': { passage: 18.5 },
};

export interface GateSpec {
  id: string;
  name?: string;
  /** Road point through the gate, data coords (x east, y north). */
  at: [number, number];
  /** Along the road, out of the city; degrees CCW from east. */
  facingDeg: number;
  roadWidth: number;
  road?: string;
  source?: string;
}

export interface GateLayout {
  id: string;
  at: [number, number];
  facingDeg: number;
  passage: number;
  /** Arch centres (local x) and the common arch width and rise. */
  archX: number[];
  archW: number;
  rise: number;
  /** Arch springing height. */
  spring: number;
  /** Height of the main block (top of its walkway). */
  bodyH: number;
  /** Local x of the towers' outer faces. */
  half: number;
  /** Local x where the wing walls end (edge of the reserved plot). */
  wingTo: number;
}

/** Pure: where the gate stands and how big its parts are. */
export function gateLayout(g: GateSpec, tweaks: Record<string, GateTweak> = GATE_TWEAKS): GateLayout {
  const t = tweaks[g.id] ?? {};
  const facingDeg = g.facingDeg + (t.turn ?? 0);
  const f = (facingDeg * Math.PI) / 180;
  const ux = Math.cos(f), uy = Math.sin(f); // along the road, outwards
  const vx = -uy, vy = ux; // local +x (left of the outward direction)
  const shift = t.shift ?? 0, side = t.side ?? 0;
  const pos: [number, number] = [g.at[0] + ux * shift + vx * side, g.at[1] + uy * shift + vy * side];
  const n = Math.max(1, t.arches ?? 1);
  const passage = t.passage ?? g.roadWidth + GATE.clear;
  const archW = (passage - (n - 1) * GATE.pierW) / n;
  const archX = Array.from({ length: n }, (_, i) => -passage / 2 + archW / 2 + i * (archW + GATE.pierW));
  // Wide arches (Chandpol, Suraj Pol) spring higher and rise more so they don't read as slots.
  const rise = Math.min(archW / 2, Math.max(GATE.maxRise, archW * 0.3));
  const spring = Math.max(GATE.springH, archW * 0.4);
  const half = passage / 2 + GATE.towerW;
  return {
    id: g.id,
    at: pos,
    facingDeg,
    passage,
    archX,
    archW,
    rise,
    spring,
    bodyH: spring + rise + GATE.crown,
    half,
    wingTo: Math.max(half + 2, g.roadWidth / 2 + GATE.plotAcross),
  };
}

/** Half-width of an elliptical arch (half-width a, rise r) at height y above the springing. */
export function archHalfWidth(a: number, r: number, y: number): number {
  const k = Math.min(1, Math.max(0, y / r));
  return a * Math.sqrt(1 - k * k);
}

export function makeGateBatches() {
  return {
    body: new Batch('gate:body', unitBox, 'wallPink'),
    shade: new Batch('gate:shade', unitBox, 'wallPinkShade'),
    plinth: new Batch('gate:plinth', unitBox, 'wallPlinth'),
    coping: new Batch('gate:coping', unitBox, 'wallCoping'),
    dark: new Batch('gate:dark', unitBox, 'gateDark', false),
    trim: new Batch('gate:trim', unitBox, 'gateTrim', false),
    nicheTop: new Batch('gate:nicheTop', unitArch, 'gateDark', false),
    dome: new Batch('gate:dome', unitHemisphere, 'gateDome'),
    finial: new Batch('gate:finial', unitFinial, 'gateTrim'),
  };
}
export type GateBatches = ReturnType<typeof makeGateBatches>;

/** Add one gate's parts (world matrices) to the shared gate batches. */
export function addGate(b: GateBatches, g: GateSpec): GateLayout {
  const L = gateLayout(g);
  const frame = placementMatrix({ anchor: L.at, facingDeg: L.facingDeg });
  const put = (batch: Batch, m: Matrix4) => batch.add(m.premultiply(frame));
  const D = GATE.depth;
  const spring = L.spring;
  const H = L.bodyH;
  const P = L.passage;
  const tw = GATE.towerW;
  const towerH = H + GATE.towerUp;

  // Towers either side of the passage, on a plinth, with a coping band and a cornice.
  for (const s of [-1, 1]) {
    const x = s * (P / 2 + tw / 2);
    put(b.plinth, at(x, 0.5, 0, tw + 0.5, 1.0, D + 1.4));
    put(b.body, at(x, towerH / 2, 0, tw, towerH, D + 1));
    put(b.trim, at(x, towerH + 0.12, 0, tw + 0.5, 0.24, D + 1.5));
    // White string course at the arch springing, round the tower.
    put(b.trim, at(x, spring, 0, tw + 0.12, 0.2, D + 1.12));
    // Two blind arched niches stacked on each face of each tower, white sills.
    for (const z of [-1, 1]) {
      const zf = z * (D / 2 + 0.5 + 0.03);
      for (const [y0, h] of [
        [1.6, 2.6],
        [5.6, 2.2],
      ]) {
        const w = 1.5;
        put(b.dark, at(x, y0 + h / 2, zf, w, h, 0.06));
        put(b.nicheTop, at(x, y0 + h + w * 0.25, zf, w, w, 0.06));
        put(b.trim, at(x, y0 - 0.06, zf + z * 0.03, w + 0.4, 0.14, 0.08));
      }
    }
    // Merlons round the tower top.
    for (let i = 0; i < 3; i++) {
      const mx = x - tw / 2 + (i + 0.5) * (tw / 3);
      for (const z of [-1, 1]) put(b.body, at(mx, towerH + 0.7, z * (D / 2 + 0.25), 1.0, 0.9, 0.5));
    }
    // Chhatri: four posts, an eave, a dome and a finial.
    const cw = GATE.chhatriW;
    const y0 = towerH + 0.24;
    for (const px of [-1, 1]) for (const pz of [-1, 1]) {
      put(b.coping, at(x + (px * (cw - 0.4)) / 2, y0 + GATE.chhatriPostH / 2, (pz * (cw - 0.4)) / 2, 0.3, GATE.chhatriPostH, 0.3));
    }
    const eave = y0 + GATE.chhatriPostH;
    put(b.trim, at(x, eave + 0.1, 0, cw + 0.6, 0.2, cw + 0.6));
    put(b.dome, at(x, eave + 0.2 + 0.25 * cw, 0, cw, cw, cw));
    put(b.finial, at(x, eave + 0.2 + 0.5 * cw + 0.4, 0, 0.35, 0.8, 0.35));
  }

  // Lintel block over the passage, with the stepped arch soffits cut out below it.
  const crownY = spring + L.rise;
  put(b.body, at(0, (crownY + H) / 2, 0, P, H - crownY, D));
  // Piers between arches (none for a single arch).
  for (let i = 0; i + 1 < L.archX.length; i++) {
    const x0 = L.archX[i] + L.archW / 2, x1 = L.archX[i + 1] - L.archW / 2;
    put(b.body, at((x0 + x1) / 2, crownY / 2, 0, x1 - x0, crownY, D));
  }
  const a = L.archW / 2;
  const n = GATE.archSteps;
  for (const cx of L.archX) {
    for (let k = 0; k < n; k++) {
      const y0 = spring + (L.rise * k) / n;
      const y1 = spring + (L.rise * (k + 1)) / n;
      const hw = archHalfWidth(a, L.rise, (y0 + y1) / 2 - spring);
      const fill = a - hw;
      for (const s of [-1, 1]) {
        put(b.shade, at(cx + s * (hw + fill / 2), (y0 + y1) / 2, 0, fill, y1 - y0, D - 0.02));
        // White line round the arch on both faces: a stepped band just outside the opening.
        for (const z of [-1, 1]) put(b.trim, at(cx + s * (hw + 0.15), (y0 + y1) / 2, z * (D / 2 + 0.02), 0.3, y1 - y0 + 0.3, 0.06));
      }
    }
    for (const s of [-1, 1]) for (const z of [-1, 1]) {
      // Jambs: white lines up the sides of the opening.
      put(b.trim, at(cx + s * (a + 0.15), spring / 2 + 0.4, z * (D / 2 + 0.02), 0.3, spring - 0.8, 0.06));
    }
    for (const z of [-1, 1]) {
      // Alfiz: the rectangular frame painted round the arch.
      const top = crownY + 0.9;
      put(b.trim, at(cx, top, z * (D / 2 + 0.02), 2 * a + 1.8, 0.25, 0.06));
      for (const s of [-1, 1]) put(b.trim, at(cx + s * (a + 0.9), (top + 1.2) / 2, z * (D / 2 + 0.02), 0.25, top - 1.2, 0.06));
    }
  }

  // Cornice, walkway and crenellations on the main block.
  put(b.trim, at(0, H + 0.12, 0, P + 0.2, 0.24, D + 0.6));
  const nm = Math.max(2, Math.floor(P / GATE.merlonStep));
  for (let i = 0; i < nm; i++) {
    const mx = -P / 2 + (i + 0.5) * (P / nm);
    for (const z of [-1, 1]) put(b.body, at(mx, H + 0.7, z * (D / 2 - 0.25), 0.9, 0.9, 0.5));
  }

  // Vaulted pavilion over the arch: a small room, three dark arched openings, a long dome.
  const pw = Math.min(P * 0.7, 9);
  const pd = 3.6;
  const py = H + 0.24;
  const ph = 2.4;
  put(b.body, at(0, py + ph / 2, 0, pw, ph, pd));
  for (const z of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const ox = (i - 1) * (pw / 3);
      const w = Math.min(1.1, pw / 4);
      put(b.dark, at(ox, py + 0.2 + 0.7, z * (pd / 2 + 0.03), w, 1.4, 0.06));
      put(b.nicheTop, at(ox, py + 0.2 + 1.4 + w * 0.25, z * (pd / 2 + 0.03), w, w, 0.06));
    }
  }
  put(b.trim, at(0, py + ph + 0.1, 0, pw + 0.6, 0.2, pd + 0.6));
  // unitHemisphere scaled by 3.2 in y: base 0.8 below its centre, 1.6 tall.
  put(b.dome, at(0, py + ph + 0.2 + 0.8, 0, pw, 3.2, pd));
  put(b.finial, at(0, py + ph + 0.2 + 1.6 + 0.4, 0, 0.35, 0.8, 0.35));

  return L;
}
