import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { CLOTH, MODELS, PAINT } from '../src/actors/render';
import type { VehicleKind } from '../src/actors/sim';
import { cameraBasis } from '../src/render/camera';
import {
  CELL_PX,
  GRID_DEG,
  HEADINGS,
  PAINT_COUNT,
  SHEET_PX,
  SHEETS,
  headingDeg,
  headingIndex,
  headingOffsetDeg,
  nearestAvailable,
  sheetPxToScreen,
  variantFor,
} from '../src/paint/spriteSheets';
import { depthPull, footprintHalf, headingTable } from '../src/paint/paintedActors';

const dir = (deg: number): [number, number] => [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];
const KINDS = Object.keys(HEADINGS) as VehicleKind[];

describe('headings', () => {
  it('put the street grid exactly on a heading (16 and 32)', () => {
    for (const n of [16, 32]) {
      expect(headingOffsetDeg(n)).toBeCloseTo(9);
      for (const g of [GRID_DEG, GRID_DEG + 90, GRID_DEG + 180, GRID_DEG + 270]) {
        const k = headingIndex(n, ...dir(g));
        expect(headingDeg(n, k)).toBeCloseTo(g % 360, 9);
      }
    }
  });

  it('round-trips every heading and picks the nearest one', () => {
    for (const n of [16, 32])
      for (let k = 0; k < n; k++) {
        expect(headingIndex(n, ...dir(headingDeg(n, k)))).toBe(k);
        const step = 360 / n;
        expect(headingIndex(n, ...dir(headingDeg(n, k) + 0.49 * step))).toBe(k);
        expect(headingIndex(n, ...dir(headingDeg(n, k) - 0.49 * step))).toBe(k);
      }
  });

  it('wraps around 0° / 360°', () => {
    // heading 0 is 9°, heading 15 is 346.5°: 359° and -2° are nearer to 9° than to 346.5°
    expect(headingIndex(16, ...dir(359))).toBe(0);
    expect(headingIndex(16, ...dir(-2))).toBe(0);
    expect(headingIndex(16, ...dir(-3))).toBe(15);
    expect(headingIndex(16, ...dir(350))).toBe(15);
    // 32: heading 0 is 9°, heading 31 is 357.75° (midpoint 3.375°)
    expect(headingIndex(32, ...dir(3.5))).toBe(0);
    expect(headingIndex(32, ...dir(3.2))).toBe(31);
    expect(headingIndex(32, ...dir(-3))).toBe(31);
  });

  it('falls back to the nearest available heading, wrapping', () => {
    const avail = Array.from({ length: 32 }, (_, k) => k % 2 === 0); // only the -h0 half
    expect(nearestAvailable(32, 4, avail)).toBe(4);
    expect([2, 4]).toContain(nearestAvailable(32, 3, avail));
    expect([30, 0]).toContain(nearestAvailable(32, 31, avail));
    expect(nearestAvailable(16, 5, new Array(16).fill(false))).toBe(-1);
    const one = new Array(16).fill(false);
    one[15] = true;
    expect(nearestAvailable(16, 0, one)).toBe(15);
  });
});

