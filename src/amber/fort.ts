import type { PaletteKey } from '../render/palette';
import { Kit, unitArch, unitBox, type Side } from './kit';
import { groundHeight } from './terrain';

/*
 * Amber Fort (Amer), hand-built in the project's style (p4-amber). Data coords (x east, y north),
 * metres, heights above the lake. The palace climbs the slope above Maota Lake in four
 * terraces, honey sandstone with cream and marble pavilions:
 *
 *   T1 Jaleb Chowk      the great lower court, arcaded ranges, Suraj Pol up the elephant ramp
 *   T2 Diwan-i-Aam      the open hall of public audience (red sandstone columns, marble roof),
 *                       with the painted Ganesh Pol at the back of the court
 *   T3 palace court     Sheesh Mahal (Jai Mandir, mirror work) facing Sukh Niwas across a
 *                       charbagh garden
 *   T4 Man Singh palace the oldest, tallest block round a court with a baradari pavilion
 *
 * Proportions are compressed (the real complex is ~2x larger) so the island fits one view.
 * Change the constants, not the code.
 */

export const FORT = {
  t1: { x0: -70, x1: -15, y0: -24, y1: 22, top: 13 },
  t2: { x0: -15, x1: 46, y0: -24, y1: 18, top: 17 },
  t3: { x0: -15, x1: 50, y0: 18, y1: 72, top: 22 },
  t4: { x0: -70, x1: -15, y0: 22, y1: 76, top: 26 },
  /** Elephant ramp: from the parking up to Suraj Pol on T1's west face. */
  ramp: { x0: -86, x1: -78, y0: -42, y1: -6 },
  storey: 3.3,
} as const;

/** Bounding rect of the fort (data coords), for keeping trees and scrub out. */
export const FORT_BOX = { x0: -90, x1: 54, y0: -46, y1: 80 } as const;

type Rect = { x0: number; x1: number; y0: number; y1: number };

/** Terrace platform: a retaining wall block buried into the hill, with paving and a band. */
function terrace(k: Kit, r: Rect, top: number, paving: PaletteKey = 'amberStoneLight') {
  k.box('amberStone', r.x0, r.x1, r.y0, r.y1, -3, top - 0.3);
  k.box(paving, r.x0 + 0.3, r.x1 - 0.3, r.y0 + 0.3, r.y1 - 0.3, top - 0.3, top, false);
  // Weathered base course and a string course on the exposed faces.
  k.box('amberStoneShade', r.x0 - 0.2, r.x1 + 0.2, r.y0 - 0.2, r.y1 + 0.2, -3, Math.min(top - 4, 3), false);
  k.box('amberStoneShade', r.x0 - 0.15, r.x1 + 0.15, r.y0 - 0.15, r.y1 + 0.15, top - 1.4, top - 1.0, false);
}

/** Small dark windows in rows on an outward face (blind arcade look), with optional night glow. */
function windows(k: Kit, side: Side, f: number, u0: number, u1: number, z0: number, rows: number, step: number, glow: number[] | null, every = 3.2) {
  const n = Math.max(1, Math.floor((u1 - u0) / every));
  for (let r = 0; r < rows; r++) {
    for (let i = 0; i < n; i++) {
      const u = u0 + (i + 0.5) * ((u1 - u0) / n);
      const z = z0 + r * step + 0.9;
      k.arch('amberOpening', side, f, u, z, 0.9, 1.6, 0.1);
      if (glow && (i * 7 + r * 3) % 5 < 2) glow.push(...glowAt(side, f, u, z));
    }
  }
}

/** Glow pane just proud of a window (x, y, z, w, d, h in data coords). */
function glowAt(side: Side, f: number, u: number, z: number): number[] {
  const o = side === 'S' || side === 'W' ? -0.14 : 0.14;
  const ns = side === 'S' || side === 'N';
  return ns ? [u, f + o, z + 0.55, 0.7, 0.06, 1.1] : [f + o, u, z + 0.55, 0.06, 0.7, 1.1];
}

/**
 * Arcaded ranges round a court: four blocks `depth` deep inside rect r (outer edge = r),
 * `storeys` high from z0. Arches face the court, windows face out; crenelled parapets on top.
 * `gaps` leave openings (side + centre + width) for gates.
 */
