/**
 * AI-paint spike, step 4: comparison page. Converts controls + painted PNGs to 768² WebP (Playwright
 * canvas) and writes data/paint/spike/compare/index.html with patch tabs, a style × model grid with
 * fidelity badges, and a viewer (before/after slider against our render, edges overlay).
 * Run fidelity.ts first. Usage: npx tsx scripts/paint/compare.ts
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { PATCHES } from './patches';
import { MODELS, STYLES } from './styles';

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

async function toWebp(src: string, name: string, size = 768, q = 0.86) {
  const url = await page.evaluate(
    async ({ data, size, q }) => {
      const i = new Image();
      await new Promise((ok, err) => ((i.onload = ok), (i.onerror = err), (i.src = data)));
      const c = document.createElement('canvas');
      c.width = c.height = size;
      const g = c.getContext('2d')!;
      g.imageSmoothingQuality = 'high';
      g.drawImage(i, 0, 0, size, size);
      return c.toDataURL('image/webp', q);
    },
    { data: `data:image/png;base64,${readFileSync(src).toString('base64')}`, size, q },
  );
  writeFileSync(resolve(out, 'img', name), Buffer.from(url.split(',')[1], 'base64'));
  return `img/${name}`;
}

const data = [];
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
      baseF1: base?.f1 ?? null,
      cells: [] as { style: string; model: string; src: string; f1: number | null; p: number | null; r: number | null; ms: number | null }[],
    };
    for (const s of STYLES)
      for (const m of MODELS) {
        const png = resolve(root, s.id, m.slug, `${p.id}.png`);
        if (!existsSync(png)) continue;
        const meta = existsSync(png.replace(/\.png$/, '.json')) ? JSON.parse(readFileSync(png.replace(/\.png$/, '.json'), 'utf8')) : {};
        const f = f1(s.id, m.slug, p.id);
        entry.cells.push({
          style: s.id,
          model: m.slug,
          src: await toWebp(png, `${p.id}-${s.id}-${m.slug}.webp`),
          f1: f?.f1 ?? null,
          p: f?.precision ?? null,
          r: f?.recall ?? null,
          ms: meta.ms ?? null,
        });
      }
    data.push(entry);
    console.log('compare', p.id, entry.cells.length, 'paintings');
  }
} finally {
  await browser.close();
}

const meta = {
  styles: STYLES.map((s) => ({ id: s.id, label: s.label })),
  models: MODELS.map((m) => ({ slug: m.slug, id: m.id, cost: m.cost })),
  patches: data,
};
const tpl = readFileSync(resolve('scripts/paint/compare.html'), 'utf8');
writeFileSync(resolve(out, 'index.html'), tpl.replace('/*DATA*/null', JSON.stringify(meta)));
console.log('wrote', resolve(out, 'index.html'));
