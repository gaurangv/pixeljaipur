/**
 * Detail zoom. Each level sets how much WORLD detail one texel holds (mpp) and how big a
 * texel is on screen (CSS px). Close up (levels 1..6) texels stay 3 CSS px, the chunky pixel
 * art look, and zooming in only adds detail. Zooming OUT shrinks the texel, to 2 CSS px at
 * level 0 and 1 CSS px from level -1, so the far view reads like a map at native resolution
 * (as the reference isometric cities do) and reaches the whole walled city at -4.
 *
 * Negative levels keep the old #z links meaningful: z 0..6 are the same views as before.
 */

export interface Level {
  /** Metres per texel. */
  mpp: number;
  /** Desktop CSS px per texel (phones and crisp mode scale it; never below 1). */
  css: number;
}

export const MIN_LEVEL = -4;
/** Levels MIN_LEVEL..MAX_LEVEL; index = level - MIN_LEVEL. */
export const LEVELS: readonly Level[] = [
  { mpp: 4.0, css: 1 }, // -4: whole walled city
  { mpp: 2.66, css: 1 }, // -3
  { mpp: 1.33, css: 1 }, // -2
  { mpp: 0.66, css: 1 }, // -1
  { mpp: 0.66, css: 2 }, // 0: same ground per CSS px as the old 1.0 m x 3 px level
  { mpp: 0.66, css: 3 }, // 1
  { mpp: 0.5, css: 3 }, // 2
  { mpp: 0.33, css: 3 }, // 3: default look
  { mpp: 0.25, css: 3 }, // 4
  { mpp: 0.165, css: 3 }, // 5
  { mpp: 0.11, css: 3 }, // 6
];
export const DEFAULT_LEVEL = 3;
export const MAX_LEVEL = MIN_LEVEL + LEVELS.length - 1;
/** At or below this level, chunks are built with far detail (no facade details, roofs or props). */
export const FAR_LEVEL = -2;

export const clampLevel = (l: number) => Math.min(MAX_LEVEL, Math.max(MIN_LEVEL, Math.round(l)));

export const levelInfo = (level: number): Level => LEVELS[clampLevel(level) - MIN_LEVEL];

export const mppForLevel = (level: number) => levelInfo(level).mpp;

/** Metres of ground per CSS px on desktop (what "how zoomed out" means). */
export const metresPerCss = (level: number) => levelInfo(level).mpp / levelInfo(level).css;

/**
 * CSS px per texel at a level: the desktop value, halved on phones (more city fits),
 * two thirds in "crisp" mode; never below 1 CSS px.
 */
export function cssPerTexel(level: number, viewportWidth: number, crisp = false): number {
  const base = levelInfo(level).css;
  const k = (viewportWidth < 700 ? 0.5 : 1) * (crisp ? 2 / 3 : 1);
  return Math.max(1, base * k);
}

/** Integer upscale (device px per texel) for a CSS size and device pixel ratio. */
export const upscaleFor = (cssPx: number, dpr: number) => Math.max(1, Math.round(cssPx * dpr));

/**
 * Links made before detail zoom stored an integer upscale (1..16) in the hash. Level numbers
 * overlap 0..6, so only values above MAX_LEVEL are unambiguous old links: clamp those to the
 * closest level.
 */
export const levelFromHashZoom = (z: number) => clampLevel(z);
