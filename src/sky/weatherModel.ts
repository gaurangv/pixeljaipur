import { hashString, mulberry32 } from '../world/rng';

/*
 * Weather model (pure, no three.js): Open-Meteo current conditions -> one of five scene
 * states, plus seeded presets for ?weather= and screenshots.
 */

export type WeatherKind = 'clear' | 'haze' | 'drizzle' | 'rain' | 'fog';
export const WEATHER_KINDS: readonly WeatherKind[] = ['clear', 'haze', 'drizzle', 'rain', 'fog'];

export interface WeatherState {
  kind: WeatherKind;
  /** Rain streak density and ground wetness, 0..1. */
  rain: number;
  /** Haze / fog strength, 0..1 (distance-faded tint). */
  haze: number;
  /** Wind speed at 10 m, m/s. */
  wind: number;
  /** Direction the wind blows FROM, degrees clockwise from north. */
  windDirDeg: number;
  /** Share of pedestrians out (rain keeps people under the arcades). */
  crowd: number;
  /** Where the state came from. */
  source: 'preset' | 'live' | 'fallback';
}

/** Open-Meteo `current` block (the fields we ask for). */
export interface OpenMeteoCurrent {
  weather_code: number;
  wind_speed_10m: number;
  wind_direction_10m: number;
  precipitation: number;
  visibility?: number;
  relative_humidity_2m?: number;
}

export const OPEN_METEO_URL =
  'https://api.open-meteo.com/v1/forecast?latitude=26.92&longitude=75.82' +
  '&current=weather_code,wind_speed_10m,wind_direction_10m,precipitation,visibility,relative_humidity_2m' +
  '&wind_speed_unit=ms&timezone=Asia%2FKolkata';

/** Visibility (m) under which a dry sky reads as dust haze / as fog. */
export const HAZE_VIS = 6000;
export const FOG_VIS = 1000;

/** Fixed look per state (wind and crowd vary; these don't). */
const LOOK: Record<WeatherKind, { rain: number; haze: number; crowd: number }> = {
  clear: { rain: 0, haze: 0, crowd: 1 },
  haze: { rain: 0, haze: 0.6, crowd: 1 },
  drizzle: { rain: 0.35, haze: 0.25, crowd: 0.7 },
  rain: { rain: 1, haze: 0.4, crowd: 0.35 },
  fog: { rain: 0, haze: 1, crowd: 0.8 },
};

/** WMO weather code (+ visibility, precipitation) -> scene state. */
export function kindFromCode(code: number, visibility = 20000, precipitation = 0, humidity = 50): WeatherKind {
  if (code >= 95) return 'rain'; // thunderstorm
  if (code >= 80) return code === 80 ? 'drizzle' : 'rain'; // showers: slight / moderate+
  if (code >= 71) return 'drizzle'; // snow and grains: never in Jaipur; treat as light wet
  if (code >= 61) return code === 61 || code === 66 ? 'drizzle' : 'rain';
  if (code >= 51) return 'drizzle';
  if (code === 45 || code === 48) return 'fog';
  if (code >= 4 && code <= 9) return 'haze'; // WMO 4677 haze / smoke / dust
  // Clear to overcast: let precipitation and visibility decide.
  if (precipitation >= 0.5) return 'rain';
  if (precipitation > 0) return 'drizzle';
  if (visibility < FOG_VIS) return humidity >= 85 ? 'fog' : 'haze';
  if (visibility < HAZE_VIS) return 'haze';
  return 'clear';
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Full state from an Open-Meteo `current` block. */
export function stateFromOpenMeteo(c: OpenMeteoCurrent): WeatherState {
  const kind = kindFromCode(c.weather_code, c.visibility ?? 20000, c.precipitation ?? 0, c.relative_humidity_2m ?? 50);
  const look = LOOK[kind];
  let haze = look.haze;
  // Thicker haze the lower the visibility (dry states only).
  if ((kind === 'haze' || kind === 'fog') && c.visibility !== undefined) {
    haze = clamp(1.15 - c.visibility / HAZE_VIS, kind === 'fog' ? 0.8 : 0.35, 1);
  }
  let rain = look.rain;
  if (kind === 'rain') rain = clamp(0.55 + (c.precipitation ?? 0) / 8, 0.55, 1);
  return {
    kind,
    rain,
    haze,
    wind: clamp(Number.isFinite(c.wind_speed_10m) ? c.wind_speed_10m : 0, 0, 30),
    windDirDeg: ((c.wind_direction_10m % 360) + 360) % 360 || 0,
    crowd: look.crowd,
    source: 'live',
  };
}

/** Typical wind (m/s) per preset. */
const PRESET_WIND: Record<WeatherKind, number> = { clear: 2, haze: 4.5, drizzle: 4, rain: 7, fog: 0.8 };

/** Seeded preset for ?weather= (and the chip). Same kind + seed -> same state. */
export function presetState(kind: WeatherKind, seed: number, wind?: number): WeatherState {
  const rng = mulberry32(hashString(`weather:${kind}:${seed}`));
  const look = LOOK[kind];
  const w = wind ?? PRESET_WIND[kind] * (0.85 + 0.3 * rng());
  return {
    kind,
    rain: look.rain,
    haze: look.haze,
    wind: Math.round(w * 10) / 10,
    windDirDeg: Math.floor(rng() * 360),
    crowd: look.crowd,
    source: 'preset',
  };
}

export function parseKind(s: string | null | undefined): WeatherKind | null {
  return s && (WEATHER_KINDS as readonly string[]).includes(s) ? (s as WeatherKind) : null;
}

/** Awning sway at the outer edge (m) for a wind speed; 0 below a light breeze. */
export function swayAmplitude(wind: number): number {
  return wind < 2.5 ? 0 : Math.min(0.6, 0.07 * wind);
}

export const LABELS: Record<WeatherKind, string> = {
  clear: 'Clear',
  haze: 'Dust haze',
  drizzle: 'Drizzle',
  rain: 'Monsoon rain',
  fog: 'Fog',
};

/** One-word labels for the compact chip in the time panel. */
export const SHORT_LABELS: Record<WeatherKind, string> = {
  clear: 'Clear',
  haze: 'Haze',
  drizzle: 'Drizzle',
  rain: 'Rain',
  fog: 'Fog',
};