describe('sheets', () => {
  it('has 20 sheets with unique ids, cells inside the 1024 px sheet, anchors on cell centres', () => {
    expect(SHEETS).toHaveLength(20);
    expect(new Set(SHEETS.map((s) => s.id)).size).toBe(SHEETS.length);
    for (const s of SHEETS) {
      expect(s.cells).toHaveLength(16);
      for (const c of s.cells) {
        expect(c.x).toBeGreaterThanOrEqual(0);
        expect(c.y).toBeGreaterThanOrEqual(0);
        expect(c.x + c.w).toBeLessThanOrEqual(SHEET_PX);
        expect(c.y + c.h).toBeLessThanOrEqual(SHEET_PX);
        expect(c.ax > c.x && c.ax < c.x + CELL_PX && c.ay > c.y && c.ay < c.y + CELL_PX).toBe(true);
        expect(Number.isInteger(c.ax) && Number.isInteger(c.ay)).toBe(true);
      }
      const rects = new Set(s.cells.map((c) => `${c.x},${c.y}`));
      expect(rects.size).toBe(16);
    }
  });

  it('covers every heading of every variant exactly once (32-heading kinds over two sheets)', () => {
    const byVariant = new Map<string, number[]>();
    for (const s of SHEETS) byVariant.set(s.variant, [...(byVariant.get(s.variant) ?? []), ...s.cells.map((c) => c.k)]);
    for (const [v, ks] of byVariant) {
      const n = HEADINGS[SHEETS.find((s) => s.variant === v)!.kind];
      expect([...ks].sort((a, b) => a - b)).toEqual(Array.from({ length: n }, (_, k) => k));
    }
    expect(SHEETS.filter((s) => s.kind === 'bus').map((s) => s.id)).toEqual(['bus-0-h0', 'bus-0-h1']);
  });

  it('fits every model inside its cell with a margin, at every heading', () => {
    const { right, up } = cameraBasis(0);
    for (const s of SHEETS) {
      for (const c of s.cells) {
        const [hx, hy] = dir(c.deg);
        // offset of the ground point from the cell centre, px (x right, y down)
        const ox = c.ax - (c.x + CELL_PX / 2), oy = c.ay - (c.y + CELL_PX / 2);
        let ext = 0;
        for (const [along, lat, y0, len, h, w] of MODELS[s.kind])
          for (const da of [-len / 2, len / 2])
            for (const dl of [-w / 2, w / 2])
              for (const y of [y0, y0 + h]) {
                const a = along + da, l = lat + dl;
                const p = new Vector3(hx * a - hy * l, y, -(hy * a + hx * l)); // relative to the ground point
                ext = Math.max(ext, Math.abs(p.dot(right) / s.mpp + ox), Math.abs(-p.dot(up) / s.mpp + oy));
              }
        expect(ext, `${s.id} k=${c.k}`).toBeLessThan(CELL_PX / 2 - 8);
      }
    }
  });

  it('maps sheet px to screen metres around the sheet centre', () => {
    const s = SHEETS[0];
    expect(sheetPxToScreen(s, SHEET_PX / 2, SHEET_PX / 2)).toEqual([0, 0]);
    const [x, y] = sheetPxToScreen(s, 0, 0);
    expect(x).toBeCloseTo((-SHEET_PX / 2) * s.mpp);
    expect(y).toBeCloseTo((SHEET_PX / 2) * s.mpp);
  });
});

describe('variants', () => {
  it('mirror render.ts paint lists', () => {
    for (const k of KINDS) expect(PAINT[k].length, k).toBe(PAINT_COUNT[k]);
  });

  it('map every paint x cloth draw to an existing sheet, deterministically', () => {
    const variants = new Set(SHEETS.map((s) => s.variant));
    for (const k of KINDS)
      for (let p = 0; p < PAINT[k].length; p++)
        for (let c = 0; c < CLOTH.length; c++) {
          const v = variantFor(k, p, c);
          expect(variants.has(v.id), v.id).toBe(true);
          expect(variantFor(k, p, c)).toEqual(v);
          // the sprite keeps the vehicle's paint colour
          expect(PAINT[k][v.paint]).toBe(PAINT[k][p]);
        }
  });

  it('gives riders two outfits per paint where they show, one fixed outfit for scooters, none otherwise', () => {
    expect(variantFor('eRickshaw', 1, 4).id).toBe('eRickshaw-1a');
    expect(variantFor('eRickshaw', 1, 5).id).toBe('eRickshaw-1b');
    expect(variantFor('cycleRickshaw', 0, 3).outfit).toBe('b');
    expect(variantFor('scooter', 3, 0)).toEqual({ id: 'scooter-3', kind: 'scooter', paint: 3, outfit: 'b' });
    expect(variantFor('scooter', 3, 7).id).toBe('scooter-3');
    expect(variantFor('auto', 0, 9)).toEqual({ id: 'auto-0', kind: 'auto', paint: 0, outfit: null });
    expect(variantFor('cow', 1, 0).id).toBe('cow-0'); // the two white coats share a sheet
    expect(variantFor('cow', 2, 0).id).toBe('cow-2');
  });
});

describe('runtime lookup', () => {
  it('fills missing headings from the nearest painted cell', () => {
    const cells = [0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30].map((k) => ({ variant: 'bus-0', n: 32, k }));
    const t = headingTable(cells).get('bus-0')!;
    expect(t.n).toBe(32);
    expect(t.cell[4]).toBe(2);
    expect([cells[1].k, cells[2].k]).toContain(cells[t.cell[3]].k);
    for (let k = 0; k < 32; k++) expect(t.cell[k]).toBeGreaterThanOrEqual(0);
  });

  it('pulls the depth plane to the footprint edge nearest the camera', () => {
    const [a, b] = footprintHalf('bus');
    expect(a).toBeCloseTo(5);
    expect(b).toBeCloseTo(1.26);
    const cos30 = Math.cos(Math.PI / 6);
    expect(depthPull(a, b, Math.SQRT1_2, -Math.SQRT1_2)).toBeCloseTo(a * cos30); // driving at the camera
    expect(depthPull(a, b, Math.SQRT1_2, Math.SQRT1_2)).toBeCloseTo(b * cos30); // crossing the view
    expect(footprintHalf('camelCart')[0]).toBeCloseTo(3.475);
  });
});
