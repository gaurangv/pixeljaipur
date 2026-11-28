import { describe, expect, it } from 'vitest';
import { formatHash, parseHash } from '../src/ui/urlState';

describe('url hash state', () => {
  it('round-trips a view', () => {
    const v = { zoom: 4, x: 25.26, y: -147.04, rot: 3 };
    expect(parseHash(formatHash(v))).toEqual({ zoom: 4, x: 25.3, y: -147, rot: 3 });
  });

  it('wraps rotation and rounds zoom', () => {
    expect(formatHash({ zoom: 3.4, x: 0, y: 0, rot: -1 })).toBe('#3/0/0/3');
  });

  it('round-trips a zoomed-out (negative) level', () => {
    expect(parseHash(formatHash({ zoom: -4, x: -300, y: 400, rot: 1 }))).toEqual({ zoom: -4, x: -300, y: 400, rot: 1 });
  });

  it('accepts a hash without rotation', () => {
    expect(parseHash('#2/10/20')).toEqual({ zoom: 2, x: 10, y: 20 });
  });

  it('carries an open info card id', () => {
    const h = formatHash({ zoom: 3, x: 37.1, y: 144.2, rot: 0, place: 'hawa-mahal' });
    expect(h).toBe('#3/37.1/144.2/0/hawa-mahal');
    expect(parseHash(h)).toEqual({ zoom: 3, x: 37.1, y: 144.2, rot: 0, place: 'hawa-mahal' });
    expect(parseHash('#3/1/2/0/<script>')).toBeNull();
  });

  it('rejects junk and out-of-range zoom', () => {
    expect(parseHash('#hello')).toBeNull();
    expect(parseHash('#0/1/2/0')).toEqual({ zoom: 0, x: 1, y: 2, rot: 0 }); // level 0 = overview
    expect(parseHash('#17/1/2/0')).toBeNull();
    expect(parseHash('#-5/1/2/0')).toBeNull();
    expect(parseHash('#99/1/2/0')).toBeNull();
    expect(parseHash('')).toBeNull();
  });
});
