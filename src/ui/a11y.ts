/**
 * Accessibility + touch helpers (p4-launch). Pure functions are tested in tests/launch.test.ts.
 */

/** True when the visitor asked the OS for less motion (no camera easing, no pigeon bursts). */
export function prefersReducedMotion(): boolean {
  try {
    return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

/** True on touch-first devices (coarse pointer): on-screen rotate/zoom buttons get bigger. */
export function isCoarsePointer(): boolean {
  try {
    return typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  } catch {
    return false;
  }
}

/** Angle (radians) of the line from finger a to finger b. */
export function fingerAngle(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.atan2(b.y - a.y, b.x - a.x);
}

/** Twist needed for one 90° rotation step (radians): 40°, so a deliberate turn, not pinch jitter. */
export const TWIST_STEP = (40 * Math.PI) / 180;

/**
 * Whole rotation steps for a two-finger twist from `start` to `now` (radians, screen space, y down).
 * Turning the fingers clockwise on screen turns the city clockwise; the sign matches the Q key
 * (rot + 1) for a counter-clockwise twist. Wraps across ±π.
 */
export function twistSteps(start: number, now: number): number {
  let d = now - start;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return -Math.trunc(d / TWIST_STEP) || 0;
}
