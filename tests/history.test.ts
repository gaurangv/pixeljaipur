import { describe, expect, it } from 'vitest';
import { LANDMARKS } from '../src/landmarks';
import {
  historySwitchUrl,
  clampYear,
  eraFor,
  FOUNDED,
  historyState,
  isPink,
  LANDMARK_YEARS,
  landmarkRise,
  parseYear,
  PINK_YEAR,
  RISE_YEARS,
  TODAY,
  WASH_CENTRE,
  WASH_MAX,
  washProgress,
  washRadius,
  yearCaption,
} from '../src/stories/history';

describe('history: year -> landmarks', () => {
  it('knows a build year for every hand-built landmark', () => {
    for (const def of LANDMARKS) expect(LANDMARK_YEARS[def.id], def.id).toBeGreaterThanOrEqual(FOUNDED);
  });
  it('uses the known years', () => {
    expect(LANDMARK_YEARS).toMatchObject({ walls: 1727, cityPalace: 1727, jantarMantar: 1734, govindDevJi: 1735, isarlat: 1749, hawaMahal: 1799 });
  });
  it('Hawa Mahal is absent in 1750, rising in the 1790s, standing from 1799', () => {
    expect(landmarkRise('hawaMahal', 1750)).toBe(0);
    expect(landmarkRise('hawaMahal', 1799 - RISE_YEARS)).toBe(0);
    const mid = landmarkRise('hawaMahal', 1797);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(1);
    expect(landmarkRise('hawaMahal', 1799)).toBe(1);
    expect(landmarkRise('hawaMahal', TODAY)).toBe(1);
  });
  it('founding works stand from the first year', () => {
    expect(landmarkRise('walls', FOUNDED)).toBe(1);
    expect(landmarkRise('cityPalace', FOUNDED)).toBe(1);
    expect(landmarkRise('unknownThing', FOUNDED)).toBe(1);
  });
  it('1750 vs 1880', () => {
    const a = historyState(1750);
    expect(a.rise).toMatchObject({ jantarMantar: 1, govindDevJi: 1, isarlat: 1, hawaMahal: 0 });
    expect(a.wash).toBe(0);
    const b = historyState(1880);
    expect(Object.values(b.rise).every((k) => k === 1)).toBe(true);
    expect(b.wash).toBe(1);
    expect(historyState(1748).rise.isarlat).toBeLessThan(1);
  });
});

describe('history: the pink wash', () => {
  it('is off before 1876 and complete from 1877', () => {
    expect(washProgress(1875)).toBe(0);
    expect(washProgress(PINK_YEAR)).toBe(0);
    expect(washProgress(1876.5)).toBeCloseTo(0.5);
    expect(washProgress(1877)).toBe(1);
    expect(washProgress(TODAY)).toBe(1);
  });
  it('spreads outward from the City Palace', () => {
    expect(washRadius(0)).toBe(0);
    expect(washRadius(0.5)).toBeGreaterThan(0);
    expect(washRadius(0.5)).toBeLessThan(WASH_MAX);
    expect(washRadius(1)).toBeGreaterThan(WASH_MAX * 10); // everywhere, with margin for the ragged edge
    const [px, py] = WASH_CENTRE;
    expect(isPink(px + 50, py, 0.3)).toBe(true); // next to the palace: already pink
    expect(isPink(1807, -369, 0.3)).toBe(false); // Suraj Pol, far east: not yet
    expect(isPink(1807, -369, 1)).toBe(true);
    expect(isPink(px, py, 0)).toBe(true); // radius 0 still covers the centre point only
    expect(isPink(px + 1, py, 0)).toBe(false);
  });
  it('the wash radius grows monotonically', () => {
    let prev = -1;
    for (let p = 0; p <= 1; p += 0.05) {
      const r = washRadius(p);
      expect(r).toBeGreaterThanOrEqual(prev);
      prev = r;
    }
  });
});

describe('history: params and captions', () => {
  it('parses and clamps ?year=', () => {
    expect(parseYear('1800')).toBe(1800);
    expect(parseYear('1876.5')).toBe(1876.5);
    expect(parseYear('1500')).toBe(FOUNDED);
    expect(parseYear('3000')).toBe(TODAY);
    expect(parseYear('abc')).toBeNull();
    expect(parseYear(null)).toBeNull();
    expect(parseYear('')).toBeNull();
    expect(clampYear(NaN)).toBe(TODAY);
  });
  it('captions follow the milestones', () => {
    expect(eraFor(1730).year).toBe(1727);
    expect(eraFor(1800).year).toBe(1799);
    expect(yearCaption(1750)).toMatch(/^1750: .*Isarlat/);
    expect(yearCaption(1880)).toMatch(/Pink City/);
    expect(yearCaption(TODAY)).toMatch(/^Today/);
  });
});

describe('history from the painted city', () => {
  it('switches to the pixel city with the slider open and a way back, keeping the view hash', () => {
    const u = new URL(historySwitchUrl('https://x.test/pixeljaipur/?painted=1&seed=3#3/0/90/0', 'pixel'));
    expect(u.searchParams.get('painted')).toBeNull();
    expect(u.searchParams.get('history')).toBe('1');
    expect(u.searchParams.get('from')).toBe('painted');
    expect(u.searchParams.get('seed')).toBe('3');
    expect(u.hash).toBe('#3/0/90/0');
  });

  it('returns to the painted city and drops the history params', () => {
    const u = new URL(historySwitchUrl('https://x.test/?history=1&from=painted&year=1750#3/0/90/0', 'painted'));
    expect(u.searchParams.get('painted')).toBe('1');
    for (const k of ['history', 'from', 'year']) expect(u.searchParams.get(k)).toBeNull();
    expect(u.hash).toBe('#3/0/90/0');
  });
});
