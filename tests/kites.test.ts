import { describe, expect, it } from 'vitest';
import { parseIST, worldTime } from '../src/core/clock';
import {
  FESTIVAL_SHARE,
  NORMAL_SHARE,
  downwind,
  festivalWeight,
  kiteDensity,
  kitePosition,
  kiteRoof,
  selectFlyers,
  type Flyer,
} from '../src/actors/kites';
import type { ShopHouseSpec } from '../src/world/shopHouse';

const at = (s: string) => worldTime(parseIST(s)!);

/** A plain flat-roofed rectangle building (w x d metres at x0, y0). */
function house(id: string, x0: number, y0: number, w = 12, d = 10, extra: Partial<ShopHouseSpec> = {}): ShopHouseSpec {
  const ring: [number, number][] = [[x0, y0], [x0 + w, y0], [x0 + w, y0 + d], [x0, y0 + d], [x0, y0]];
  return {
    id, rings: [ring], levels: 3, height: 10.6, wall: 'terracotta', shade: 'terracotta', fronts: [], sides: [], chhatri: null,
    type: 'house', courtyard: null, ...extra,
  };
}
const city = (n: number) => Array.from({ length: n }, (_, i) => house(`way/${1000 + i}`, (i % 40) * 20, Math.floor(i / 40) * 20));

describe('kite selection', () => {
  it('is deterministic and keeps flyers on their roofs, at roof height', () => {
    const specs = city(800);
    const a = selectFlyers(specs, 7);
    const b = selectFlyers(specs, 7);
    expect(a).toEqual(b);
    expect(a.length).toBeGreaterThan(0);
    for (const f of a) {
      const s = specs.find((x) => f.id.startsWith(x.id))!;
      const [[x0, y0], , [x1, y1]] = s.rings[0];
      expect(f.x).toBeGreaterThan(x0 + 0.7);
      expect(f.x).toBeLessThan(x1 - 0.7);
      expect(f.y).toBeGreaterThan(y0 + 0.7);
      expect(f.y).toBeLessThan(y1 - 0.7);
      expect(f.z).toBe(s.height);
      expect(f.h).toBeLessThan(FESTIVAL_SHARE);
    }
    // a different seed picks other roofs
    expect(selectFlyers(specs, 8).map((f) => f.id)).not.toEqual(a.map((f) => f.id));
    // roughly the festival share of roofs, some with a kid holding the spool
    const roofs = a.filter((f) => !f.kid).length;
    expect(roofs / specs.length).toBeGreaterThan(FESTIVAL_SHARE * 0.5);
    expect(roofs / specs.length).toBeLessThan(FESTIVAL_SHARE * 1.5);
    const kids = a.filter((f) => f.kid);
    expect(kids.length).toBeGreaterThan(0);
    for (const k of kids) expect(a.some((f) => !f.kid && `${f.id}:kid` === k.id)).toBe(true);
  });

  it('skips small, low, temple and named roofs', () => {
    expect(kiteRoof(house('a', 0, 0))).toBe(true);
    expect(kiteRoof(house('a', 0, 0, 6, 6))).toBe(false); // 36 m²
    expect(kiteRoof(house('a', 0, 0, 12, 10, { levels: 1 }))).toBe(false);
    expect(kiteRoof(house('a', 0, 0, 12, 10, { type: 'temple' }))).toBe(false);
    expect(kiteRoof(house('a', 0, 0, 12, 10, { faith: 'hindu' }))).toBe(false);
    expect(kiteRoof(house('a', 0, 0), new Set(['a']))).toBe(false);
  });
});

describe('when kites fly', () => {
  it('has none at night, before 08:00 on ordinary days, or after 18:30', () => {
    expect(kiteDensity(at('2026-03-10T21:00'))).toBe(0);
    expect(kiteDensity(at('2026-03-10T02:00'))).toBe(0);
    expect(kiteDensity(at('2026-03-10T07:30'))).toBe(0);
    expect(kiteDensity(at('2026-03-10T18:45'))).toBe(0);
    expect(kiteDensity(at('2026-01-14T21:00'))).toBe(0);
    expect(kiteDensity(at('2026-01-14T05:00'))).toBe(0); // the festival waits for sunrise
  });

  it('peaks in the late afternoon, and on Makar Sankranti (14 January) above any ordinary day', () => {
    const d = (s: string) => kiteDensity(at(s));
    expect(d('2026-03-10T16:30')).toBeCloseTo(NORMAL_SHARE);
    expect(d('2026-03-10T16:30')).toBeGreaterThan(d('2026-03-10T10:00'));
    expect(d('2026-01-14T08:00')).toBeGreaterThan(d('2026-03-10T08:00')); // festival: from sunrise
    const peak = d('2026-01-14T16:00');
    expect(peak).toBeCloseTo(FESTIVAL_SHARE, 2);
    expect(peak).toBeGreaterThan(d('2026-01-13T16:00'));
    expect(peak).toBeGreaterThan(d('2026-01-15T16:00'));
    for (let day = 0; day < 365; day += 3) {
      const t = new Date(parseIST('2026-01-01T16:00')!.getTime() + day * 86_400_000);
      expect(kiteDensity(worldTime(t))).toBeLessThanOrEqual(peak);
    }
    expect(festivalWeight(14)).toBe(1);
    expect(festivalWeight(20)).toBe(0);
  });

  it('brings everything down in rain', () => {
    expect(kiteDensity(at('2026-01-14T16:00'), 1)).toBe(0);
    expect(kiteDensity(at('2026-03-10T16:30'), 0.35)).toBe(0);
    expect(kiteDensity(at('2026-03-10T16:30'), 0.2)).toBeGreaterThan(0); // a few drops: still up
  });
});

describe('kite flight', () => {
  const f: Flyer = {
    id: 'x', x: 10, y: 20, z: 9, h: 0.01, look: 0, kid: false, colour: 2, dist: 30, height: 30, amp: 5, period: 9,
    loop: 2, loopPeriod: 5, divePeriod: 40, ph: [0.3, 1.1, 2.2, 4],
  };

  it('flies downwind of the flyer and well above the roof', () => {
    for (const windDirDeg of [0, 90, 200, 270, 315])
      for (let t = 0; t < 120; t += 1.7) {
        const k = kitePosition(f, t, { windDirDeg, wind: 3 });
        const [dx, dy] = downwind(windDirDeg);
        const along = (k.x - f.x) * dx + (k.y - f.y) * dy;
        expect(along).toBeGreaterThan(15);
        expect(k.z - f.z).toBeGreaterThan(12);
        expect(Math.abs(k.roll)).toBeLessThanOrEqual(0.45);
      }
    // the default light westerly blows towards the east
    const [ex, ey] = downwind(270);
    expect(ex).toBeCloseTo(1);
    expect(ey).toBeCloseTo(0);
  });

  it('depends on time only (shot mode is deterministic)', () => {
    const w = { windDirDeg: 270, wind: 2 };
    expect(kitePosition(f, 1234.5, w)).toEqual(kitePosition(f, 1234.5, w));
    expect(kitePosition(f, 1234.5, w)).not.toEqual(kitePosition(f, 1240, w));
  });
});
