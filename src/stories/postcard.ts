import { palette, type PaletteKey } from '../render/palette';

/**
 * Postcards (p4-stories): the current view as a PNG with a border, a postage stamp, a postmark
 * with the in-game date, the place name and a short caption. Layout helpers are pure (tested in
 * tests/postcard.test.ts); drawPostcard() paints onto any 2D canvas context.
 */

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PostcardLayout {
  w: number;
  h: number;
  /** Outer decorative border band. */
  border: number;
  /** The scene photo (cropped from the canvas to fill it). */
  photo: Rect;
  /** Postage stamp (top-right, overlapping the photo corner). */
  stamp: Rect;
  /** Postmark circle centre + radius (overlapping the stamp's left edge). */
  postmark: { cx: number; cy: number; r: number };
  /** Caption band under the photo. */
  caption: Rect;
  /** Base font size (px) for the caption text. */
  font: number;
}

/** Postcard output size for a scene canvas: 3:2 landscape, long side 1500 px (min 900). */
export function postcardSize(srcW: number, srcH: number): { w: number; h: number } {
  const long = Math.round(Math.min(1500, Math.max(900, Math.max(srcW, srcH))));
  return srcH > srcW * 1.1 ? { w: Math.round((long * 2) / 3), h: long } : { w: long, h: Math.round((long * 2) / 3) };
}

export function postcardLayout(w: number, h: number): PostcardLayout {
  const u = Math.min(w, h) / 100; // 1 unit = 1% of the short side
  const border = Math.round(4 * u);
  const captionH = Math.round(16 * u);
  const photo = { x: border, y: border, w: w - 2 * border, h: h - 2 * border - captionH };
  const sw = Math.round(17 * u);
  const sh = Math.round(21 * u);
  const stamp = { x: w - border - sw - Math.round(2.5 * u), y: border + Math.round(2.5 * u), w: sw, h: sh };
  const r = Math.round(10 * u);
  return {
    w,
    h,
    border,
    photo,
    stamp,
    postmark: { cx: stamp.x - Math.round(0.65 * r), cy: stamp.y + sh - Math.round(4 * u), r },
    caption: { x: border, y: photo.y + photo.h, w: photo.w, h: captionH },
    font: Math.max(12, Math.round(4.2 * u)),
  };
}

