import { describe, expect, it } from 'vitest';
import { blockType, courtyardFor, orientedBox, ruleLevels, signedArea, type BlockInput } from '../src/world/blockTypes';
import type { FootprintFeature } from '../src/world/footprints';
import { pointInRing, type Pt } from '../src/world/geometry';
import { describeRoof } from '../src/world/roofs';
import { describeShopHouse } from '../src/world/shopHouse';
import { describeShrine } from '../src/world/shrine';

const rectRing = (w: number, d: number, x = 0, y = 0): Pt[] => [[x, y], [x + w, y], [x + w, y + d], [x, y + d], [x, y]];
const feature = (id: string, ring: Pt[], extra: Partial<FootprintFeature['properties']> = {}): FootprintFeature => ({
  type: 'Feature',
  geometry: { type: 'Polygon', coordinates: [ring] },
  properties: { kind: 'building', id, front: [0], ...extra },
});
const input = (id: string, ring: Pt[], extra: Partial<BlockInput> = {}): BlockInput => ({
  id,
  ring,
  holes: 0,
  area: Math.abs(signedArea(ring)),
  fronts: 1,
  ...extra,
});

describe('orientedBox', () => {
  it('finds the long and short side of a rotated rectangle', () => {
    const a = Math.PI / 6;
    const r = rectRing(30, 12).map(([x, y]) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)] as Pt);
    const b = orientedBox(r);
    expect(b.length).toBeCloseTo(30);
    expect(b.depth).toBeCloseTo(12);
  });
});

describe('courtyardFor', () => {
  it('puts a clockwise courtyard well inside a big deep block', () => {
    const ring = rectRing(30, 22);
    const c = courtyardFor(ring)!;
    expect(c).not.toBeNull();
    expect(signedArea(c)).toBeLessThan(0);
    for (const [x, y] of c) {
      expect(pointInRing(x, y, ring)).toBe(true);
      expect(x).toBeGreaterThanOrEqual(4.5);
      expect(y).toBeGreaterThanOrEqual(4.5);
      expect(x).toBeLessThanOrEqual(25.5);
      expect(y).toBeLessThanOrEqual(17.5);
    }
  });

  it('refuses footprints too shallow for a ring of rooms around a court', () => {
    expect(courtyardFor(rectRing(40, 11))).toBeNull();
  });

  it('keeps the court out of an L-shaped notch', () => {
    const L: Pt[] = [[0, 0], [40, 0], [40, 20], [20, 20], [20, 40], [0, 40], [0, 0]];
    const c = courtyardFor(L);
    if (c) for (const [x, y] of c) expect(pointInRing(x, y, L)).toBe(true);
  });
});

describe('blockType', () => {
  it('is deterministic per id and seed', () => {
    const b = input('way/7', rectRing(28, 20));
    expect(blockType(b, 3)).toEqual(blockType(b, 3));
  });

  it('makes most big deep blocks havelis, never small or shallow ones', () => {
    let havelis = 0;
    for (let i = 0; i < 100; i++) if (blockType(input(`h${i}`, rectRing(28, 20))).type === 'haveli') havelis++;
    expect(havelis).toBeGreaterThan(60);
    for (let i = 0; i < 50; i++) {
      expect(blockType(input(`s${i}`, rectRing(12, 9))).type).not.toBe('haveli');
      expect(blockType(input(`t${i}`, rectRing(60, 8))).type).not.toBe('haveli');
    }
  });

  it('always makes OSM places of worship temples, and rule-picks only a few', () => {
    expect(blockType(input('w', rectRing(10, 8), { worship: 'hindu' })).type).toBe('temple');
    let temples = 0;
    for (let i = 0; i < 4000; i++) if (blockType(input(`lane${i}`, rectRing(10, 8))).type === 'temple') temples++;
    expect(temples).toBeGreaterThan(10);
    expect(temples).toBeLessThan(100);
    // never on main bazaar frontage, never without a street front
    for (let i = 0; i < 2000; i++) {
      expect(blockType(input(`baz${i}`, rectRing(10, 8), { bazaar: true })).type).not.toBe('temple');
      expect(blockType(input(`back${i}`, rectRing(10, 8), { fronts: 0 })).type).not.toBe('temple');
    }
  });
});

describe('ruleLevels', () => {
  const levelsOf = (n: number, extra: Partial<BlockInput>, type: Parameters<typeof ruleLevels>[1], ring = rectRing(12, 8)) =>
    new Set(Array.from({ length: n }, (_, i) => ruleLevels(input(`b${i}`, ring, extra), type)));

  it('uses mapped levels first', () => {
    expect(ruleLevels(input('m', rectRing(12, 8), { levels: 5 }), 'house')).toBe(5);
    expect(ruleLevels(input('m', rectRing(12, 8), { levels: 9 }), 'house')).toBe(6);
  });
  it('bazaar frontage 2-4, lanes 2-3, havelis 3-4, kiosks 1, small lane houses 2', () => {
    expect([...levelsOf(300, { bazaar: true }, 'house')].sort()).toEqual([2, 3, 4]);
    expect([...levelsOf(300, {}, 'house')].sort()).toEqual([2, 3]);
    expect([...levelsOf(300, {}, 'haveli', rectRing(28, 20))].sort()).toEqual([3, 4]);
    expect([...levelsOf(20, {}, 'kiosk', rectRing(4, 4))]).toEqual([1]);
    expect([...levelsOf(50, {}, 'house', rectRing(6, 5))]).toEqual([2]);
  });
});

describe('describeShopHouse with v2 types', () => {
  it('cuts the courtyard into a haveli and keeps roof clutter out of it', () => {
    // find a seed-stable haveli
    const ring = rectRing(30, 22);
    const id = Array.from({ length: 50 }, (_, i) => `hv${i}`).find((i) => describeShopHouse(feature(i, ring))!.type === 'haveli')!;
    const s = describeShopHouse(feature(id, ring))!;
    expect(s.courtyard).not.toBeNull();
    expect(s.rings).toHaveLength(2);
    expect(s.levels).toBeGreaterThanOrEqual(3);
    for (let seed = 1; seed <= 20; seed++) {
      const r = describeRoof(s, seed);
      for (const [x, y] of [...r.dishes, ...r.tanks.map((t) => t.at)]) expect(pointInRing(x, y, s.courtyard!)).toBe(false);
    }
  });

  it('turns a tagged place of worship into a lime-washed shrine front with a spire or dome', () => {
    const s = describeShopHouse(feature('way/42', rectRing(12, 9), { worship: 'hindu' }))!;
    expect(s.type).toBe('temple');
    expect(s.shade).toBe('genTempleWash');
    expect(s.fronts.every((f) => !f.arcade)).toBe(true);
    const sh = describeShrine(s)!;
    expect(['shikhara', 'chhatri']).toContain(sh.style);
    expect(pointInRing(sh.at[0], sh.at[1], s.rings[0])).toBe(true);
    const m = describeShopHouse(feature('way/43', rectRing(12, 9), { worship: 'muslim' }))!;
    expect(describeShrine(m)!.style).toBe('dome');
  });

  it('puts satellite dishes on many ordinary roofs, none on kiosks', () => {
    let withDish = 0;
    for (let i = 0; i < 200; i++) {
      const s = describeShopHouse(feature(`d${i}`, rectRing(14, 10), { levels: 3 }))!;
      if (describeRoof(s).dishes.length) withDish++;
    }
    expect(withDish).toBeGreaterThan(50);
    expect(withDish).toBeLessThan(150);
    const k = describeShopHouse(feature('k', rectRing(4, 4)))!;
    expect(describeRoof(k).dishes).toEqual([]);
  });
});
