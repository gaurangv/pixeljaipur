import { describe, expect, it } from 'vitest';
import { clipToRect, contentHull, decodeRle, insideConvex, viewSegments } from '../src/ui/minimap';

describe('minimap RLE', () => {
  it('decodes run-length pairs', () => {
    expect(decodeRle('3O2X1B', 6)).toBe('OOOXXB');
  });
  it('throws when the size is wrong (corrupt data)', () => {
    expect(() => decodeRle('3O', 4)).toThrow();
  });
});

type Pt = [number, number];
const diamond = (cx: number, cy: number, r: number): Pt[] => [[cx, cy - r], [cx + r, cy], [cx, cy + r], [cx - r, cy]];

describe('minimap view footprint', () => {
  // 4x4 map with content only in the middle 2x2 cells.
  const cells = 'OOOO' + 'OXXO' + 'OXBO' + 'OOOO';
  const hull = contentHull(cells, 4, 4);

  it('hull covers the content cells only', () => {
    expect(hull).toHaveLength(4);
    for (const p of hull) for (const v of p) expect(v === 1 || v === 3).toBe(true);
  });

  it('point in convex polygon works for either winding', () => {
    const sq: Pt[] = [[0, 0], [2, 0], [2, 2], [0, 2]];
    expect(insideConvex(sq, [1, 1])).toBe(true);
    expect(insideConvex([...sq].reverse(), [1, 1])).toBe(true);
    expect(insideConvex(sq, [3, 1])).toBe(false);
    expect(insideConvex(sq, [2, 1])).toBe(true);
  });

  it('a small view inside the map is drawn unchanged (all 4 edges)', () => {
    const segs = viewSegments(diamond(2, 2, 0.5), hull, 4, 4)!;
    expect(segs).toHaveLength(4);
  });

  it('a view containing the whole city draws nothing, even if it cuts the map corners', () => {
    // Diamond of radius 3.2 around the centre: edges cross the (empty) map corners, city inside.
    expect(viewSegments(diamond(2, 2, 3.2), hull, 4, 4)).toBeNull();
    expect(viewSegments(diamond(2, 2, 40), hull, 4, 4)).toBeNull();
  });

  it('a partly visible view is clipped to the map, with no segments along the frame', () => {
    // Big diamond centred off the right edge: covers the left of the map only partly.
    const segs = viewSegments(diamond(6, 2, 4.5), hull, 4, 4)!;
    expect(segs.length).toBeGreaterThan(0);
    for (const [a, b] of segs) {
      for (const [x, y] of [a, b]) {
        expect(x).toBeGreaterThanOrEqual(-1e-9);
        expect(x).toBeLessThanOrEqual(4 + 1e-9);
        expect(y).toBeGreaterThanOrEqual(-1e-9);
        expect(y).toBeLessThanOrEqual(4 + 1e-9);
      }
      const alongFrame = (a[0] === b[0] && (a[0] === 0 || a[0] === 4)) || (a[1] === b[1] && (a[1] === 0 || a[1] === 4));
      expect(alongFrame).toBe(false);
    }
  });

  it('clipToRect keeps an inside polygon and empties an outside one', () => {
    expect(clipToRect(diamond(2, 2, 1), 4, 4)).toHaveLength(4);
    expect(clipToRect(diamond(20, 20, 1), 4, 4)).toHaveLength(0);
    const all = clipToRect(diamond(2, 2, 100), 4, 4);
    expect(all.every(([x, y]) => x >= 0 && x <= 4 && y >= 0 && y <= 4)).toBe(true);
  });
});

describe('minimap stray corner lines', () => {
  const cells = 'OOOO' + 'OXXO' + 'OXBO' + 'OOOO';
  const hull = contentHull(cells, 4, 4);
  it('drops clipped edges that only cross the empty corners when another edge crosses the city', () => {
    // Clipped to the map this is: the frame, a vertical edge x = 2.5 through the city, and a
    // diagonal x + y = 0.8 across the empty top-left corner. Only the city edge survives.
    const view: Pt[] = [[0.8, 0], [2.5, 0], [2.5, 5], [-4.2, 5]];
    const segs = viewSegments(view, hull, 4, 4)!;
    expect(segs).toHaveLength(1);
    expect(segs[0][0][0]).toBeCloseTo(2.5);
    expect(segs[0][1][0]).toBeCloseTo(2.5);
  });
  it('keeps the edges when none cross the city (view off in an empty corner)', () => {
    const segs = viewSegments(diamond(0.3, 0.3, 0.2), hull, 4, 4)!;
    expect(segs).toHaveLength(4);
  });
});
