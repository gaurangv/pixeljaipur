import { describe, expect, it } from 'vitest';
import curated from '../data/bazaars.curated.json';
import { palette } from '../src/render/palette';
import {
  BAZAARS,
  BZ,
  bazaarStyle,
  chhatriAlong,
  describeBazaarBays,
  jharokhaRow,
  parseBazaars,
} from '../src/world/bazaars';
import type { FootprintFeature } from '../src/world/footprints';
import { PARAPET_H } from '../src/world/roofs';
import { describeShopHouse, FLOOR_H, GROUND_FLOOR_H } from '../src/world/shopHouse';

const rect = (id: string, extra: Partial<FootprintFeature['properties']> = {}, w = 12, d = 10): FootprintFeature => ({
  type: 'Feature',
  geometry: { type: 'Polygon', coordinates: [[[0, 0], [w, 0], [w, d], [0, d], [0, 0]]] },
  properties: { kind: 'building', id, front: [0, 1], ...extra },
});

describe('bazaar styles', () => {
  it('has the five PLAN bazaars with their trades', () => {
    expect([...BAZAARS.keys()].sort()).toEqual(['bapu', 'chandpol', 'johari', 'kishanpole', 'tripolia']);
    expect(bazaarStyle('johari')!.trade).toBe('jewellers');
    expect(bazaarStyle('bapu')!.trade).toBe('textiles');
    expect(bazaarStyle('tripolia')!.trade).toBe('utensils');
    expect(bazaarStyle('chandpol')!.trade).toBe('mixed');
    expect(bazaarStyle('kishanpole')!.trade).toBe('mixed');
    expect(bazaarStyle(undefined)).toBeUndefined();
    expect(bazaarStyle('nope')).toBeUndefined();
  });

  it('only uses palette colours in the curated file', () => {
    for (const b of curated.bazaars) {
      const used = [...b.facade.wall, b.facade.shutter, ...b.signs, ...(b.awnings ?? []), ...(b.goods ?? [])];
      for (const k of used) expect(k in palette, `${b.id}: ${k}`).toBe(true);
    }
  });

  it('falls back safely on bad values', () => {
    const s = parseBazaars({
      bazaars: [{ id: 'x', name: 'X', trade: 'fish', facade: { levels: 9, bay: 1, jharokha: 'odd', chhatriSpacing: 1, shutter: 'nope', wall: ['nope'] } }],
    }).get('x')!;
    expect(s.trade).toBe('mixed');
    expect(s.levels).toBe(5);
    expect(s.bay).toBeGreaterThanOrEqual(2.2);
    expect(s.jharokha).toBe('alternate');
    expect(s.shutter).toBe('bzShutter');
    expect(s.wall).toEqual(['bzPink']);
  });

  it('keeps the facade constants in step with shopHouse and roofs', () => {
    expect(BZ.groundH).toBe(GROUND_FLOOR_H);
    expect(BZ.floorH).toBe(FLOOR_H);
    expect(BZ.parapetH).toBe(PARAPET_H);
    expect(BZ.chhajjaY).toBeLessThan(GROUND_FLOOR_H);
    expect(BZ.otlaH + BZ.archRect).toBeLessThan(BZ.chhajjaY - 0.5);
  });
});

describe('jharokhaRow', () => {
  it('alternates and offsets by floor', () => {
    expect(jharokhaRow('alternate', 4, 1)).toEqual([true, false, true, false]);
    expect(jharokhaRow('alternate', 4, 2)).toEqual([false, true, false, true]);
  });
  it('puts one on every first-floor bay for "all"', () => {
    expect(jharokhaRow('all', 3, 1)).toEqual([true, true, true]);
    expect(jharokhaRow('all', 3, 2)).toEqual([true, false, true]);
  });
  it('pairs bays for "pairs"', () => {
    expect(jharokhaRow('pairs', 6, 1)).toEqual([true, true, false, false, true, true]);
  });
});