function ranges(
  k: Kit,
  r: Rect,
  z0: number,
  depth: number,
  storeys: number,
  glow: number[],
  gaps: { side: Side; at: number; w: number }[] = [],
  wall: PaletteKey = 'amberStone',
) {
  const h = storeys * FORT.storey;
  const top = z0 + h;
  const blocks: { side: Side; rect: Rect }[] = [
    { side: 'S', rect: { x0: r.x0, x1: r.x1, y0: r.y0, y1: r.y0 + depth } },
    { side: 'N', rect: { x0: r.x0, x1: r.x1, y0: r.y1 - depth, y1: r.y1 } },
    { side: 'W', rect: { x0: r.x0, x1: r.x0 + depth, y0: r.y0 + depth, y1: r.y1 - depth } },
    { side: 'E', rect: { x0: r.x1 - depth, x1: r.x1, y0: r.y0 + depth, y1: r.y1 - depth } },
  ];
  for (const { side, rect } of blocks) {
    const ns = side === 'S' || side === 'N';
    const along: [number, number] = ns ? [rect.x0, rect.x1] : [rect.y0, rect.y1];
    // Split the block around gaps on this side.
    const cuts = gaps.filter((g) => g.side === side).sort((a, b) => a.at - b.at);
    const pieces: [number, number][] = [];
    let u = along[0];
    for (const g of cuts) {
      pieces.push([u, g.at - g.w / 2]);
      u = g.at + g.w / 2;
    }
    pieces.push([u, along[1]]);
    for (const [u0, u1] of pieces) {
      if (u1 - u0 < 1) continue;
      const pr: Rect = ns ? { ...rect, x0: u0, x1: u1 } : { ...rect, y0: u0, y1: u1 };
      k.box(wall, pr.x0, pr.x1, pr.y0, pr.y1, z0, top);
      // Storey bands.
      for (let s = 1; s <= storeys; s++) k.box('amberStoneShade', pr.x0 - 0.1, pr.x1 + 0.1, pr.y0 - 0.1, pr.y1 + 0.1, z0 + s * FORT.storey - 0.25, z0 + s * FORT.storey, false);
      // Court side (inward) gets arcades; outer side small windows.
      const inward: Side = { S: 'N', N: 'S', W: 'E', E: 'W' }[side] as Side;
      const outward = side;
      const fIn = { N: pr.y1, S: pr.y0, E: pr.x1, W: pr.x0 }[inward];
      const fOut = { N: pr.y1, S: pr.y0, E: pr.x1, W: pr.x0 }[outward];
      const n = Math.max(1, Math.floor((u1 - u0) / 3.4));
      for (let s = 0; s < storeys; s++) {
        for (let i = 0; i < n; i++) {
          const uu = u0 + (i + 0.5) * ((u1 - u0) / n);
          k.arch('amberOpening', inward, fIn, uu, z0 + s * FORT.storey + 0.2, 2.0, 2.6, 0.12);
        }
      }
      windows(k, outward, fOut, u0 + 1, u1 - 1, z0, storeys, FORT.storey, glow);
      // Parapet: lighter coping plus crenels on the outer edge.
      k.box('amberStoneLight', pr.x0 - 0.2, pr.x1 + 0.2, pr.y0 - 0.2, pr.y1 + 0.2, top, top + 0.3);
      const e = { S: [pr.x0, pr.y0, pr.x1, pr.y0], N: [pr.x0, pr.y1, pr.x1, pr.y1], W: [pr.x0, pr.y0, pr.x0, pr.y1], E: [pr.x1, pr.y0, pr.x1, pr.y1] }[outward];
      k.crenels('amberStoneLight', e[0], e[1], e[2], e[3], top + 0.3, 1.5, 0.7, 0.8, 0.45);
    }
  }
  // Corner chhatris.
  const d = Math.min(depth * 0.7, 4.5);
  for (const [x, y] of [[r.x0 + d / 2 + 0.3, r.y0 + d / 2 + 0.3], [r.x1 - d / 2 - 0.3, r.y0 + d / 2 + 0.3], [r.x0 + d / 2 + 0.3, r.y1 - d / 2 - 0.3], [r.x1 - d / 2 - 0.3, r.y1 - d / 2 - 0.3]]) {
    k.chhatri(x, y, d, top + 0.3);
  }
  return top;
}

