import { describe, expect, it } from 'vitest';
import { fingerAngle, TWIST_STEP, twistSteps } from '../src/ui/a11y';

describe('two-finger twist', () => {
  it('needs a deliberate turn for one step', () => {
    expect(twistSteps(0, TWIST_STEP * 0.9)).toBe(0);
    expect(twistSteps(0, -TWIST_STEP * 0.9)).toBe(0);
    expect(Math.abs(twistSteps(0, TWIST_STEP * 1.1))).toBe(1);
  });
  it('turns the opposite way for the opposite twist', () => {
    expect(twistSteps(0, TWIST_STEP * 1.1)).toBe(-twistSteps(0, -TWIST_STEP * 1.1));
    expect(Math.abs(twistSteps(0, TWIST_STEP * 2.2))).toBe(2);
  });
  it('wraps across ±π', () => {
    const a = Math.PI - 0.1;
    expect(twistSteps(a, -Math.PI + 0.1)).toBe(0); // 0.2 rad, not -6.08
    expect(twistSteps(a, a + TWIST_STEP * 1.1 - 2 * Math.PI)).toBe(twistSteps(0, TWIST_STEP * 1.1));
  });
  it('measures finger angles in screen space', () => {
    expect(fingerAngle({ x: 0, y: 0 }, { x: 10, y: 0 })).toBe(0);
    expect(fingerAngle({ x: 0, y: 0 }, { x: 0, y: 10 })).toBeCloseTo(Math.PI / 2);
  });
});