describe('chhatriAlong', () => {
  it('lands on multiples of the spacing along the street, across lot lines', () => {
    // Two lots side by side on a street running east (fronts on the south edge, a -> b east).
    const lot1 = chhatriAlong([0, 0], [30, 0], 10);
    const lot2 = chhatriAlong([30, 0], [62, 0], 10);
    expect(lot1).toEqual([10, 20]);
    expect(lot2).toEqual([10, 20, 30]); // 40, 50, 60 in street coords
  });
  it('gives the facing side (running the other way) the same street positions', () => {
    const t = chhatriAlong([62, 20], [30, 20], 10);
    const xs = t.map((d) => 62 - d);
    expect(xs).toEqual([60, 50, 40]);
  });
  it('skips short fronts and keeps off the corners', () => {
    expect(chhatriAlong([0, 0], [3, 0], 10)).toEqual([]);
    expect(chhatriAlong([9.5, 0], [19, 0], 10)).toEqual([]); // 10 is within the corner margin
  });
});

describe('describeBazaarBays', () => {
  const johari = bazaarStyle('johari')!;
  const bapu = bazaarStyle('bapu')!;
  it('is deterministic per building, edge and seed', () => {
    expect(describeBazaarBays(johari, 'gen/1', 0, 6)).toEqual(describeBazaarBays(johari, 'gen/1', 0, 6));
    const seeds = [1, 2, 3, 4, 5].map((s) => JSON.stringify(describeBazaarBays(bapu, 'gen/1', 0, 6, s)));
    expect(new Set(seeds).size).toBeGreaterThan(1);
  });
  it('gives jewellers a gold/silver board over every bay', () => {
    for (let i = 0; i < 20; i++) {
      for (const bay of describeBazaarBays(johari, `j/${i}`, 0, 5)) {
        expect(bay.sign).not.toBeNull();
        expect(johari.signs).toContain(bay.sign);
      }
    }
  });
  it('fills open bays with the trade goods and leaves shut ones empty', () => {
    let shut = 0;
    for (let i = 0; i < 40; i++) {
      for (const bay of describeBazaarBays(bapu, `b/${i}`, 0, 6)) {
        if (bay.shutter === 'closed') {
          shut++;
          expect(bay.goods).toEqual([]);
          expect(bay.awning).toBeNull();
        } else {
          expect(bay.goods.length).toBeGreaterThan(0);
          for (const g of bay.goods) expect(bapu.goods).toContain(g);
        }
      }
    }
    expect(shut).toBeGreaterThan(0);
  });
});

describe('describeShopHouse on a bazaar street', () => {
  it('gives the street its uniform storeys, wash and bay rhythm on the bazaar edge only', () => {
    const s = describeShopHouse(rect('gen/7', { bazaar: true, bazaarId: 'johari', bazaarFront: [0] }))!;
    expect(s.levels).toBe(3);
    expect(bazaarStyle('johari')!.wall).toContain(s.shade);
    expect(s.chhatri).toBeNull();
    const [onStreet, side] = s.fronts;
    expect(onStreet.bazaar).toBe('johari');
    expect(onStreet.bays).toBe(4); // 12 m / 3.0 m
    expect(onStreet.jharokhas).toEqual([jharokhaRow('alternate', 4, 1), jharokhaRow('alternate', 4, 2)]);
    expect(side.bazaar).toBeUndefined();
  });
  it('overrides mapped levels but leaves named buildings alone', () => {
    expect(describeShopHouse(rect('m', { levels: 5, bazaarId: 'bapu', bazaarFront: [0] }))!.levels).toBe(3);
    const named = describeShopHouse(rect('n', { levels: 5, name: 'Haveli', bazaarId: 'bapu', bazaarFront: [0] }))!;
    expect(named.levels).toBe(5);
    expect(named.fronts.every((f) => !f.bazaar)).toBe(true);
  });
  it('leaves untagged buildings exactly as before', () => {
    const a = describeShopHouse(rect('gen/9', { bazaar: true }))!;
    const b = describeShopHouse(rect('gen/9', { bazaar: true, bazaarId: 'unknown-street', bazaarFront: [0] }))!;
    expect(b).toEqual(a);
  });
});
