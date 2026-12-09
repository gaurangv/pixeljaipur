import { describe, expect, it } from 'vitest';
import { parseIST, worldTime } from '../src/core/clock';
import { birdActivity, makeCheels, ROOST_SHARE, roostSites } from '../src/actors/roosts';
import { Flock } from '../src/actors/pigeons';
import { PARAPET_H } from '../src/world/roofs';
import type { ShopHouseSpec } from '../src/world/shopHouse';

const at = (s: string) => worldTime(parseIST(s)!);

function house(id: string, x0: number, y0: number, extra: Partial<ShopHouseSpec> = {}): ShopHouseSpec {
  const ring: [number, number][] = [[x0, y0], [x0 + 12, y0], [x0 + 12, y0 + 10], [x0, y0 + 10], [x0, y0]];
  return {
    id, rings: [ring], levels: 3, height: 10.6, wall: 'terracotta', shade: 'terracotta', fronts: [{ edge: 0 } as ShopHouseSpec['fronts'][number]], sides: [], chhatri: null,
    type: 'house', courtyard: null, ...extra,
  };
}
const city = (n: number) => Array.from({ length: n }, (_, i) => house(`way/${1000 + i}`, (i % 40) * 20, Math.floor(i / 40) * 20));

describe('rooftop roosts', () => {
  it('picks a seeded few roofs and perches the birds on their parapet', () => {
    const specs = city(2000);
    const a = roostSites(specs, 3);
    expect(roostSites(specs, 3)).toEqual(a);
    expect(a.length / specs.length).toBeGreaterThan(ROOST_SHARE * 0.6);
    expect(a.length / specs.length).toBeLessThan(ROOST_SHARE * 1.4);
    for (const s of a) {
      const b = specs.find((x) => x.id === s.key)!;
      const [[x0, y0], , [x1, y1]] = b.rings[0];
      expect(s.perches.length).toBeGreaterThanOrEqual(4);
      expect(s.perches.length).toBeLessThanOrEqual(10);
      for (const p of s.perches) {
        expect(p.z).toBeCloseTo(b.height + PARAPET_H);
        expect(p.x).toBeGreaterThanOrEqual(x0);
        expect(p.x).toBeLessThanOrEqual(x1);
        // on the street-front parapet (edge 0, the south side), just outside the ring
        expect(p.y).toBeCloseTo(y0 - 0.09, 5);
        expect(y1).toBeGreaterThan(y0);
      }
    }
    expect(roostSites(specs, 4).map((s) => s.key)).not.toEqual(a.map((s) => s.key));
  });

  it('needs a street front to perch on', () => {
    expect(roostSites(city(2000).map((h) => ({ ...h, fronts: [] })), 3)).toEqual([]);
  });

  it('skips kiosks and single-storey roofs', () => {
    const specs = city(2000).map((s, i) => ({ ...s, ...(i % 2 ? { levels: 1 } : { type: 'kiosk' as const }) }));
    expect(roostSites(specs, 3)).toEqual([]);
  });

  it('a roost flock takes off, circles its roof and lands back on its perches', () => {
    const site = roostSites(city(400), 3)[0];
    const f = new Flock(site, { seed: 3 });
    expect(f.birds.length).toBe(site.perches.length);
    expect(f.burst()).toBe(true);
    let maxZ = 0;
    for (let i = 0; i < 30 * 30; i++) {
      f.step(1 / 30);
      for (const b of f.birds) maxZ = Math.max(maxZ, b.z);
    }
    expect(maxZ).toBeGreaterThan(site.height[0] - 1);
    expect(f.flying).toBe(0);
    f.birds.forEach((b, i) => expect([b.x, b.y, b.z]).toEqual([site.perches[i].x, site.perches[i].y, site.perches[i].z]));
  });
});

describe('bird activity', () => {
  it('is quiet at night, livelier at dusk than by day', () => {
    expect(birdActivity(at('2026-03-10T01:00'))).toBe(0);
    expect(birdActivity(at('2026-03-10T12:00'))).toBe(1);
    expect(birdActivity(at('2026-03-10T18:20'))).toBeGreaterThan(1);
  });
  it('seeds the soaring cheels', () => {
    expect(makeCheels(5, 6)).toEqual(makeCheels(5, 6));
    for (const c of makeCheels(5, 6)) expect(c.z).toBeGreaterThan(30);
  });
});

describe('hidden roofs', () => {
  it('skips a low building inside a taller one (a part in a haveli court)', () => {
    const big = house('way/big', 0, 0, { height: 14 });
    big.rings = [[[-20, -20], [900, -20], [900, 900], [-20, 900], [-20, -20]]];
    const inner = city(400).map((h) => ({ ...h, height: 7 }));
    expect(roostSites([big, ...inner], 3)).toEqual([]);
    // the same buildings in the open do roost
    expect(roostSites(inner, 3).length).toBeGreaterThan(0);
  });
});
