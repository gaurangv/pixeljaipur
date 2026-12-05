/**
 * AI-paint spike, step 1: export control images for a few test patches (rot 0, 1024 x 1024 px at
 * 0.33 m/px, about 340 m across). Per patch:
 *   <id>-colour.png           our render, no traffic/people/pins/outline (paint=1)
 *   <id>-colour-noshadow.png  the same without cast shadows
 *   <id>-depth.png            depth, near = bright, normalised over the patch (ControlNet style)
 *   <id>-edges.png            black lines on white where depth jumps (silhouettes)
 * Output: data/paint/spike/controls/ (git-ignored). Usage: npx tsx scripts/paint/export_controls.ts [patch-id ...]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { ALL_PATCHES, PATCHES, SIZE, MPP } from './patches';

const outDir = resolve('data/paint/spike/controls');
mkdirSync(outDir, { recursive: true });
const only = process.argv.slice(2);
const patches = only.length ? ALL_PATCHES.filter((p) => only.includes(p.id)) : PATCHES;

const server = await createServer({ server: { port: 5180, strictPort: false }, logLevel: 'error' });
await server.listen();
const base = server.resolvedUrls?.local[0] ?? 'http://localhost:5180/';
// Same software GL as scripts/shots.ts, so control images are deterministic.
const launchArgs = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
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
  for (const p of patches) {
    for (const [suffix, extra] of [['colour', ''], ['colour-noshadow', '&shadows=0']] as const) {
      await page.goto(`${base}?shot=1&paint=1&mpp=${MPP}&zoom=1&rot=0&x=${p.x}&y=${p.y}${extra}`);
      await page.waitForFunction(() => window.__pjReady === true, null, { timeout: 60_000 });
      await page.screenshot({ path: resolve(outDir, `${p.id}-${suffix}.png`) });
      if (suffix === 'colour') {
        await page.evaluate(() => window.__pjPaint!.view(1));
        const url = await depthPng();
        writeFileSync(resolve(outDir, `${p.id}-depth.png`), Buffer.from(url.split(',')[1], 'base64'));
        await page.evaluate(() => window.__pjPaint!.view(2));
        await page.screenshot({ path: resolve(outDir, `${p.id}-edges.png`) });
      }
    }
    console.log('controls', p.id, `(${p.x}, ${p.y})`, p.label);
  }
} finally {
  await browser.close();
  await server.close();
}
