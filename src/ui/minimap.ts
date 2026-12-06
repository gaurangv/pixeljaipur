import { palette } from '../render/palette';

/**
 * Minimap (Phase 3): the whole walled city from a tiny run-length-encoded raster written by
 * scripts/build_slice.py (12 m cells: outside / open ground / road / building), north up.
 * Shows the current view as a quadrilateral (clipped to the map; hidden when the whole city is in
 * view); click or tap to fly there.
 */

export interface MinimapData {
  x0: number;
  y1: number;
  cell: number;
  w: number;
  h: number;
  rle: string;
}

/** Decode "<count><char>..." into one char per cell. */
export function decodeRle(rle: string, n: number): string {
  let out = '';
  const re = /(\d+)([A-Z])/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(rle))) out += m[2].repeat(Number(m[1]));
  if (out.length !== n) throw new Error(`minimap: decoded ${out.length} cells, expected ${n}`);
  return out;
}

const hex = (n: number) => '#' + n.toString(16).padStart(6, '0');

type Pt = [number, number];

/** Convex hull (CCW, y down) of the corners of every non-outside cell, in cell units. */
export function contentHull(cells: string, w: number, h: number): Pt[] {
  const pts: Pt[] = [];
  for (let y = 0; y < h; y++) {
    let a = -1;
    let b = -1;
    for (let x = 0; x < w; x++) {
      if (cells[y * w + x] === 'O') continue;
      if (a < 0) a = x;
      b = x;
    }
    if (a >= 0) pts.push([a, y], [a, y + 1], [b + 1, y], [b + 1, y + 1]);
  }
  pts.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  if (pts.length < 3) return pts;
  const cross = (o: Pt, p: Pt, q: Pt) => (p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0]);
  const half = (list: Pt[]) => {
    const out: Pt[] = [];
    for (const p of list) {
      while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop();
      out.push(p);
    }
    out.pop();
    return out;
  };
  return [...half(pts), ...half([...pts].reverse())];
}

/** True if p is inside (or on) the convex polygon, whatever its winding. */
export function insideConvex(poly: Pt[], p: Pt, eps = 1e-6): boolean {
  let sign = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const c = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
    if (Math.abs(c) <= eps) continue;
    const s = Math.sign(c);
    if (sign && s !== sign) return false;
    sign = s;
  }
  return true;
}

/** Sutherland-Hodgman: clip a polygon to the rect [0, w] x [0, h]. */
export function clipToRect(poly: Pt[], w: number, h: number): Pt[] {
  const edges: [(p: Pt) => number, (a: Pt, b: Pt) => Pt][] = [];
  const at = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  for (const [axis, lim, keepBelow] of [[0, 0, false], [0, w, true], [1, 0, false], [1, h, true]] as const) {
    const d = (p: Pt) => (keepBelow ? lim - p[axis] : p[axis] - lim); // >= 0 inside
    edges.push([d, (a, b) => at(a, b, d(a) / (d(a) - d(b)))]);
  }
  let out = poly;
  for (const [d, cut] of edges) {
    const src = out;
    out = [];
    for (let i = 0; i < src.length; i++) {
      const a = src[i];
      const b = src[(i + 1) % src.length];
      const ia = d(a) >= 0;
      const ib = d(b) >= 0;
      if (ia) out.push(a);
      if (ia !== ib) out.push(cut(a, b));
    }
  }
  return out;
}

/** True if segment ab touches the convex polygon (an endpoint inside, or it crosses an edge). */
export function segmentTouchesConvex(poly: Pt[], a: Pt, b: Pt): boolean {
  if (insideConvex(poly, a) || insideConvex(poly, b)) return true;
  const cross = (o: Pt, p: Pt, q: Pt) => (p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0]);
  for (let i = 0; i < poly.length; i++) {
    const c = poly[i];
    const d = poly[(i + 1) % poly.length];
    if (cross(a, b, c) * cross(a, b, d) <= 0 && cross(c, d, a) * cross(c, d, b) <= 0) return true;
  }
  return false;
}

/**
 * What to draw for the view footprint `view` (cell units, y down) on a w x h map whose content
 * hull is `hull`: null when the whole city is in view (nothing to outline), otherwise the
 * footprint edges clipped to the map, leaving out pieces that run along the map frame or only
 * cross the empty corners outside the city (unless that would leave nothing), so a view much
 * larger than the map never leaves stray lines across its corners.
 */
