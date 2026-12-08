/**
 * Stories screenshots (p4-stories): a tour card, the history slider at 1750 / 1876.5 / 1880 at
 * one view, and a postcard. `npx tsx scripts/storyshots.ts` -> tests/shots/stories-*.png.
 * Extra views: `-- name "query" name2 "query2"`; `--phone` = 390x844 at 3x (touch).
 */
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium, type Browser } from '@playwright/test';
import { createServer } from 'vite';

const HISTORY_VIEW = 'level=1&x=-250&y=200&rot=0&t=2026-01-14T10:30';
const DEFAULTS: [string, string][] = [
  ['tour-pink-2', 'tour=pink-city&stop=2'],
  ['tour-pink-1-ui', 'tour=pink-city&stop=1&ui=1'],
  ['tour-chaupar-5', 'tour=badi-chaupar&stop=5'],
  ['year-1750', `${HISTORY_VIEW}&year=1750`],
  ['year-1797', `${HISTORY_VIEW}&year=1797`],
  ['wash-1876.2', 'level=-3&x=0&y=400&year=1876.2'],
  ['year-1880', `${HISTORY_VIEW}&year=1880`],
  ['hawa-1750', 'year=1750'],
  ['hawa-1880', 'year=1880'],
  ['postcard', 'postcard=1'],
  ['postcard-1800', 'year=1800&postcard=1&t=2026-01-14T17:20'],
];

const phone = process.argv.includes('--phone');
const args = process.argv.slice(2).filter((a) => a !== '--phone');
const views: [string, string][] = args.length >= 2 ? Array.from({ length: Math.floor(args.length / 2) }, (_, i) => [args[2 * i], args[2 * i + 1]]) : DEFAULTS;
const outDir = resolve('tests/shots');
mkdirSync(outDir, { recursive: true });
const launchArgs = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
async function launch(): Promise<Browser> {
  try {
    return await chromium.launch({ channel: 'chrome', args: launchArgs });
  } catch {
    return await chromium.launch({ args: launchArgs });
  }
}
const server = await createServer({ server: { port: 5189, strictPort: false }, logLevel: 'error' });
await server.listen();
const base = server.resolvedUrls?.local[0] ?? 'http://localhost:5189/';
const browser = await launch();
const page = await browser.newPage(
  phone ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true } : { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 },
);
page.on('console', (m) => m.type() === 'error' && console.error('[page]', m.text()));
try {
  for (const [name, q] of views) {
    await page.goto(`${base}?shot=1&${q}`);
    await page.waitForFunction(() => window.__pjReady === true, null, { timeout: 60_000 });
    const file = resolve(outDir, `stories-${name}.png`);
    await page.screenshot({ path: file });
    const st = await page.evaluate(() => window.__pjStats);
    console.log('saved', file, st ? `calls=${st.calls}` : '');
  }
} finally {
  await browser.close();
  await server.close();
}
