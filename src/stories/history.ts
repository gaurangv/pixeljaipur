/**
 * History slider (p4-stories): pure year -> scene mapping. Tested in tests/history.test.ts.
 *
 *   1727  Jaipur founded by Sawai Jai Singh II: walls, gates, the grid and the City Palace begin
 *   1734  Jantar Mantar completed (built 1728-1734); Tripolia Gate
 *   1735  Govind Dev Ji installed in the palace garden
 *   1749  Isarlat raised by Sawai Ishwari Singh
 *   1799  Hawa Mahal built by Sawai Pratap Singh
 *   1876  the city is washed terracotta pink for the Prince of Wales's visit
 *
 * Before 1876 the houses wear lighter lime-white and ochre washes. Crossing 1876 the pink
 * spreads outward from the City Palace: the wash front is a radius that grows over one year
 * of slider time (1876.0 -> 1877.0), so `?year=1876.5` is a deterministic half-washed city.
 */

export const FOUNDED = 1727;
export const PINK_YEAR = 1876;
/** Slider upper end: "today". */
export const TODAY = 2026;

/** Build (completion) year per landmark id (src/landmarks/index.ts). Unlisted ids: the founding. */
export const LANDMARK_YEARS: Record<string, number> = {
  walls: 1727,
  cityPalace: 1727,
  jantarMantar: 1734,
  tripolia: 1734,
  govindDevJi: 1735,
  isarlat: 1749,
  hawaMahal: 1799,
};

/** Milestones shown as ticks and captions on the slider. */
export const MILESTONES: { year: number; label: string; text: string }[] = [
  { year: 1727, label: 'Founded', text: 'Sawai Jai Singh II founds Jaipur on a planned grid of blocks, with walls, gates and the City Palace.' },
  { year: 1734, label: 'Jantar Mantar', text: 'The Jantar Mantar observatory is completed beside the palace.' },
  { year: 1749, label: 'Isarlat', text: 'Sawai Ishwari Singh raises the Isarlat tower over Tripolia Bazaar.' },
  { year: 1799, label: 'Hawa Mahal', text: 'Sawai Pratap Singh builds Hawa Mahal, its screen of 953 windows facing the bazaar.' },
  { year: 1876, label: 'Pink', text: 'The city is washed terracotta pink to welcome the Prince of Wales: the Pink City.' },
];

/** Years over which a landmark rises out of its plot before its completion year. */
export const RISE_YEARS = 5;
/** Pink wash centre: the City Palace (data metres, x east, y north). */
export const WASH_CENTRE: [number, number] = [-345, 290];
/** Radius (m) the wash front must reach to cover the whole walled city from the palace. */
export const WASH_MAX = 2800;

export const clampYear = (y: number) => Math.min(TODAY, Math.max(FOUNDED, Number.isFinite(y) ? y : TODAY));

/** Parse `?year=`: a number in 1727..today (decimals allowed), or null when absent/invalid. */
export function parseYear(v: string | null): number | null {
  if (v === null || v.trim() === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? clampYear(n) : null;
}

export const landmarkYear = (id: string) => LANDMARK_YEARS[id] ?? FOUNDED;

/** Landmark height factor 0..1: 0 before (year - RISE_YEARS), 1 from its completion year on. */
export function landmarkRise(id: string, year: number): number {
  const built = landmarkYear(id);
  if (built <= FOUNDED) return 1; // founding works exist from the slider's first year
  return Math.min(1, Math.max(0, (year - (built - RISE_YEARS)) / RISE_YEARS));
}

/** Pink wash progress 0..1 for a year: 0 before 1876, 1 from 1877 on, linear in between. */
export function washProgress(year: number): number {
  return Math.min(1, Math.max(0, year - PINK_YEAR));
}

/** Wash front radius (m from the palace) for a progress 0..1. Eased so the start is visible. */
export function washRadius(progress: number): number {
  const p = Math.min(1, Math.max(0, progress));
  return p >= 1 ? 1e6 : WASH_MAX * (1 - (1 - p) * (1 - p));
}

/** Is a point (data metres) pink at this wash progress? (CPU mirror of the shader test.) */
export function isPink(x: number, y: number, progress: number): boolean {
  return Math.hypot(x - WASH_CENTRE[0], y - WASH_CENTRE[1]) <= washRadius(progress);
}

/** The milestone a year belongs to (latest one at or before it). */
export function eraFor(year: number): (typeof MILESTONES)[number] {
  let m = MILESTONES[0];
  for (const x of MILESTONES) if (year >= x.year) m = x;
  return m;
}

/** Caption under the slider. */
export function yearCaption(year: number): string {
  const y = Math.floor(year);
  if (y >= TODAY) return 'Today: the walled city in its pink wash, a UNESCO World Heritage Site since 2019.';
  if (y > PINK_YEAR) return `${y}: the Pink City, washed terracotta since 1876 for the visit of the Prince of Wales.`;
  return `${y}: ${eraFor(year).text}`;
}

/** Visual state for one slider position (what the scene shows). */
export interface HistoryState {
  year: number;
  /** Wash progress target 0..1 (the live slider eases towards it when crossing 1876). */
  wash: number;
  /** Per-landmark height factor 0..1. */
  rise: Record<string, number>;
}

export function historyState(year: number, ids: string[] = Object.keys(LANDMARK_YEARS)): HistoryState {
  const y = clampYear(year);
  const rise: Record<string, number> = {};
  for (const id of ids) rise[id] = landmarkRise(id, y);
  return { year: y, wash: washProgress(y), rise };
}

/**
 * History from the painted city: the painting is one era (today), so History switches to the
 * pixel city with the slider open (`history=1`) and remembers to come back (`from=painted`);
 * closing it returns to the painted city. The view hash is kept both ways.
 */
export function historySwitchUrl(href: string, to: 'pixel' | 'painted'): string {
  const u = new URL(href);
  if (to === 'pixel') {
    u.searchParams.delete('painted');
    u.searchParams.set('history', '1');
    u.searchParams.set('from', 'painted');
  } else {
    u.searchParams.set('painted', '1');
    for (const k of ['history', 'from', 'year']) u.searchParams.delete(k);
  }
  return u.toString();
}