export function viewSegments(view: Pt[], hull: Pt[], w: number, h: number): [Pt, Pt][] | null {
  if (hull.length && hull.every((p) => insideConvex(view, p))) return null;
  const poly = clipToRect(view, w, h);
  const eps = 1e-6;
  const onFrame = (a: Pt, b: Pt) =>
    (Math.abs(a[0] - b[0]) < eps && (Math.abs(a[0]) < eps || Math.abs(a[0] - w) < eps)) ||
    (Math.abs(a[1] - b[1]) < eps && (Math.abs(a[1]) < eps || Math.abs(a[1] - h) < eps));
  const segs: [Pt, Pt][] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) < eps || onFrame(a, b)) continue;
    segs.push([a, b]);
  }
  const overCity = hull.length >= 3 ? segs.filter(([a, b]) => segmentTouchesConvex(hull, a, b)) : segs;
  return overCity.length ? overCity : segs;
}

export class Minimap {
  readonly el: HTMLElement;
  private readonly base: HTMLCanvasElement;
  private readonly over: HTMLCanvasElement;
  private readonly scale: number;
  private hull: Pt[] = [];

  constructor(
    parent: HTMLElement,
    private readonly d: MinimapData,
    private readonly onJump: (x: number, y: number) => void,
    size = 180,
  ) {
    this.scale = size / Math.max(d.w, d.h);
    this.el = document.createElement('div');
    this.el.className = 'pj-minimap';
    this.el.setAttribute('role', 'button');
    this.el.setAttribute('aria-label', 'Minimap: click to jump there');
    this.el.tabIndex = 0;
    const w = Math.round(d.w * this.scale);
    const h = Math.round(d.h * this.scale);
    this.base = document.createElement('canvas');
    this.over = document.createElement('canvas');
    for (const c of [this.base, this.over]) {
      c.width = d.w; // one canvas pixel per cell; CSS scales it up crisply
      c.height = d.h;
      c.style.width = `${w}px`;
      c.style.height = `${h}px`;
    }
    this.over.width = w * 2;
    this.over.height = h * 2;
    this.el.append(this.base, this.over);
    parent.appendChild(this.el);
    this.paint();
    this.el.addEventListener('click', (e) => {
      const r = this.base.getBoundingClientRect();
      const cx = ((e.clientX - r.left) / r.width) * d.w;
      const cy = ((e.clientY - r.top) / r.height) * d.h;
      this.onJump(d.x0 + cx * d.cell, d.y1 - cy * d.cell);
    });
  }

  private paint(): void {
    const { w, h } = this.d;
    const cells = decodeRle(this.d.rle, w * h);
    const ctx = this.base.getContext('2d')!;
    const img = ctx.createImageData(w, h);
    const col: Record<string, number[]> = {};
    const rgb = (n: number) => [(n >> 16) & 255, (n >> 8) & 255, n & 255, 255];
    col.O = [0, 0, 0, 0];
    col.R = rgb(palette.sandstone);
    col.B = rgb(palette.asphalt);
    col.X = rgb(palette.terracotta);
    for (let i = 0; i < cells.length; i++) img.data.set(col[cells[i]] ?? col.O, i * 4);
    ctx.putImageData(img, 0, 0);
    this.hull = contentHull(cells, w, h);
  }

  /** Draw the view footprint (4 ground points, data coords) and optional place dots. */
  update(corners: [number, number][], dots: [number, number][] = []): void {
    const c = this.over.getContext('2d')!;
    const k = this.over.width / this.d.w;
    const cell = ([x, y]: [number, number]): Pt => [(x - this.d.x0) / this.d.cell, (this.d.y1 - y) / this.d.cell];
    c.clearRect(0, 0, this.over.width, this.over.height);
    c.fillStyle = hex(palette.limeWhite);
    for (const d of dots) {
      const [x, y] = cell(d);
      c.fillRect(x * k - 2, y * k - 2, 4, 4);
    }
    const segs = viewSegments(corners.map(cell), this.hull, this.d.w, this.d.h);
    c.lineCap = 'round';
    if (!segs) {
      // Whole city in view: a thin frame instead of a footprint far bigger than the map.
      c.strokeStyle = hex(palette.marigold);
      c.lineWidth = 2;
      c.strokeRect(1, 1, this.over.width - 2, this.over.height - 2);
      return;
    }
    c.beginPath();
    for (const [a, b] of segs) {
      c.moveTo(a[0] * k, a[1] * k);
      c.lineTo(b[0] * k, b[1] * k);
    }
    c.strokeStyle = hex(palette.outline);
    c.lineWidth = 3;
    c.stroke();
    c.strokeStyle = hex(palette.marigold);
    c.lineWidth = 1.5;
    c.stroke();
  }
}
