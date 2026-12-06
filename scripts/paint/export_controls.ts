/**
 * AI-paint spike, step 1: export control images for a few test patches (rot 0, 1024 x 1024 px at
 * 0.33 m/px, about 340 m across). Per patch:
 *   <id>-colour.png           our render, no traffic/people/pins/outline (paint=1)
 *   <id>-colour-noshadow.png  the same without cast shadows
 *   <id>-depth.png            depth, near = bright, normalised over the patch (ControlNet style)
 *   <id>-edges.png            black lines on white where depth jumps (silhouettes)
 * Output: data/paint/spike/controls/ (git-ignored). Usage: npx tsx scripts/paint/export_controls.ts [patch-id ...]
 *
 * City grid mode (painted city, scripts/paint/grid.ts): only <tile>-colour-noshadow.png and
 * <tile>-edges.png per tile, into data/paint/city/controls/. Tiles already on disk are skipped.
 *   npx tsx scripts/paint/export_controls.ts --grid city [--pilot | --tiles r7c11,r7c12] [--gpu] [--force]
 * --force re-renders tiles that already exist (after the city data changes).
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { ALL_PATCHES, PATCHES, SIZE, MPP as SPIKE_MPP } from './patches';
import { cityGrid, MPP as CITY_MPP, pilotTiles, SIZE as CITY_SIZE } from './grid';
import { writeCoverage } from './coverage';

const argv = process.argv.slice(2);
const flag = (n: string) => argv.includes(`--${n}`);
const opt = (n: string) => {
  const i = argv.indexOf(`--${n}`);
  return i >= 0 ? argv[i + 1] : undefined;
};
const city = opt('grid') === 'city';
if (city && CITY_SIZE !== SIZE) throw new Error('city grid and spike patches must share SIZE');
const MPP = city ? CITY_MPP : SPIKE_MPP;
const outDir = resolve(city ? 'data/paint/city/controls' : 'data/paint/spike/controls');
mkdirSync(outDir, { recursive: true });
const only = argv.filter((a, i) => !a.startsWith('--') && !(i > 0 && ['--grid', '--tiles'].includes(argv[i - 1])));
const tileIds = opt('tiles')?.split(',');
const patches = city
  ? (flag('pilot') ? pilotTiles() : cityGrid().tiles)
      .filter((t) => !tileIds || tileIds.includes(t.id))
      .filter((t) => flag('force') || !existsSync(resolve(outDir, `${t.id}-edges.png`)))
      .map((t) => ({ id: t.id, x: t.x, y: t.y, label: `row ${t.row} col ${t.col}` }))
  : only.length
    ? ALL_PATCHES.filter((p) => only.includes(p.id))
    : PATCHES;
if (city) console.log(`${patches.length} city tiles to export at ${MPP} m/px`);

const server = await createServer({ server: { port: 5180, strictPort: false }, logLevel: 'error' });
await server.listen();
const base = server.resolvedUrls?.local[0] ?? 'http://localhost:5180/';
// Same software GL as scripts/shots.ts, so control images are deterministic.
// --gpu: real GPU (much faster; same pixels in practice, but not guaranteed bit-identical).
const launchArgs = flag('gpu')
  ? ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11']
  : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const browser = await chromium.launch({ channel: 'chrome', args: launchArgs }).catch(() => chromium.launch({ args: launchArgs }));
const page = await browser.newPage({ viewport: { width: SIZE, height: SIZE }, deviceScaleFactor: 1 });
page.on('console', (m) => m.type() === 'error' && console.error('[page]', m.text()));

/** Read the WebGL canvas (preserveDrawingBuffer in shot mode) and decode the packed depth. */
const depthPng = () =>
  page.evaluate(() => {
    const src = document.querySelector<HTMLCanvasElement>('#scene')!;
    const c = document.createElement('canvas');
    c.width = src.width;
    c.height = src.height;
    const g = c.getContext('2d')!;
    g.drawImage(src, 0, 0);
    const img = g.getImageData(0, 0, c.width, c.height);
    const px = img.data;
    const n = c.width * c.height;
    const d = new Float32Array(n);
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < n; i++) {
      const r = px[4 * i], gg = px[4 * i + 1], b = px[4 * i + 2];
      if (r === 255 && gg === 255 && b === 255) { d[i] = NaN; continue; } // empty space
      const v = r / 255 + gg / 65025 + b / 16581375;
      d[i] = v;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    const span = hi - lo || 1;
    for (let i = 0; i < n; i++) {
      const v = Number.isNaN(d[i]) ? 0 : Math.round(255 * (1 - (d[i] - lo) / span) * 0.9 + 25);
      px[4 * i] = px[4 * i + 1] = px[4 * i + 2] = v;
      px[4 * i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    return c.toDataURL('image/png');
  });

try {
  const t0 = Date.now();
  for (const [n, p] of patches.entries()) {
    const kinds = city ? ([['colour-noshadow', '&shadows=0']] as const) : ([['colour', ''], ['colour-noshadow', '&shadows=0']] as const);
    for (const [suffix, extra] of kinds) {
      await page.goto(`${base}?shot=1&paint=1&mpp=${MPP}&zoom=1&rot=0&x=${p.x}&y=${p.y}${extra}`);
      await page.waitForFunction(() => window.__pjReady === true, null, { timeout: 60_000 });
      await page.screenshot({ path: resolve(outDir, `${p.id}-${suffix}.png`) });
      if (city) {
        // Coverage mask: white where the scene has geometry, black where the packed-depth view
        // shows empty space (pure white). The painter invents buildings in the empty backdrop,
        // so pyramid.ts drops painted pixels outside this mask.
        await page.evaluate(() => window.__pjPaint!.view(1));
        const mask = await page.evaluate(() => {
          const src = document.querySelector<HTMLCanvasElement>('#scene')!;
          const c = document.createElement('canvas');
          c.width = src.width;
          c.height = src.height;
          const g = c.getContext('2d')!;
          g.drawImage(src, 0, 0);
          const img = g.getImageData(0, 0, c.width, c.height);
          const px = img.data;
          let scene = 0;
          for (let i = 0; i < px.length; i += 4) {
            const empty = px[i] === 255 && px[i + 1] === 255 && px[i + 2] === 255;
            if (!empty) scene++;
            px[i] = px[i + 1] = px[i + 2] = empty ? 0 : 255;
            px[i + 3] = 255;
          }
          g.putImageData(img, 0, 0);
          return { url: c.toDataURL('image/png'), coverage: scene / (px.length / 4) };
        });
        writeFileSync(resolve(outDir, `${p.id}-mask.png`), Buffer.from(mask.url.split(',')[1], 'base64'));
        writeCoverage({ [p.id]: +mask.coverage.toFixed(4) }); // coverage.ts: low-coverage tiles aren't painted
        await page.evaluate(() => window.__pjPaint!.view(2));
        await page.screenshot({ path: resolve(outDir, `${p.id}-edges.png`) });
      } else if (suffix === 'colour') {
        await page.evaluate(() => window.__pjPaint!.view(1));
        const url = await depthPng();
        writeFileSync(resolve(outDir, `${p.id}-depth.png`), Buffer.from(url.split(',')[1], 'base64'));
        await page.evaluate(() => window.__pjPaint!.view(2));
        await page.screenshot({ path: resolve(outDir, `${p.id}-edges.png`) });
      }
    }
    const eta = city ? `  ${n + 1}/${patches.length}, ~${Math.round(((Date.now() - t0) / (n + 1)) * (patches.length - n - 1) / 60000)} min left` : '';
    console.log('controls', p.id, `(${p.x}, ${p.y})`, p.label + eta);
  }
} finally {
  await browser.close();
  await server.close();
}