/** A gate tower: tall block with a big arch, a jharokha balcony and chhatris on the roof. */
function gate(k: Kit, x: number, y: number, w: number, d: number, z0: number, h: number, face: Side, glow: number[]) {
  k.boxC('amberStone', x, y, w, d, z0, z0 + h);
  k.boxC('amberStoneLight', x, y, w + 0.6, d + 0.6, z0 + h, z0 + h + 0.4);
  const ns = face === 'S' || face === 'N';
  const f = { S: y - d / 2, N: y + d / 2, E: x + d / 2, W: x - d / 2 }[face];
  const u = ns ? x : y;
  // Lime frame round the arch, then the dark arch itself.
  k.arch('amberCream', face, f, u, z0, w * 0.5, h * 0.55, 0.1);
  k.arch('amberOpening', face, f, u, z0, w * 0.4, h * 0.5, 0.2);
  // Jharokha balcony above.
  k.onFace(unitBox, 'amberCream', face, f, u, z0 + h * 0.66, w * 0.35, h * 0.2, 1.0, true);
  k.arch('amberOpening', face, f, u, z0 + h * 0.68, w * 0.18, h * 0.14, 1.1);
  glow.push(...glowAt(face, f + (face === 'S' || face === 'W' ? -1 : 1), u, z0 + h * 0.68));
  const cd = Math.min(w, d) * 0.32;
  for (const s of [-1, 1]) {
    const cx = ns ? x + s * (w / 2 - cd / 2 - 0.3) : x;
    const cy = ns ? y : y + s * (w / 2 - cd / 2 - 0.3);
    k.chhatri(cx, cy, cd, z0 + h + 0.4);
  }
  k.parapet('amberStoneLight', 'amberStoneLight', x - w / 2, f, x + w / 2, f, z0 + h + 0.4, 0.5, 0.4);
}

/** Painted Ganesh Pol: a three-storey gate with the fresco facade facing the Diwan-i-Aam court. */
function ganeshPol(k: Kit, z0: number, glow: number[]) {
  const x0 = 6;
  const x1 = 30;
  const y0 = 18;
  const y1 = 26;
  const h = 15;
  const cx = (x0 + x1) / 2;
  k.box('amberStone', x0, x1, y0, y1, z0, z0 + h);
  // Painted facade: framed panels in green, blue and red with gold borders.
  k.box('amberCream', x0 + 0.5, x1 - 0.5, y0 - 0.12, y0, z0 + 0.6, z0 + h - 0.4, false);
  const cols: PaletteKey[] = ['amberFrescoGreen', 'amberFrescoBlue', 'amberFrescoRed', 'amberFrescoBlue', 'amberFrescoGreen'];
  const pw = (x1 - x0 - 2) / cols.length;
  for (let r = 0; r < 3; r++) {
    for (let i = 0; i < cols.length; i++) {
      const u = x0 + 1 + (i + 0.5) * pw;
      if (i === 2 && r < 2) continue; // the great arch
      const z = z0 + 1 + r * 4.4;
      k.onFace(unitBox, 'amberFrescoGold', 'S', y0 - 0.1, u, z, pw * 0.86, 3.6, 0.1);
      k.onFace(unitBox, cols[(i + r) % cols.length], 'S', y0 - 0.2, u, z + 0.3, pw * 0.66, 3.0, 0.1);
      k.arch('amberCream', 'S', y0 - 0.3, u, z + 0.8, pw * 0.36, 1.9, 0.08);
    }
  }
  // The great arch with a gold frame, and Ganesha's panel above it.
  k.arch('amberFrescoGold', 'S', y0 - 0.15, cx, z0, 6.2, 8.6, 0.12);
  k.arch('amberOpening', 'S', y0 - 0.25, cx, z0, 5.0, 8.0, 0.14);
  k.onFace(unitBox, 'amberFrescoRed', 'S', y0 - 0.3, cx, z0 + 9.1, 2.6, 2.4, 0.1);
  k.onFace(unitBox, 'amberFrescoGold', 'S', y0 - 0.4, cx, z0 + 9.6, 1.2, 1.3, 0.1);
  // Jharokha balconies flanking the upper storey.
  for (const s of [-1, 1]) {
    const u = cx + s * 7.5;
    k.onFace(unitBox, 'amberCream', 'S', y0, u, z0 + 10, 2.4, 2.6, 1.2, true);
    k.dome('amberCream', u, y0 - 0.6, 1.3, z0 + 12.6, 0.9);
    k.arch('amberOpening', 'S', y0 - 1.25, u, z0 + 10.4, 1.2, 1.8, 0.06);
  }
  k.box('amberStoneLight', x0 - 0.3, x1 + 0.3, y0 - 0.3, y1 + 0.3, z0 + h, z0 + h + 0.4);
  // Suhag Mandir on top: a latticed pavilion with a curved (bangaldar) roof and chhatris.
  const sz = z0 + h + 0.4;
  k.box('amberCream', x0 + 4, x1 - 4, y0 + 1.5, y1 - 1, sz, sz + 3.6);
  for (let i = 0; i < 7; i++) k.arch('amberOpening', 'S', y0 + 1.5, x0 + 5 + i * ((x1 - x0 - 10) / 6), sz + 0.4, 1.0, 2.4, 0.08);
  glow.push(...glowAt('S', y0 + 1.5, cx, sz + 0.5));
  k.put(unitArch, 'amberCream', cx, (y0 + y1) / 2 + 0.25, sz + 3.6 + 0.9, y1 - y0 - 2, x1 - x0 - 7, 3.6, Math.PI / 2);
  k.finial('amberFrescoGold', cx, (y0 + y1) / 2, sz + 5.4, 1.4);
  for (const s of [-1, 1]) k.chhatri(cx + s * 10, y0 + 2.2, 3.2, sz);
  k.crenels('amberStoneLight', x0, y0 - 0.1, x1, y0 - 0.1, z0 + h + 0.4, 1.4, 0.6, 0.7, 0.4);
}

