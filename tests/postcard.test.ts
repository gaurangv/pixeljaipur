import { describe, expect, it } from 'vitest';
import { coverCrop, nearestPlace, postcardCaption, postcardDate, postcardFileName, postcardLayout, postcardSize } from '../src/stories/postcard';

const inside = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) =>
  a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h;

describe('postcard layout', () => {
  it('is a 3:2 card, portrait for portrait screens', () => {
    expect(postcardSize(1280, 800)).toEqual({ w: 1280, h: 853 });
    expect(postcardSize(3840, 2160)).toEqual({ w: 1500, h: 1000 });
    expect(postcardSize(400, 300)).toEqual({ w: 900, h: 600 });
    const p = postcardSize(1170, 2532);
    expect(p.h).toBeGreaterThan(p.w);
  });
  for (const [w, h] of [
    [1500, 1000],
    [900, 600],
    [1000, 1500],
  ]) {
    it(`fits every part inside the card (${w}x${h})`, () => {
      const L = postcardLayout(w, h);
      const card = { x: 0, y: 0, w, h };
      expect(inside(L.photo, card)).toBe(true);
      expect(inside(L.caption, card)).toBe(true);
      expect(inside(L.stamp, card)).toBe(true);
      // The caption band sits right under the photo, same width.
      expect(L.caption.y).toBe(L.photo.y + L.photo.h);
      expect(L.caption.w).toBe(L.photo.w);
      expect(L.caption.y + L.caption.h).toBe(h - L.border);
      // Stamp in the top-right corner of the photo; postmark overlaps its left edge.
      expect(inside(L.stamp, L.photo)).toBe(true);
      expect(L.stamp.x + L.stamp.w).toBeGreaterThan(w * 0.85);
      expect(L.postmark.cx).toBeLessThan(L.stamp.x + L.postmark.r);
      expect(L.postmark.cx + L.postmark.r).toBeGreaterThan(L.stamp.x);
      expect(L.font).toBeGreaterThanOrEqual(12);
    });
  }
  it('crops the scene to cover the photo without stretching', () => {
    const c = coverCrop(1280, 800, { w: 300, h: 200 });
    expect(c.w / c.h).toBeCloseTo(1.5, 2);
    expect(c.h).toBe(800);
    expect(c.x).toBe((1280 - c.w) / 2);
    const d = coverCrop(800, 1280, { w: 300, h: 200 });
    expect(d.w).toBe(800);
    expect(d.y).toBeGreaterThan(0);
  });
});

describe('postcard text', () => {
  it('dates come from the in-game IST time', () => {
    expect(postcardDate('2026-01-14T07:50')).toEqual({ line: '14 January 2026, 07:50 IST', mark: '14 JAN', year: '2026' });
    expect(postcardDate('2026-01-14T07:50', 1800).year).toBe('1800');
    expect(postcardDate('2026-01-14T07:50', 1800).line).toBe('14 January 1800, 07:50 IST');
  });
  it('captions follow the hour and the era', () => {
    expect(postcardCaption(6.5)).toMatch(/sunrise/);
    expect(postcardCaption(12)).toMatch(/bazaars/);
    expect(postcardCaption(21)).toMatch(/lamps/);
    expect(postcardCaption(12, 1800)).toMatch(/before the city turned pink/);
  });
  it('picks the open card, else the nearest place in range', () => {
    const places = [
      { id: 'a', anchor: [0, 0] as [number, number] },
      { id: 'b', anchor: [100, 0] as [number, number] },
    ];
    expect(nearestPlace(places, 90, 0)?.id).toBe('b');
    expect(nearestPlace(places, 10, 0, 'b')?.id).toBe('b');
    expect(nearestPlace(places, 5000, 0)).toBeNull();
  });
  it('makes safe file names', () => {
    expect(postcardFileName('hawa-mahal')).toBe('pixeljaipur-postcard-hawa-mahal.png');
    expect(postcardFileName(null)).toBe('pixeljaipur-postcard.png');
    expect(postcardFileName('../x y')).toBe('pixeljaipur-postcard-x-y.png');
  });
});
