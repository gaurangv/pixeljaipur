/**
 * Amber island scene (p4-amber): URL parsing and the island's default view. Pure and tiny, so
 * main.ts can import it statically; the island itself (src/amber/scene.ts) is lazy-loaded.
 *
 *   scene=amber   the Amber Fort / Maota Lake island instead of the city
 *   ride=play     arrive by jeep: play the Amer Road ride first (the city's "Ride to Amber" button)
 *   ride=0..1     freeze the ride at that point (screenshots: ride=0.5 is mid-ride)
 */

export type SceneId = 'city' | 'amber';

export interface SceneParams {
  scene: SceneId;
  /** null = no ride (straight onto the island), 'play' = animate it, a number = frozen at t. */
  ride: number | 'play' | null;
}

export function parseScene(params: URLSearchParams): SceneParams {
  const scene: SceneId = params.get('scene') === 'amber' ? 'amber' : 'city';
  if (scene === 'city') return { scene, ride: null };
  const r = params.get('ride');
  if (r === null || r === '') return { scene, ride: null };
  if (r === 'play') return { scene, ride: 'play' };
  const t = Number(r);
  if (!Number.isFinite(t)) return { scene, ride: null };
  return { scene, ride: Math.min(1, Math.max(0, t)) };
}

/** Island view when nothing else is asked for: level 0 shows the whole island. */
export const AMBER_VIEW = { zoom: 0, x: -24, y: 26, rot: 0 } as const;

/**
 * URL of the city view to return to: drop the island params, keep the rest (and the #z/x/y/rot
 * hash, which the island never rewrites, so the city opens where it was left).
 */
export function cityUrl(href: string): string {
  const u = new URL(href);
  u.searchParams.delete('scene');
  u.searchParams.delete('ride');
  return u.toString();
}

/** URL that rides from the city to the island (instant cut when `instant`). The hash rides along. */
export function amberUrl(href: string, hash: string, instant: boolean): string {
  const u = new URL(href);
  u.searchParams.set('scene', 'amber');
  if (instant) u.searchParams.delete('ride');
  else u.searchParams.set('ride', 'play');
  u.hash = hash;
  return u.toString();
}
