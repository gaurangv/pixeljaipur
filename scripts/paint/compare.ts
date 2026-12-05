/**
 * AI-paint spike, step 4: comparison page. Converts controls + painted PNGs to 768² WebP (Playwright
 * canvas) and writes data/paint/spike/compare/index.html with patch tabs, a style × model grid with
 * fidelity badges, and a viewer (before/after slider against our render, edges overlay).
 * Run fidelity.ts first. Usage: npx tsx scripts/paint/compare.ts
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { OVERLAP, PATCHES, SIZE } from './patches';
import { STYLES } from './styles';

/** Columns shown (round 2: FLUX.2 only; other models' images stay on disk). */
const COLUMNS = [
  { slug: 'flux2', id: 'fal-ai/flux-2/edit', cost: 0.024, note: 'as painted' },
  { slug: 'flux2-px', id: 'flux2 + pixel pass', cost: 0, note: 'palette + dither, 1 texel/px' },
  { slug: 'flux2-px2', id: 'flux2 + pixel pass', cost: 0, note: 'palette + dither, 2 texels/px' },
];
/** Seam-test sources: the anchored variant joins the plain ones. */
const SEAM_MODELS = [...COLUMNS, { slug: 'flux2-anchor', id: 'flux2, t00 as style reference', cost: 0.036, note: 'style anchor' }];
/** In-app crop: the centre 340 px, shown at 3x like zoom level 3. */
const CROP = 340;

const root = resolve('data/paint/spike');
const out = resolve(root, 'compare');
rmSync(out, { recursive: true, force: true });
mkdirSync(resolve(out, 'img'), { recursive: true });

type Fid = { style: string; model: string; patch: string; precision: number; recall: number; f1: number };
const fid: Fid[] = existsSync(resolve(root, 'fidelity.json')) ? JSON.parse(readFileSync(resolve(root, 'fidelity.json'), 'utf8')) : [];
const f1 = (style: string, model: string, patch: string) => fid.find((f) => f.style === style && f.model === model && f.patch === patch);

const browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch());
const page = await browser.newPage();
await page.evaluate('window.__name = (f) => f');

async function toWebp(src: string, name: string, size = 768, q = 0.86, crop = 0) {
  const url = await page.evaluate(
    async ({ data, size, q, crop }) => {
      const i = new Image();
      await new Promise((ok, err) => ((i.onload = ok), (i.onerror = err), (i.src = data)));
      const c = document.createElement('canvas');
      c.width = c.height = size;
      const g = c.getContext('2d')!;
      g.imageSmoothingQuality = 'high';
      if (crop) {
        const o = (i.naturalWidth - crop) / 2;
        g.imageSmoothingEnabled = false;
        g.drawImage(i, o, o, crop, crop, 0, 0, size, size);
      } else g.drawImage(i, 0, 0, size, size);
      return c.toDataURL('image/webp', q);
    },
    { data: `data:image/png;base64,${readFileSync(src).toString('base64')}`, size, q, crop },
  );
  writeFileSync(resolve(out, 'img', name), Buffer.from(url.split(',')[1], 'base64'));
  return `img/${name}`;
}

const data = [];
const seams = {
  control: null as string | null,
  /** Mosaic is (SIZE + STEP)² px; overlap bands as fractions of its width, for the overlay. */
  band: { start: (SIZE - OVERLAP) / (2 * SIZE - OVERLAP), end: SIZE / (2 * SIZE - OVERLAP) },
  cells: [] as { style: string; model: string; src: string; seam: number | null; tone: number | null; pairs: number[] }[],
};
try {
  for (const p of PATCHES) {
    const c = (k: string) => resolve(root, 'controls', `${p.id}-${k}.png`);
    if (!existsSync(c('colour-noshadow'))) continue;
    const base = f1('control', 'render', p.id);
    const entry = {
      id: p.id,
      label: p.label,
      x: p.x,
      y: p.y,
      control: await toWebp(c('colour-noshadow'), `${p.id}-control.webp`),
      shadow: await toWebp(c('colour'), `${p.id}-shadow.webp`),
      depth: await toWebp(c('depth'), `${p.id}-depth.webp`),
      edges: await toWebp(c('edges'), `${p.id}-edges.webp`),
      controlCrop: await toWebp(c('colour-noshadow'), `${p.id}-control-crop.webp`, CROP, 0.95, CROP),
      shadowCrop: await toWebp(c('colour'), `${p.id}-shadow-crop.webp`, CROP, 0.95, CROP),
      depthCrop: await toWebp(c('depth'), `${p.id}-depth-crop.webp`, CROP, 0.95, CROP),
      edgesCrop: await toWebp(c('edges'), `${p.id}-edges-crop.webp`, CROP, 0.95, CROP),
      baseF1: base?.f1 ?? null,
      cells: [] as { style: string; model: string; src: string; crop: string; f1: number | null; p: number | null; r: number | null; ms: number | null }[],
    };
    for (const s of STYLES)
      for (const m of COLUMNS) {
        const png = resolve(root, s.id, m.slug, `${p.id}.png`);
        if (!existsSync(png)) continue;
        const meta = existsSync(png.replace(/\.png$/, '.json')) ? JSON.parse(readFileSync(png.replace(/\.png$/, '.json'), 'utf8')) : {};
        const f = f1(s.id, m.slug, p.id);
        entry.cells.push({
          style: s.id,
          model: m.slug,
          src: await toWebp(png, `${p.id}-${s.id}-${m.slug}.webp`),
          crop: await toWebp(png, `${p.id}-${s.id}-${m.slug}-crop.webp`, CROP, 0.95, CROP),
          f1: f?.f1 ?? null,
          p: f?.precision ?? null,
          r: f?.recall ?? null,
          ms: meta.ms ?? null,
        });
      }
    data.push(entry);
    console.log('compare', p.id, entry.cells.length, 'paintings');
  }
  // Seam test mosaics.
  const seamScores: { style: string; model: string; seam: number; pairs: number[]; tone: number; tonePairs: number[] }[] = existsSync(resolve(root, 'seams.json'))
    ? JSON.parse(readFileSync(resolve(root, 'seams.json'), 'utf8'))
    : [];
  const score = (style: string, model: string) => seamScores.find((x) => x.style === style && x.model === model);
  const ctrlMosaic = resolve(root, 'controls', 'mosaic.png');
  if (existsSync(ctrlMosaic)) {
    seams.control = await toWebp(ctrlMosaic, 'seam-control.webp', 1024, 0.88);
    for (const s of STYLES)
      for (const m of SEAM_MODELS) {
        const png = resolve(root, s.id, m.slug, 'mosaic.png');
        if (!existsSync(png)) continue;
        const sc = score(s.id, m.slug);
        seams.cells.push({ style: s.id, model: m.slug, src: await toWebp(png, `seam-${s.id}-${m.slug}.webp`, 1024, 0.88), seam: sc?.seam ?? null, tone: sc?.tone ?? null, pairs: sc?.tonePairs ?? [] });
      }
    console.log('compare seams', seams.cells.length, 'mosaics');
  }
} finally {
  await browser.close();
}

const meta = {
  styles: STYLES.map((s) => ({ id: s.id, label: s.label })),
  models: COLUMNS,
  seamModels: SEAM_MODELS,
  patches: data,
  seams,
};
const tpl = readFileSync(resolve('scripts/paint/compare.html'), 'utf8');
writeFileSync(resolve(out, 'index.html'), tpl.replace('/*DATA*/null', JSON.stringify(meta)));
console.log('wrote', resolve(out, 'index.html'));