/** Diwan-i-Aam: open hall on a plinth, a double row of red sandstone columns, marble roof. */
function diwanIAam(k: Kit, z0: number) {
  const x0 = 10;
  const x1 = 40;
  const y0 = -19;
  const y1 = -5;
  const pz = z0 + 1.2;
  k.box('amberStoneShade', x0 - 1, x1 + 1, y0 - 1, y1 + 1, z0, pz);
  k.box('amberMarble', x0 - 0.6, x1 + 0.6, y0 - 0.6, y1 + 0.6, pz - 0.2, pz, false);
  const ch = 5.2;
  const col = (x: number, y: number, c: PaletteKey) => {
    k.boxC(c, x, y, 0.75, 0.75, pz, pz + ch);
    k.boxC('amberMarble', x, y, 1.05, 1.05, pz + ch - 0.45, pz + ch, false);
    k.boxC('amberMarble', x, y, 1.0, 1.0, pz, pz + 0.35, false);
  };
  const nx = 10;
  for (let i = 0; i <= nx; i++) {
    const x = x0 + (i * (x1 - x0)) / nx;
    for (const y of [y0, y1]) {
      col(x, y, 'amberRedStone');
      col(x, y + (y === y0 ? 1.3 : -1.3), 'amberRedStone');
    }
  }
  for (let j = 1; j < 4; j++) {
    const y = y0 + (j * (y1 - y0)) / 4;
    for (const x of [x0, x1]) {
      col(x, y, 'amberRedStone');
      col(x + (x === x0 ? 1.3 : -1.3), y, 'amberRedStone');
    }
  }
  // Back wall (the hall's north side is closed) and the roof.
  k.box('amberStone', x0 + 2, x1 - 2, y1 - 0.6, y1, pz, pz + ch);
  const rz = pz + ch;
  k.box('amberStoneLight', x0 - 1.4, x1 + 1.4, y0 - 1.4, y1 + 1.4, rz, rz + 0.25, true); // chhajja eave
  k.box('amberMarble', x0 - 0.4, x1 + 0.4, y0 - 0.4, y1 + 0.4, rz + 0.25, rz + 1.3);
  // Pierced parapet and kiosks on the roof corners.
  for (const [ax, ay, bx, by] of [[x0 - 0.4, y0 - 0.4, x1 + 0.4, y0 - 0.4], [x1 + 0.4, y0 - 0.4, x1 + 0.4, y1 + 0.4], [x0 - 0.4, y1 + 0.4, x1 + 0.4, y1 + 0.4], [x0 - 0.4, y0 - 0.4, x0 - 0.4, y1 + 0.4]]) {
    k.crenels('amberMarble', ax, ay, bx, by, rz + 1.3, 1.2, 0.6, 0.6, 0.35);
  }
  for (const [x, y] of [[x0 + 0.8, y0 + 0.8], [x1 - 0.8, y0 + 0.8], [x0 + 0.8, y1 - 0.8], [x1 - 0.8, y1 - 0.8]]) k.chhatri(x, y, 2.6, rz + 1.3, 'amberMarble', 'amberMarble');
}

