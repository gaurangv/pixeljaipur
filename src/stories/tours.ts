/**
 * Tours (p4-stories): scripted camera stops with short narration cards, from data/tours.json.
 * Pure helpers only (tested in tests/tours.test.ts); the player UI is src/ui/tourPlayer.ts.
 */

export interface TourStop {
  /** Camera target, data metres (x east, y north). */
  x: number;
  y: number;
  /** Detail zoom level (src/render/zoomLevels.ts); absent = keep the current level. */
  level?: number;
  /** Snap rotation 0..3; absent = keep. */
  rot?: number;
  /** World time "HH:MM" IST on the current day; absent = keep. */
  time?: string;
  /** Info-card place id this stop is about (postcard caption, optional). */
  place?: string;
  title: string;
  /** 2-3 short factual sentences (set with textContent). */
  text: string[];
}

export interface Tour {
  id: string;
  title: string;
  blurb: string;
  stops: TourStop[];
}

export interface ToursFile {
  version: number;
  tours: Tour[];
}

/** Seconds a stop stays up when autoplaying (after the camera arrives). */
export const AUTOPLAY_S = 9;

/** Parse "HH:MM" to hours (e.g. 17.5), or null. */
export function parseHHMM(s: string | undefined): number | null {
  if (!s) return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(s.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const mi = Number(m[2]);
  return h < 24 && mi < 60 ? h + mi / 60 : null;
}

/**
 * Deep link: `?tour=<id>&stop=<n>` (n is 1-based, clamped). Returns the tour and a 0-based
 * stop index, or null when there is no (known) tour param.
 */
export function tourFromParams(params: URLSearchParams, tours: Tour[]): { tour: Tour; index: number } | null {
  const id = params.get('tour');
  if (!id) return null;
  const tour = tours.find((t) => t.id === id);
  if (!tour || !tour.stops.length) return null;
  const n = Math.round(Number(params.get('stop') ?? 1));
  return { tour, index: clampStop(tour, Number.isFinite(n) ? n - 1 : 0) };
}

export const clampStop = (tour: Tour, i: number) => Math.min(tour.stops.length - 1, Math.max(0, i));

/** Next / previous stop index, or null past either end. */
export function stepStop(tour: Tour, i: number, dir: 1 | -1): number | null {
  const j = i + dir;
  return j < 0 || j >= tour.stops.length ? null : j;
}

/** Camera move duration (ms) for a hop of `dist` metres; 0 = cut (reduced motion, screenshots). */
export function moveMs(dist: number, cut: boolean): number {
  if (cut) return 0;
  return Math.round(Math.min(2600, Math.max(700, 700 + dist * 1.1)));
}

/**
 * World-time scrub between stops: hours at fraction k (0..1) of the move, always going
 * FORWARD in time (a day tour from 20:30 back to 06:50 runs on through the night).
 */
export function scrubHours(from: number, to: number, k: number): number {
  let d = to - from;
  if (d < 0) d += 24;
  const e = k <= 0 ? 0 : k >= 1 ? 1 : k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
  return (from + d * e) % 24;
}

/** "Stop 2 of 5". */
export const stopLabel = (tour: Tour, i: number) => `Stop ${i + 1} of ${tour.stops.length}`;

/** Problems in a tours file (empty = valid). Used by the tests; cheap enough to run in dev. */
export function validateTours(file: ToursFile, bounds?: { x0: number; y0: number; x1: number; y1: number }): string[] {
  const errs: string[] = [];
  const ids = new Set<string>();
  for (const t of file.tours) {
    if (!/^[a-z0-9-]+$/.test(t.id)) errs.push(`${t.id}: bad id`);
    if (ids.has(t.id)) errs.push(`${t.id}: duplicate id`);
    ids.add(t.id);
    if (!t.stops.length) errs.push(`${t.id}: no stops`);
    t.stops.forEach((s, i) => {
      const at = `${t.id}#${i + 1}`;
      if (!Number.isFinite(s.x) || !Number.isFinite(s.y)) errs.push(`${at}: bad target`);
      if (bounds && (s.x < bounds.x0 || s.x > bounds.x1 || s.y < bounds.y0 || s.y > bounds.y1)) errs.push(`${at}: outside the city`);
      if (s.level !== undefined && (!Number.isInteger(s.level) || s.level < -4 || s.level > 6)) errs.push(`${at}: bad level`);
      if (s.rot !== undefined && ![0, 1, 2, 3].includes(s.rot)) errs.push(`${at}: bad rot`);
      if (s.time !== undefined && parseHHMM(s.time) === null) errs.push(`${at}: bad time`);
      if (!s.title.trim()) errs.push(`${at}: no title`);
      if (s.text.length < 2 || s.text.length > 3) errs.push(`${at}: needs 2-3 sentences`);
      if (s.text.some((x) => x.length > 220)) errs.push(`${at}: sentence too long`);
    });
  }
  return errs;
}
