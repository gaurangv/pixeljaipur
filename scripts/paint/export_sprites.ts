/**
 * Painted actors, step 1: export a control image set per sprite sheet (src/paint/spriteSheets.ts).
 * Each sheet is rendered by the app's `?sprites=<sheet>` shot route at 1024 x 1024 px: our box
 * model of one kind + variant at every heading, each ground point on its cell centre, plain ground,
 * rot 0, no cast shadows. Per sheet:
 *   <sheet>-colour.png   the render (the painter's input)
 *   <sheet>-mask.png     white where the model is (packed-depth view without the ground), else black
 *   <sheet>-edges.png    black depth-jump lines on white (fidelity reference)
 * plus sheets.json (cell rects, anchors in px, headings, metres per px) for sprite_atlas.ts.
 * Output: data/paint/sprites/controls/ (git-ignored).
 *
 * Usage: npx tsx scripts/paint/export_sprites.ts [--sheets auto-0,scooter-0] [--gpu]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { SHEET_PX, SHEETS, GRID_DEG } from '../../src/paint/spriteSheets';

const argv = process.argv.slice(2);
const opt = (n: string) => {
  const i = argv.indexOf(`--${n}`);
  return i >= 0 ? argv[i + 1] : undefined;
};
const ids = opt('sheets')?.split(',');
const sheets = SHEETS.filter((s) => !ids || ids.includes(s.id));
if (ids && sheets.length !== ids.length) throw new Error(`unknown sheet id in ${ids.join(',')}; known: ${SHEETS.map((s) => s.id).join(' ')}`);
const outDir = resolve('data/paint/sprites/controls');
mkdirSync(outDir, { recursive: true });

const server = await createServer({ server: { port: 5180, strictPort: false }, logLevel: 'error' });
await server.listen();
const base = server.resolvedUrls?.local[0] ?? 'http://localhost:5180/';
const launchArgs = argv.includes('--gpu')
  ? ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11']
  : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const browser = await chromium.launch({ channel: 'chrome', args: launchArgs }).catch(() => chromium.launch({ args: launchArgs }));
const page = await browser.newPage({ viewport: { width: SHEET_PX, height: SHEET_PX }, deviceScaleFactor: 1 });
page.on('console', (m) => m.type() === 'error' && console.error('[page]', m.text()));

try {
  for (const s of sheets) {
    await page.goto(`${base}?shot=1&sprites=${s.id}&mpp=${s.mpp}&zoom=1&rot=0&x=0&y=0`);
    await page.waitForFunction(() => window.__pjReady === true, null, { timeout: 60_000 });
    await page.screenshot({ path: resolve(outDir, `${s.id}-colour.png`) });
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
      let n = 0;
      for (let i = 0; i < px.length; i += 4) {
        const empty = px[i] === 255 && px[i + 1] === 255 && px[i + 2] === 255;
        if (!empty) n++;
        px[i] = px[i + 1] = px[i + 2] = empty ? 0 : 255;
        px[i + 3] = 255;
      }
      g.putImageData(img, 0, 0);
      return { url: c.toDataURL('image/png'), n, w: c.width, h: c.height };
    });
    if (mask.w !== SHEET_PX || mask.h !== SHEET_PX) throw new Error(`${s.id}: canvas ${mask.w}x${mask.h}, expected ${SHEET_PX}²`);
    writeFileSync(resolve(outDir, `${s.id}-mask.png`), Buffer.from(mask.url.split(',')[1], 'base64'));
    await page.evaluate(() => window.__pjPaint!.view(2));
    await page.screenshot({ path: resolve(outDir, `${s.id}-edges.png`) });
    console.log('sprites', s.id.padEnd(18), `${s.kind} paint ${s.paint}${s.outfit ? ` outfit ${s.outfit}` : ''}, ${s.cells.length} cells, ${s.mpp} m/px, ${mask.n} model px`);
  }
  // sheets.json: everything needed to cut cells out of a (painted) sheet, for ALL sheets.
  writeFileSync(
    resolve(outDir, 'sheets.json'),
    JSON.stringify({ sheetPx: SHEET_PX, gridDeg: GRID_DEG, rot: 0, sheets: SHEETS }, null, 1),
  );
} finally {
  await browser.close();
  await server.close();
}