/** Sheesh Mahal (Jai Mandir): a marble colonnade facing east over the garden, mirror work behind it, Jas Mandir above. */
function sheeshMahal(k: Kit, z0: number, glow: number[]) {
  const x0 = -15;
  const x1 = 1;
  const y0 = 24;
  const y1 = 68;
  const fh = 5.6;
  // Back mass and the mirror-work hall.
  k.box('amberStone', x0, x1 - 4, y0, y1, z0, z0 + fh);
  k.box('amberMirror', x1 - 4.1, x1 - 3.9, y0 + 3, y1 - 3, z0 + 0.6, z0 + fh - 0.6, false);
  // Little mirror glints: a grid of cream niches on the mirror wall.
  for (let i = 0; i < 14; i++) for (let r = 0; r < 2; r++) k.onFace(unitBox, 'amberMarble', 'E', x1 - 3.9, y0 + 4.5 + i * 2.75, z0 + 1.2 + r * 2.2, 0.8, 1.1, 0.06);
  // Floor and the scalloped colonnade: twin marble columns with arches between.
  k.box('amberMarble', x1 - 4, x1, y0, y1, z0, z0 + 0.4, false);
  const n = 12;
  for (let i = 0; i <= n; i++) {
    const y = y0 + 1 + (i * (y1 - y0 - 2)) / n;
    k.boxC('amberMarble', x1 - 0.5, y - 0.3, 0.5, 0.5, z0 + 0.4, z0 + fh - 1.2);
    k.boxC('amberMarble', x1 - 0.5, y + 0.3, 0.5, 0.5, z0 + 0.4, z0 + fh - 1.2);
  }
  k.box('amberMarble', x1 - 4, x1 + 0.4, y0, y1, z0 + fh - 1.2, z0 + fh);
  for (let i = 0; i < n; i++) {
    const y = y0 + 1 + ((i + 0.5) * (y1 - y0 - 2)) / n;
    k.arch('amberStoneLight', 'E', x1 + 0.4, y, z0 + fh - 1.6, 2.6, 1.4, 0.08);
  }
  k.box('amberStoneLight', x0 - 0.3, x1 + 1.2, y0 - 0.3, y1 + 0.3, z0 + fh, z0 + fh + 0.3); // chhajja
  // Jas Mandir above: a smaller cream pavilion with jaali windows and a curved roof.
  const uz = z0 + fh + 0.3;
  k.box('amberCream', x0 + 1, x1 - 3, y0 + 8, y1 - 8, uz, uz + 4.4);
  for (let i = 0; i < 8; i++) {
    const y = y0 + 10 + (i * (y1 - y0 - 20)) / 7;
    k.arch('amberOpening', 'E', x1 - 3, y, uz + 0.6, 1.2, 2.6, 0.08);
    if (i % 3 === 1) glow.push(...glowAt('E', x1 - 3, y, uz + 0.6));
  }
  k.put(unitArch, 'amberCream', (x0 + x1 - 2) / 2, (y0 + y1) / 2, uz + 4.4 + 0.9, x1 - x0 - 4, y1 - y0 - 16, 3.6);
  k.parapet('amberStoneLight', 'amberStoneLight', x1 + 1.2, y0, x1 + 1.2, y1, z0 + fh + 0.3, 0.6, 0.35);
  for (const y of [y0 + 3, y1 - 3]) k.chhatri(x0 + 5, y, 3.6, z0 + fh + 0.3);
  k.finial('amberFrescoGold', (x0 + x1 - 2) / 2, (y0 + y1) / 2, uz + 6.2, 1.4);
}

