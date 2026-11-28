import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { screenToRay, worldToScreen, type ScreenView } from '../src/render/camera';
import { clampLevel, cssPerTexel, DEFAULT_LEVEL, LEVELS, levelFromHashZoom, MAX_LEVEL, metresPerCss, MIN_LEVEL, mppForLevel, upscaleFor } from '../src/render/zoomLevels';

describe('detail zoom ladder', () => {
  it('shows more ground per CSS px at every step out, with 0.33 m texels as the default', () => {
    for (let l = MIN_LEVEL + 1; l <= MAX_LEVEL; l++) expect(metresPerCss(l)).toBeLessThan(metresPerCss(l - 1));
    expect(mppForLevel(DEFAULT_LEVEL)).toBe(0.33);
    expect(LEVELS).toHaveLength(MAX_LEVEL - MIN_LEVEL + 1);
  });

  it('keeps the old levels 0..6 covering the same ground as before', () => {
    const old = [1.0, 0.66, 0.5, 0.33, 0.25, 0.165, 0.11].map((m) => m / 3);
    old.forEach((m, l) => expect(metresPerCss(l)).toBeCloseTo(m, 2));
  });

  it('chunky 3 px texels close up, finer texels when zoomed out', () => {
    expect(upscaleFor(cssPerTexel(3, 1280), 1)).toBe(3);
    expect(upscaleFor(cssPerTexel(0, 1280), 1)).toBe(2);
    expect(upscaleFor(cssPerTexel(-4, 1280), 1)).toBe(1);
    expect(upscaleFor(cssPerTexel(-4, 1280), 2)).toBe(2); // 1 CSS px on a retina screen
    expect(upscaleFor(cssPerTexel(3, 1280, true), 1)).toBe(2);
    expect(upscaleFor(cssPerTexel(3, 390), 3)).toBe(5); // phone: 1.5 css px x dpr 3 -> 4.5 -> 5
    expect(cssPerTexel(-2, 390)).toBe(1); // never below 1 CSS px
    expect(upscaleFor(0.1, 1)).toBe(1);
  });

  it('clamps levels and old upscale-style links', () => {
    expect(clampLevel(-9)).toBe(MIN_LEVEL);
    expect(clampLevel(99)).toBe(MAX_LEVEL);
    expect(levelFromHashZoom(9)).toBe(MAX_LEVEL); // pre-detail-zoom link with upscale 9
    expect(levelFromHashZoom(3)).toBe(3);
    expect(levelFromHashZoom(-3)).toBe(-3);
  });

  it('cursor-anchored zoom: re-centring keeps the ground point under the cursor', () => {
    const groundAt = (x: number, y: number, v: ScreenView) => {
      const r = screenToRay(x, y, v);
      return r.origin.clone().addScaledVector(r.dir, -r.origin.y / r.dir.y);
    };
    const v: ScreenView = { target: new Vector3(20, 0, -100), rot: 1, mpp: mppForLevel(3), size: { x: 427, y: 267 }, zoom: 3, dpr: 1 };
    const cursor = { x: 900, y: 200 };
    const before = groundAt(cursor.x, cursor.y, v);
    const v2: ScreenView = { ...v, target: v.target.clone(), mpp: mppForLevel(5) };
    const after = groundAt(cursor.x, cursor.y, v2);
    v2.target.add(before.clone().sub(after));
    v2.target.y = 0;
    const s = worldToScreen(before, v2);
    expect(Math.hypot(s.x - cursor.x, s.y - cursor.y)).toBeLessThan(1);
  });
});
