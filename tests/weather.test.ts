import { describe, expect, it } from 'vitest';
import { kindFromCode, parseKind, presetState, stateFromOpenMeteo, swayAmplitude, WEATHER_KINDS } from '../src/sky/weatherModel';
import { chipText, compass } from '../src/ui/weatherChip';

describe('WMO code -> weather state', () => {
  it('maps clear and cloudy skies by visibility', () => {
    expect(kindFromCode(0)).toBe('clear');
    expect(kindFromCode(3, 15000)).toBe('clear');
    expect(kindFromCode(1, 4000)).toBe('haze');
    expect(kindFromCode(0, 600, 0, 40)).toBe('haze'); // dry and thick: dust
    expect(kindFromCode(0, 600, 0, 95)).toBe('fog'); // humid and thick: fog
  });
  it('maps fog, drizzle, rain, showers and storms', () => {
    expect(kindFromCode(45)).toBe('fog');
    expect(kindFromCode(48)).toBe('fog');
    for (const c of [51, 53, 55, 56, 57, 61, 66, 80]) expect(kindFromCode(c)).toBe('drizzle');
    for (const c of [63, 65, 67, 81, 82, 95, 96, 99]) expect(kindFromCode(c)).toBe('rain');
    expect(kindFromCode(5)).toBe('haze');
  });
  it('lets precipitation override a clear code', () => {
    expect(kindFromCode(2, 20000, 0.2)).toBe('drizzle');
    expect(kindFromCode(2, 20000, 1.5)).toBe('rain');
  });
  it('builds a full state from an Open-Meteo current block', () => {
    const s = stateFromOpenMeteo({ weather_code: 65, wind_speed_10m: 8.3, wind_direction_10m: 225, precipitation: 6, visibility: 3000 });
    expect(s).toMatchObject({ kind: 'rain', wind: 8.3, windDirDeg: 225, source: 'live' });
    expect(s.rain).toBeGreaterThan(0.9);
    expect(s.crowd).toBeLessThan(0.5);
    const h = stateFromOpenMeteo({ weather_code: 0, wind_speed_10m: 3, wind_direction_10m: 370, precipitation: 0, visibility: 2500 });
    expect(h.kind).toBe('haze');
    expect(h.windDirDeg).toBe(10);
    expect(h.haze).toBeGreaterThan(0.6);
    expect(h.rain).toBe(0);
  });
});

describe('presets', () => {
  it('are deterministic per kind and seed', () => {
    for (const k of WEATHER_KINDS) {
      expect(presetState(k, 7)).toEqual(presetState(k, 7));
      expect(presetState(k, 7).kind).toBe(k);
    }
    expect(presetState('rain', 1).windDirDeg).not.toBe(presetState('rain', 2).windDirDeg);
  });
  it('honour a wind override', () => {
    expect(presetState('haze', 1, 12).wind).toBe(12);
  });
  it('only rain states are wet, only haze / fog states are hazy', () => {
    expect(presetState('clear', 1)).toMatchObject({ rain: 0, haze: 0, crowd: 1 });
    expect(presetState('rain', 1).rain).toBe(1);
    expect(presetState('fog', 1).haze).toBe(1);
    expect(presetState('haze', 1).rain).toBe(0);
  });
  it('parse only known kinds', () => {
    expect(parseKind('rain')).toBe('rain');
    expect(parseKind('snow')).toBeNull();
    expect(parseKind(null)).toBeNull();
  });
});

describe('wind and chip', () => {
  it('awnings stay still in a light breeze and cap in a gale', () => {
    expect(swayAmplitude(1)).toBe(0);
    expect(swayAmplitude(4)).toBeGreaterThan(0);
    expect(swayAmplitude(40)).toBe(0.45);
  });
  it('labels', () => {
    expect(compass(0)).toBe('N');
    expect(compass(230)).toBe('SW');
    expect(compass(-45)).toBe('NW');
    expect(chipText(presetState('rain', 3, 6))).toMatch(/^Monsoon rain · 6 m\/s [NESW]{1,2}$/);
  });
});