/** Sukh Niwas: a single-storey hall facing west over the garden. */
function sukhNiwas(k: Kit, z0: number) {
  const x0 = 36;
  const x1 = 50;
  const y0 = 26;
  const y1 = 66;
  const h = 5.2;
  k.box('amberStone', x0 + 3, x1, y0, y1, z0, z0 + h);
  k.box('amberCream', x0, x0 + 3, y0, y1, z0, z0 + 0.4, false);
  for (let i = 0; i <= 10; i++) k.boxC('amberCream', x0 + 0.5, y0 + 1 + (i * (y1 - y0 - 2)) / 10, 0.6, 0.6, z0 + 0.4, z0 + h - 1);
  k.box('amberCream', x0, x0 + 3, y0, y1, z0 + h - 1, z0 + h);
  for (let i = 0; i < 10; i++) k.arch('amberOpening', 'W', x0 + 3, y0 + 1 + ((i + 0.5) * (y1 - y0 - 2)) / 10, z0 + 0.6, 1.8, 3.0, 0.1);
  k.box('amberStoneLight', x0 - 0.8, x1 + 0.3, y0 - 0.3, y1 + 0.3, z0 + h, z0 + h + 0.3);
  k.parapet('amberStoneLight', 'amberStoneLight', x0 - 0.8, y0, x0 - 0.8, y1, z0 + h + 0.3, 0.6, 0.35);
  for (const y of [y0 + 4, (y0 + y1) / 2, y1 - 4]) k.chhatri(x0 + 7, y, 3.4, z0 + h + 0.3);
}

/** Charbagh between Sheesh Mahal and Sukh Niwas: four star beds, water channels, a fountain. */
function charbagh(k: Kit, z0: number) {
  const x0 = 3;
  const x1 = 34;
  const y0 = 28;
  const y1 = 64;
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  k.box('amberGrass', x0, x1, y0, y1, z0, z0 + 0.15, false);
  // Channels on the cross axes.
  k.boxC('amberWaterNoon', cx, cy, x1 - x0, 1.2, z0, z0 + 0.22, false);
  k.boxC('amberWaterNoon', cx, cy, 1.2, y1 - y0, z0, z0 + 0.22, false);
  k.boxC('amberMarble', cx, cy, x1 - x0, 2.2, z0, z0 + 0.18, false);
  k.boxC('amberMarble', cx, cy, 2.2, y1 - y0, z0, z0 + 0.18, false);
  k.cyl('amberMarble', cx, cy, 2.4, z0, z0 + 0.6);
  k.cyl('amberWaterNoon', cx, cy, 1.8, z0, z0 + 0.66, false);
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const bx = cx + sx * (x1 - x0) / 4;
      const by = cy + sy * (y1 - y0) / 4;
      star(k, bx, by, 6, z0 + 0.15, 'amberHedge', 'amberSaffron');
    }
  }
}

/** A star bed: two hedged squares (one turned 45°) with a flower fill. */
export function star(k: Kit, x: number, y: number, s: number, z0: number, hedge: PaletteKey, fill: PaletteKey) {
  for (const yaw of [0, Math.PI / 4]) {
    k.put(unitBox, hedge, x, y, z0 + 0.3, s, s, 0.6, yaw, false);
    k.put(unitBox, fill, x, y, z0 + 0.38, s * 0.72, s * 0.72, 0.6, yaw, false);
  }
}

/** Man Singh palace: tall ranges round a court with a baradari pavilion in the middle. */
function manSinghPalace(k: Kit, z0: number, glow: number[]) {
  const r = FORT.t4;
  const top = ranges(k, { x0: r.x0, x1: r.x1, y0: r.y0, y1: r.y1 }, z0, 8, 4, glow, [], 'amberStone');
  // Corner towers rising above the ranges.
  for (const [x, y] of [[r.x0 + 4, r.y1 - 4], [r.x1 - 4, r.y1 - 4]]) {
    k.boxC('amberStone', x, y, 8, 8, top, top + 4);
    k.boxC('amberStoneLight', x, y, 8.6, 8.6, top + 4, top + 4.3);
    k.dome('amberCream', x, y, 3.4, top + 4.3, 3.2);
    k.finial('amberFrescoGold', x, y, top + 7.4, 1.4);
  }
  // Baradari: 12-pillared pavilion with a dome.
  const cx = (r.x0 + r.x1) / 2;
  const cy = (r.y0 + r.y1) / 2;
  k.boxC('amberStoneShade', cx, cy, 14, 14, z0, z0 + 1);
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 4; j++) {
      if (i > 0 && i < 3 && j > 0 && j < 3) continue;
      k.boxC('amberCream', cx - 5 + i * (10 / 3), cy - 5 + j * (10 / 3), 0.7, 0.7, z0 + 1, z0 + 5);
    }
  }
  k.boxC('amberStoneLight', cx, cy, 13, 13, z0 + 5, z0 + 5.5);
  k.dome('amberCream', cx, cy, 4, z0 + 5.5, 3.6);
  k.finial('amberFrescoGold', cx, cy, z0 + 9, 1.6);
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) k.chhatri(cx + sx * 5, cy + sy * 5, 2.4, z0 + 5.5);
  return top;
}

