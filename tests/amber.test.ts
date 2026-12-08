import { describe, expect, it } from 'vitest';
import { AMBER_VIEW, amberUrl, cityUrl, parseScene } from '../src/amber/params';
import { AMBER_PLACES } from '../src/amber/places';
import { LOOK_AHEAD, RIDE_POINTS, RidePath, rideEase, rideFrame, smoothPath, STRIP_END_Y } from '../src/amber/ride';
import { groundHeight, KESAR, LAKE, onIsland, WATER_Y } from '../src/amber/terrain';
import { FORT } from '../src/amber/fort';

const q = (s: string) => new URLSearchParams(s);

describe('scene params', () => {
  it('defaults to the city', () => {
    expect(parseScene(q(''))).toEqual({ scene: 'city', ride: null });
    expect(parseScene(q('scene=jaipur&ride=0.5'))).toEqual({ scene: 'city', ride: null });
  });
  it('reads the island and the ride', () => {
    expect(parseScene(q('scene=amber'))).toEqual({ scene: 'amber', ride: null });
    expect(parseScene(q('scene=amber&ride=play'))).toEqual({ scene: 'amber', ride: 'play' });
    expect(parseScene(q('scene=amber&ride=0.5'))).toEqual({ scene: 'amber', ride: 0.5 });
  });
  it('clamps and ignores bad ride values', () => {
    expect(parseScene(q('scene=amber&ride=3')).ride).toBe(1);
    expect(parseScene(q('scene=amber&ride=-1')).ride).toBe(0);
    expect(parseScene(q('scene=amber&ride=fast')).ride).toBeNull();
    expect(parseScene(q('scene=amber&ride=')).ride).toBeNull();
  });
  it('round-trips city -> island -> city with the hash intact', () => {
    const city = 'https://x.test/?seed=2#3/37/144/1';
    const there = amberUrl(city, '#3/37/144/1', false);
    expect(there).toBe('https://x.test/?seed=2&scene=amber&ride=play#3/37/144/1');
    expect(amberUrl(city, '#3/37/144/1', true)).toBe('https://x.test/?seed=2&scene=amber#3/37/144/1');
    expect(cityUrl(there)).toBe(city);
  });
  it('has an island overview level', () => {
    expect(AMBER_VIEW.zoom).toBeLessThanOrEqual(1);
  });
});

describe('ride path', () => {
  const path = new RidePath();
  it('smoothing keeps the endpoints and adds points', () => {
    const s = smoothPath(RIDE_POINTS, 3);
    expect(s[0]).toEqual(RIDE_POINTS[0]);
    expect(s[s.length - 1]).toEqual(RIDE_POINTS[RIDE_POINTS.length - 1]);
    expect(s.length).toBeGreaterThan(RIDE_POINTS.length * 4);
  });
  it('samples by arc length from start to end', () => {
    const a = path.sample(0);
    const b = path.sample(1);
    expect([a.x, a.y]).toEqual([...RIDE_POINTS[0]]);
    expect(b.x).toBeCloseTo(RIDE_POINTS[RIDE_POINTS.length - 1][0]);
    expect(b.y).toBeCloseTo(RIDE_POINTS[RIDE_POINTS.length - 1][1]);
    expect(path.length).toBeGreaterThan(600);
    expect(path.length).toBeLessThan(1000);
    // Equal steps in t are equal steps along the road.
    let prev = path.sample(0);
    for (let i = 1; i <= 50; i++) {
      const p = path.sample(i / 50);
      expect(p.s - prev.s).toBeCloseTo(path.length / 50, 6);
      expect(Math.hypot(p.x - prev.x, p.y - prev.y)).toBeLessThanOrEqual(path.length / 50 + 1e-6);
      prev = p;
    }
  });
  it('clamps out-of-range samples and turns smoothly', () => {
    expect(path.sample(-1)).toEqual(path.sample(0));
    expect(path.sample(2)).toEqual(path.sample(1));
    for (let i = 1; i < 200; i++) {
      const a = path.sample((i - 1) / 200).heading;
      const b = path.sample(i / 200).heading;
      const d = Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a)));
      expect(d).toBeLessThan(0.35);
    }
  });
  it('ends on the island, past the strip end', () => {
    const end = path.sample(1);
    expect(end.y).toBeGreaterThan(STRIP_END_Y);
    expect(onIsland(end.x, end.y)).toBe(true);
    expect(onIsland(path.sample(0).x, path.sample(0).y)).toBe(false);
  });
  it('distance is zero on the path and grows off it', () => {
    const p = path.sample(0.3);
    expect(path.distance(p.x, p.y)).toBeLessThan(1e-6);
    expect(path.distance(p.x + 50 * -Math.sin(p.heading), p.y + 50 * Math.cos(p.heading))).toBeGreaterThan(30);
  });
});

describe('ride timeline', () => {
  const path = new RidePath();
  it('eases in and out', () => {
    expect(rideEase(0)).toBe(0);
    expect(rideEase(1)).toBe(1);
    expect(rideEase(0.5)).toBeCloseTo(0.5);
    expect(rideEase(0.1)).toBeLessThan(0.1);
    expect(rideEase(-1)).toBe(0);
  });
  it('the camera leads the jeep and settles on it when parked', () => {
    const mid = rideFrame(path, 0.5);
    const lead = Math.hypot(mid.camera.x - mid.jeep.x, mid.camera.y - mid.jeep.y);
    expect(lead).toBeGreaterThan(LOOK_AHEAD * 0.8);
    expect(lead).toBeLessThanOrEqual(LOOK_AHEAD + 1e-6);
    const end = rideFrame(path, 1);
    expect(end.camera.x).toBeCloseTo(end.jeep.x);
    expect(end.camera.y).toBeCloseTo(end.jeep.y);
  });
  it('is deterministic', () => {
    expect(rideFrame(path, 0.37)).toEqual(rideFrame(new RidePath(), 0.37));
  });
});

describe('island ground', () => {
  it('has the lake below the water and the ridge high above it', () => {
    expect(groundHeight(LAKE.cx + 20, LAKE.cy)).toBeLessThan(WATER_Y);
    expect(groundHeight(0, 100)).toBeGreaterThan(25);
    expect(groundHeight(-100, 82)).toBeGreaterThan(groundHeight(0, 100));
  });
  it('keeps Kesar Kyari in the water and the fort on dry land', () => {
    expect(groundHeight(KESAR.cx + KESAR.size / 2 + 3, KESAR.cy)).toBeLessThan(WATER_Y);
    for (const t of [FORT.t1, FORT.t2, FORT.t3, FORT.t4]) {
      for (const [x, y] of [[t.x0, t.y0], [t.x1, t.y1], [t.x0, t.y1], [t.x1, t.y0]]) {
        expect(onIsland(x, y)).toBe(true);
        expect(groundHeight(x, y)).toBeGreaterThan(WATER_Y);
        expect(groundHeight(x, y)).toBeLessThan(t.top + 6);
      }
    }
  });
  it('places island pins on the island', () => {
    for (const p of AMBER_PLACES.filter((p) => p.id !== 'jal-mahal')) expect(onIsland(...p.anchor)).toBe(true);
  });
  it('is deterministic', () => {
    expect(groundHeight(12.3, 45.6)).toBe(groundHeight(12.3, 45.6));
  });
});
