import { describe, expect, it } from 'vitest';
import toursData from '../data/tours.json';
import index from '../data/build/walled/index.json';
import { bounds } from '../src/world/base';
import { moveMs, parseHHMM, scrubHours, stepStop, stopLabel, tourFromParams, validateTours, type ToursFile } from '../src/stories/tours';

const file = toursData as ToursFile;
const tours = file.tours;

describe('tours.json', () => {
  it('is valid and every stop is inside the walled city', () => {
    const b = bounds((index as unknown as { boundary: [number, number][] }).boundary);
    expect(validateTours(file, b)).toEqual([]);
  });
  it('has the two Phase 4 tours', () => {
    const pink = tours.find((t) => t.id === 'pink-city')!;
    expect(pink.stops.map((s) => s.place)).toEqual(['hawa-mahal', 'city-palace-jaipur', 'jantar-mantar-jaipur', 'govind-dev-ji-temple', 'sanganeri-gate']);
    const day = tours.find((t) => t.id === 'badi-chaupar')!;
    // Same spot, time runs forward through the day.
    expect(new Set(day.stops.map((s) => `${s.x},${s.y}`)).size).toBe(1);
    const hours = day.stops.map((s) => parseHHMM(s.time)!);
    expect([...hours].sort((a, b) => a - b)).toEqual(hours);
    expect(hours[0]).toBeLessThan(7.5);
    expect(hours.at(-1)).toBeGreaterThan(19);
  });
  it('catches broken stops', () => {
    const bad: ToursFile = { version: 1, tours: [{ id: 'x', title: 'X', blurb: '', stops: [{ x: 0, y: 0, title: '', text: ['one'], time: '25:00', rot: 5 }] }] };
    expect(validateTours(bad).length).toBeGreaterThanOrEqual(4);
  });
});

describe('tour helpers', () => {
  const pink = tours[0];
  it('deep links are 1-based and clamped', () => {
    expect(tourFromParams(new URLSearchParams('tour=pink-city&stop=2'), tours)?.index).toBe(1);
    expect(tourFromParams(new URLSearchParams('tour=pink-city'), tours)?.index).toBe(0);
    expect(tourFromParams(new URLSearchParams('tour=pink-city&stop=99'), tours)?.index).toBe(pink.stops.length - 1);
    expect(tourFromParams(new URLSearchParams('tour=pink-city&stop=-3'), tours)?.index).toBe(0);
    expect(tourFromParams(new URLSearchParams('tour=nope'), tours)).toBeNull();
    expect(tourFromParams(new URLSearchParams(''), tours)).toBeNull();
  });
  it('steps stop at the ends', () => {
    expect(stepStop(pink, 0, -1)).toBeNull();
    expect(stepStop(pink, 0, 1)).toBe(1);
    expect(stepStop(pink, pink.stops.length - 1, 1)).toBeNull();
    expect(stopLabel(pink, 1)).toBe('Stop 2 of 5');
  });
  it('cuts under reduced motion, eases longer for longer hops', () => {
    expect(moveMs(500, true)).toBe(0);
    expect(moveMs(10, false)).toBeGreaterThanOrEqual(700);
    expect(moveMs(1500, false)).toBeGreaterThan(moveMs(100, false));
    expect(moveMs(1e6, false)).toBeLessThanOrEqual(2600);
  });
  it('parses times', () => {
    expect(parseHHMM('06:50')).toBeCloseTo(6 + 50 / 60);
    expect(parseHHMM('24:00')).toBeNull();
    expect(parseHHMM('7.30')).toBeNull();
  });
  it('scrubs time forward, wrapping past midnight', () => {
    expect(scrubHours(6, 12, 0)).toBe(6);
    expect(scrubHours(6, 12, 1)).toBe(12);
    expect(scrubHours(6, 12, 0.5)).toBeCloseTo(9);
    expect(scrubHours(20, 6, 1)).toBeCloseTo(6);
    expect(scrubHours(20, 6, 0.5)).toBeCloseTo(1); // through midnight, not back through noon
  });
});