/** Elephant (Amber's famous ride up the ramp): grey body, red saddle cloth, howdah. */
export function elephant(k: Kit, x: number, y: number, z0: number, yaw: number) {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const P = (fx: number, fy: number) => [x + fx * c - fy * s, y + fx * s + fy * c] as const;
  const part = (colour: PaletteKey, fx: number, fy: number, z: number, l: number, w: number, h: number) => {
    const [px, py] = P(fx, fy);
    k.put(unitBox, colour, px, py, z + h / 2, l, w, h, yaw);
  };
  for (const fx of [-0.8, 0.8]) for (const fy of [-0.5, 0.5]) part('amberElephant', fx, fy, z0, 0.6, 0.6, 1.4);
  part('amberElephant', 0, 0, z0 + 1.3, 2.8, 1.6, 1.5);
  part('amberElephant', 1.7, 0, z0 + 1.6, 1.0, 1.2, 1.2);
  part('amberElephant', 2.25, 0, z0 + 0.6, 0.35, 0.35, 1.3); // trunk
  part('amberElephantCloth', 0, 0, z0 + 2.2, 1.8, 1.75, 0.7);
  part('amberFrescoGold', -0.1, 0, z0 + 2.8, 1.2, 1.3, 0.6); // howdah
}

export interface FortParts {
  kit: Kit;
  /** Night glow panes [x, y, z, w, d, h] (data coords, z = centre height). */
  glow: number[];
}