/** Source crop (cover fit) of a srcW x srcH image into a dst rect's aspect, centred. */
export function coverCrop(srcW: number, srcH: number, dst: { w: number; h: number }): Rect {
  const a = dst.w / dst.h;
  if (srcW / srcH > a) {
    const w = Math.round(srcH * a);
    return { x: Math.round((srcW - w) / 2), y: 0, w, h: srcH };
  }
  const h = Math.round(srcW / a);
  return { x: 0, y: Math.round((srcH - h) / 2), w: srcW, h };
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MON3 = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

/**
 * Postcard date line and postmark text from an IST "YYYY-MM-DDTHH:MM" string and an optional
 * history year (the year replaces the calendar year when the slider is in the past).
 */
export function postcardDate(ist: string, historyYear?: number | null): { line: string; mark: string; year: string } {
  const y = historyYear && historyYear < Number(ist.slice(0, 4)) ? String(Math.floor(historyYear)) : ist.slice(0, 4);
  const mo = Number(ist.slice(5, 7)) - 1;
  const d = Number(ist.slice(8, 10));
  const hm = ist.slice(11, 16);
  return { line: `${d} ${MONTHS[mo]} ${y}, ${hm} IST`, mark: `${d} ${MON3[mo]}`, year: y };
}

/** Caption: a greeting plus the hour's mood (and the era, when the history slider is in the past). */
export function postcardCaption(hoursIST: number, historyYear?: number | null): string {
  if (historyYear && historyYear < 1876) return 'Greetings from Jaipur, before the city turned pink.';
  if (historyYear && historyYear < 1900) return 'Greetings from the newly pink city of Jaipur.';
  const h = ((hoursIST % 24) + 24) % 24;
  if (h < 5 || h >= 20) return 'Greetings from the Pink City, lamps lit and bazaars humming.';
  if (h < 8) return 'Greetings from the Pink City at sunrise.';
  if (h < 16) return 'Greetings from the Pink City, where the bazaars never rest.';
  if (h < 18.5) return 'Greetings from the Pink City in the golden hour.';
  return 'Greetings from the Pink City at dusk.';
}

/** Nearest place (by anchor) to a point, within maxDist metres; the open card wins. */
export function nearestPlace<P extends { id: string; anchor: [number, number] }>(places: P[], x: number, y: number, openId?: string | null, maxDist = 400): P | null {
  if (openId) {
    const p = places.find((q) => q.id === openId);
    if (p) return p;
  }
  let best: P | null = null;
  let bd = maxDist;
  for (const p of places) {
    const d = Math.hypot(p.anchor[0] - x, p.anchor[1] - y);
    if (d <= bd) {
      bd = d;
      best = p;
    }
  }
  return best;
}

/** Safe file name for the download. */
export const postcardFileName = (place: string | null) =>
  `pixeljaipur-postcard${place ? '-' + place.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') : ''}.png`;

export interface PostcardText {
  place: string;
  placeHi?: string | null;
  date: { line: string; mark: string; year: string };
  caption: string;
}

const hex = (k: PaletteKey) => '#' + palette[k].toString(16).padStart(6, '0');
const MONO = "ui-monospace, 'Cascadia Mono', Consolas, 'Courier New', monospace";
const SERIF = "Georgia, 'Times New Roman', serif";

/** Paint the whole postcard. `scene` is the rendered canvas (or any image source). */
export function drawPostcard(g: CanvasRenderingContext2D, L: PostcardLayout, scene: CanvasImageSource & { width: number; height: number }, t: PostcardText): void {
  const { w, h, border, photo, stamp, postmark, caption, font } = L;
  g.imageSmoothingEnabled = false;
  // Card and border: paper with an inner rule and a pixel diamond band.
  g.fillStyle = hex('storiesPaper');
  g.fillRect(0, 0, w, h);
  const step = Math.max(6, Math.round(border / 2));
  g.fillStyle = hex('storiesBorder');
  for (let x = step / 2; x < w; x += step) {
    diamond(g, x, border / 2, step / 3);
    diamond(g, x, h - border / 2, step / 3);
  }
  for (let y = step / 2 + step; y < h - step; y += step) {
    diamond(g, border / 2, y, step / 3);
    diamond(g, w - border / 2, y, step / 3);
  }
  // Photo: the scene, cover-cropped, pixel-sharp.
  const c = coverCrop(scene.width, scene.height, photo);
  g.fillStyle = hex('backdropBottom');
  g.fillRect(photo.x, photo.y, photo.w, photo.h);
  g.drawImage(scene, c.x, c.y, c.w, c.h, photo.x, photo.y, photo.w, photo.h);
  g.lineWidth = Math.max(2, Math.round(border / 6));
  g.strokeStyle = hex('storiesInk');
  g.strokeRect(photo.x, photo.y, photo.w, photo.h);

  // Caption band: place name (serif), Hindi name, caption and date (mono).
  const pad = Math.round(font * 0.9);
  g.textBaseline = 'alphabetic';
  g.fillStyle = hex('storiesInk');
  g.font = `italic 700 ${Math.round(font * 1.5)}px ${SERIF}`;
  const nameY = caption.y + Math.round(caption.h * 0.45);
  g.fillText(t.place, caption.x + pad, nameY, caption.w * 0.6);
  if (t.placeHi) {
    const nw = Math.min(g.measureText(t.place).width, caption.w * 0.6);
    g.font = `${Math.round(font * 1.1)}px 'Nirmala UI', 'Noto Sans Devanagari', ${SERIF}`;
    g.fillStyle = hex('storiesStamp');
    g.fillText(t.placeHi, caption.x + pad + nw + pad, nameY, caption.w * 0.25);
  }
  // Left column: caption; right column: date. Each shrinks its font (never squashes) to fit.
  const colW = (caption.w - 3 * pad) / 2;
  const lineY = caption.y + Math.round(caption.h * 0.8);
  g.fillStyle = hex('storiesInk');
  g.font = `${fitFont(g, t.caption, font, caption.w - 3 * pad - Math.min(colW * 0.75, measure(g, t.date.line, font)))}px ${MONO}`;
  g.fillText(t.caption, caption.x + pad, lineY);
  g.textAlign = 'right';
  g.font = `${fitFont(g, t.date.line, font, colW * 0.75)}px ${MONO}`;
  g.fillText(t.date.line, caption.x + caption.w - pad, lineY);
  g.font = `700 ${Math.round(font * 0.9)}px ${MONO}`;
  g.fillStyle = hex('storiesBorder');
  g.fillText('PIXELJAIPUR · POST CARD', caption.x + caption.w - pad, caption.y + Math.round(caption.h * 0.45), caption.w * 0.36);
  g.textAlign = 'left';

  drawStamp(g, stamp, t.date.year);
  drawPostmark(g, postmark, t.date.mark, t.date.year);
}

function measure(g: CanvasRenderingContext2D, text: string, px: number): number {
  g.font = `${px}px ${MONO}`;
  return g.measureText(text).width;
}

/** Largest font size <= px (down to 60%) at which `text` fits in `maxW`. */
function fitFont(g: CanvasRenderingContext2D, text: string, px: number, maxW: number): number {
  let f = px;
  while (f > px * 0.6 && measure(g, text, f) > maxW) f -= 1;
  return f;
}

function diamond(g: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  g.beginPath();
  g.moveTo(x, y - r);
  g.lineTo(x + r, y);
  g.lineTo(x, y + r);
  g.lineTo(x - r, y);
  g.closePath();
  g.fill();
}

/** Perforated stamp: paper edge with punched holes, a coloured face with a pixel Hawa Mahal. */
function drawStamp(g: CanvasRenderingContext2D, s: Rect, year: string): void {
  g.fillStyle = hex('storiesInk');
  g.fillRect(s.x + 3, s.y + 3, s.w, s.h); // drop shadow
  g.fillStyle = hex('storiesPaper');
  g.fillRect(s.x, s.y, s.w, s.h);
  // Perforations: holes in the paper edge (filled with the shadow/photo-dark colour).
  const hole = Math.max(2, Math.round(s.w / 22));
  const gap = hole * 3;
  g.fillStyle = hex('storiesInk');
  for (let x = s.x + gap / 2; x < s.x + s.w; x += gap) {
    dot(g, x, s.y, hole);
    dot(g, x, s.y + s.h, hole);
  }
  for (let y = s.y + gap / 2; y < s.y + s.h; y += gap) {
    dot(g, s.x, y, hole);
    dot(g, s.x + s.w, y, hole);
  }
  const m = Math.round(s.w * 0.1);
  const f = { x: s.x + m, y: s.y + m, w: s.w - 2 * m, h: s.h - 2 * m };
  g.fillStyle = hex('storiesStampFace');
  g.fillRect(f.x, f.y, f.w, f.h);
  // Pixel Hawa Mahal: a five-tier stepped screen with window dots and chhatri tops.
  const px = Math.max(1, Math.round(f.w / 24));
  const cx = f.x + f.w / 2;
  const baseY = f.y + f.h * 0.78;
  const tiers = [10, 9, 7, 5, 3];
  tiers.forEach((half, i) => {
    const y = baseY - (i + 1) * px * 3;
    g.fillStyle = hex(i % 2 ? 'terracottaLight' : 'terracotta');
    g.fillRect(cx - half * px, y, half * 2 * px, px * 3);
    g.fillStyle = hex('storiesInk');
    for (let k = -half + 1; k < half; k += 2) g.fillRect(cx + k * px, y + px, px, px);
  });
  g.fillStyle = hex('limeWhite');
  for (const k of [-2, 0, 2]) g.fillRect(cx + k * px - px / 2, baseY - 16 * px - px * (k === 0 ? 1 : 0), px, px);
  g.fillStyle = hex('storiesInk');
  g.font = `700 ${Math.round(f.h * 0.12)}px ${MONO}`;
  g.textAlign = 'center';
  g.fillText('INDIA', cx, f.y + f.h * 0.16, f.w * 0.9);
  g.font = `700 ${Math.round(f.h * 0.11)}px ${MONO}`;
  g.fillText(`₹5 · ${year}`, cx, f.y + f.h * 0.95, f.w * 0.9);
  g.textAlign = 'left';
}

function dot(g: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fill();
}

/** Round postmark ring with JAIPUR, the day and year, plus wavy cancel lines. */
function drawPostmark(g: CanvasRenderingContext2D, p: { cx: number; cy: number; r: number }, mark: string, year: string): void {
  g.save();
  g.globalAlpha = 0.8;
  g.strokeStyle = hex('storiesPostmark');
  g.fillStyle = hex('storiesPostmark');
  g.lineWidth = Math.max(2, p.r / 14);
  g.beginPath();
  g.arc(p.cx, p.cy, p.r, 0, Math.PI * 2);
  g.stroke();
  g.beginPath();
  g.arc(p.cx, p.cy, p.r * 0.72, 0, Math.PI * 2);
  g.stroke();
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `700 ${Math.round(p.r * 0.3)}px ${MONO}`;
  g.fillText(mark, p.cx, p.cy - p.r * 0.17);
  g.fillText(year, p.cx, p.cy + p.r * 0.2);
  // JAIPUR around the top of the ring.
  const word = 'JAIPUR';
  g.font = `700 ${Math.round(p.r * 0.2)}px ${MONO}`;
  for (let i = 0; i < word.length; i++) {
    const a = -Math.PI / 2 + (i - (word.length - 1) / 2) * 0.32;
    g.save();
    g.translate(p.cx + Math.cos(a) * p.r * 0.86, p.cy + Math.sin(a) * p.r * 0.86);
    g.rotate(a + Math.PI / 2);
    g.fillText(word[i], 0, 0);
    g.restore();
  }
  // Wavy cancel lines to the left of the ring.
  for (let k = -1; k <= 1; k++) {
    g.beginPath();
    for (let i = 0; i <= 24; i++) {
      const x = p.cx - p.r * 1.1 - i * (p.r / 8);
      const y = p.cy + k * p.r * 0.35 + Math.sin(i * 0.9) * p.r * 0.07;
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.stroke();
  }
  g.restore();
  g.textBaseline = 'alphabetic';
}