/** Build the whole fort into `k`. */
export function buildFort(k: Kit): number[] {
  const glow: number[] = [];
  const { t1, t2, t3, t4 } = FORT;
  terrace(k, t1, t1.top);
  terrace(k, t2, t2.top);
  terrace(k, t3, t3.top);
  terrace(k, t4, t4.top);

  // Blind arcades and windows on the terrace faces that rise above the lake.
  for (const t of [t1, t2]) windows(k, 'S', t.y0, t.x0 + 3, t.x1 - 3, t.top - 8, 2, 3.4, glow, 4.4);
  windows(k, 'W', t1.x0, t1.y0 + 3, -9, t1.top - 8, 2, 3.4, glow, 4.4);
  windows(k, 'E', t2.x1, t2.y0 + 3, t2.y1 - 2, t2.top - 8, 2, 3.4, glow, 4.4);
  for (const t of [t1, t2]) k.box('amberStoneLight', t.x0 - 0.5, t.x1 + 0.5, t.y0 - 0.6, t.y0 + 1, t.top - 1.0, t.top - 0.75, false);

  // T1 Jaleb Chowk: two-storey arcades round the court, Suraj Pol in the west range.
  ranges(k, t1, t1.top, 6, 2, glow, [{ side: 'W', at: 0, w: 10 }, { side: 'E', at: -2, w: 8 }]);
  gate(k, t1.x0 + 2, 0, 12, 9, t1.top, 12, 'W', glow);
  k.box('amberStoneShade', t1.x0 + 8, t1.x1 - 8, t1.y0 + 8, t1.y1 - 8, t1.top, t1.top + 0.12, false); // court paving

  // Singh Pol: stair gate from Jaleb Chowk up to the Diwan-i-Aam court.
  gate(k, t1.x1 + 2, -2, 8, 7, t2.top - 4, 10, 'W', glow);
  for (let i = 0; i < 4; i++) k.box('amberStoneLight', t1.x1 - 6 + i * 1.2, t1.x1 - 4.8 + i * 1.2, -5, 1, t1.top, t1.top + i + 1, false);

  // T2: Diwan-i-Aam on the front edge, Ganesh Pol at the back, parapet along the lake side.
  diwanIAam(k, t2.top);
  ganeshPol(k, t2.top, glow);
  // A low range along T2's east side.
  k.box('amberStone', t2.x1 - 6, t2.x1, t2.y0 + 2, t2.y1, t2.top, t2.top + 6.6);
  windows(k, 'E', t2.x1, t2.y0 + 3, t2.y1 - 1, t2.top, 2, FORT.storey, glow);
  for (let i = 0; i < 9; i++) k.arch('amberOpening', 'W', t2.x1 - 6, t2.y0 + 4 + i * 4, t2.top + 0.3, 2, 2.8);
  k.box('amberStoneLight', t2.x1 - 6.2, t2.x1 + 0.2, t2.y0 + 1.8, t2.y1 + 0.2, t2.top + 6.6, t2.top + 6.9);
  k.crenels('amberStoneLight', t2.x1, t2.y0 + 2, t2.x1, t2.y1, t2.top + 6.9, 1.5, 0.7, 0.8, 0.45);

  // Lake-side parapets on the terrace fronts, with corner bastions and chhatris.
  k.parapet('amberStoneLight', 'amberStoneLight', t2.x0, t2.y0, t2.x1, t2.y0, t2.top, 1.0, 0.5);
  for (const [x, y, top] of [[t1.x0, t1.y0, t1.top], [t2.x1, t2.y0, t2.top], [t3.x1, t3.y1, t3.top]] as const) {
    k.cyl('amberStone', x, y, 4.2, -3, top + 1);
    k.cyl('amberStoneShade', x, y, 4.35, top - 1.4, top - 1.0);
    k.chhatri(x, y, 4.4, top + 1);
  }

  // T3 palace court.
  sheeshMahal(k, t3.top, glow);
  sukhNiwas(k, t3.top);
  charbagh(k, t3.top);
  k.box('amberStone', t3.x0, t3.x1, t3.y1 - 5, t3.y1, t3.top, t3.top + 2 * FORT.storey);
  windows(k, 'S', t3.y1 - 5, t3.x0 + 2, t3.x1 - 2, t3.top, 2, FORT.storey, glow);
  k.box('amberStoneLight', t3.x0 - 0.2, t3.x1 + 0.2, t3.y1 - 5.2, t3.y1 + 0.2, t3.top + 2 * FORT.storey, t3.top + 2 * FORT.storey + 0.3);
  k.crenels('amberStoneLight', t3.x0, t3.y1, t3.x1, t3.y1, t3.top + 2 * FORT.storey + 0.3, 1.5, 0.7, 0.8, 0.45);

  // T4 Man Singh palace.
  manSinghPalace(k, t4.top, glow);

  // Elephant ramp: stepped flights with a parapet, up to Suraj Pol.
  const rp = FORT.ramp;
  const steps = 12;
  for (let i = 0; i < steps; i++) {
    const ya = rp.y0 + (i * (rp.y1 - rp.y0)) / steps;
    const yb = rp.y0 + ((i + 1) * (rp.y1 - rp.y0)) / steps;
    const top = 1.2 + ((i + 1) * (t1.top - 1.2)) / steps;
    k.box('amberStone', rp.x0, rp.x1, ya, yb, -2, top);
    k.box('amberStoneLight', rp.x0 + 0.5, rp.x1 - 0.2, ya, yb, top, top + 0.1, false);
    k.box('amberStoneShade', rp.x0, rp.x0 + 0.5, ya, yb, top, top + 1);
  }
  k.box('amberStone', rp.x0, t1.x0, rp.y1, 6, -2, t1.top); // landing at the gate
  k.box('amberStoneLight', rp.x0 + 0.3, t1.x0, rp.y1 + 0.3, 5.7, t1.top, t1.top + 0.1, false);
  k.parapet('amberStoneShade', 'amberStoneLight', rp.x0, rp.y1, rp.x0, 6, t1.top, 1, 0.5);
  elephant(k, (rp.x0 + rp.x1) / 2, rp.y0 + 10, 1.2 + (4 * (t1.top - 1.2)) / steps, Math.PI / 2);
  elephant(k, (rp.x0 + rp.x1) / 2, rp.y0 + 22, 1.2 + (8 * (t1.top - 1.2)) / steps, Math.PI / 2);

  return glow;
}

/** Ground height clamp used by builders that sit things on the slope. */
export const ground = (x: number, y: number) => Math.max(0, groundHeight(x, y));
