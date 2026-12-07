/**
 * Painted city: stitch grid tiles into a deep-zoom pyramid, score seams and fidelity.
 *
 * The whole city mosaic is ~22k x 13k px, too big for one canvas, so it is built in CELL x CELL
 * output cells. Each cell is composited from the 1-4 tiles over it with linear feathering across
 * the OVERLAP bands (as in stitch.ts; edges with no neighbour keep full weight). Pixels no tile
 * covers stay transparent, so the runtime can show the 3D render there.
 *
 * Level 0 is the painting's own resolution (grid MPP); level z has mpp = MPP * 2^z and is made by
 * halving 2x2 cells of level z-1, until the grid fits in one cell.
 *
 * Output (git-ignored), under data/paint/city/<source>/:
 *   pyramid/<z>/<cx>_<cy>.webp, pyramid/manifest.json   (runtime layer; for illustration these go to the
 *   committed data/paint-pyramid/illustration/ instead, which the app bundles)
 *   seams.json      seam + tone score per neighbour pair, worst first (stitch.ts definitions)
 *   fidelity.json   edge F1 per tile against its control edges; F1 < FLAG_F1 is flagged
 *   mosaic.png      the full stitched mosaic, only when it is small (pilot)
 *
 * Usage: npx tsx scripts/paint/pyramid.ts [--source illustration|controls] [--pilot | --tiles r7c11,..]
 * Sources: controls = our own colour-noshadow renders (must score seam 0: proves the grid maths).
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { cityGrid, pilotTiles, toGround, type GridTile } from './grid';
import { scoreEdges } from './fidelity';
import { paintable, readCoverage } from './coverage';

const CELL = 512;
const FLAG_F1 = 0.55;
const WEBP_Q = 0.9;
const MOSAIC_MAX_PX = 40e6;

const argv = process.argv.slice(2);
const opt = (n: string) => {
  const i = argv.indexOf(`--${n}`);
  return i >= 0 ? argv[i + 1] : undefined;
};
const source = opt('source') ?? 'illustration';
const root = resolve('data/paint/city');
const srcDir = resolve(root, source === 'controls' ? 'controls' : source);
const outDir = resolve(root, source);
const tilePath = (id: string) => resolve(srcDir, source === 'controls' ? `${id}-colour-noshadow.png` : `${id}.png`);

const grid = cityGrid();
const { size: SIZE, step: STEP, overlap: OVERLAP, mpp: MPP } = grid;
const ids = opt('tiles')?.split(',');
const wanted = argv.includes('--pilot') ? pilotTiles() : grid.tiles.filter((t) => !ids || ids.includes(t.id));
// Low-coverage tiles (coverage.ts) are left out even if a painting exists; the controls source keeps all.
const cov = readCoverage();
const used = source === 'controls' ? wanted : wanted.filter((t) => paintable(t.id, cov));
const tiles = used.filter((t) => existsSync(tilePath(t.id)));
const missing = used.filter((t) => !existsSync(tilePath(t.id))).map((t) => t.id);
if (!tiles.length) {
  console.error(`no ${source} tiles found in ${srcDir}`);
  process.exit(1);
}
console.log(`${source}: ${tiles.length} tiles${missing.length ? `, ${missing.length} missing (${missing.slice(0, 8).join(' ')}${missing.length > 8 ? ' ...' : ''})` : ''}`);

const byRC = new Map(tiles.map((t) => [`${t.row},${t.col}`, t]));
const at = (row: number, col: number) => byRC.get(`${row},${col}`);
/** Tile top-left in mosaic px (the mosaic spans the whole grid, rows down). */
const tx = (t: GridTile) => t.col * STEP;
const ty = (t: GridTile) => t.row * STEP;
const W = (grid.cols - 1) * STEP + SIZE;
const H = (grid.rows - 1) * STEP + SIZE;

// Only the bounding box of the present tiles gets cells.
const bx0 = Math.min(...tiles.map(tx)), by0 = Math.min(...tiles.map(ty));
const bx1 = Math.max(...tiles.map(tx)) + SIZE, by1 = Math.max(...tiles.map(ty)) + SIZE;

const browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch());
const page = await browser.newPage();
await page.evaluate('window.__name = (f) => f'); // tsx keepNames helper used inside evaluate()
// 'mask:<id>' = the tile's coverage mask (export_controls.ts); null when there is none (all covered).
const maskPath = (id: string) => resolve(root, 'controls', `${id}-mask.png`);
await page.exposeFunction('pjTile', (id: string) => {
  const path = id.startsWith('mask:') ? maskPath(id.slice(5)) : tilePath(id);
  return existsSync(path) ? `data:image/png;base64,${readFileSync(path).toString('base64')}` : null;
});
await page.exposeFunction('pjFile', (p: string) => (existsSync(p) ? `data:image/webp;base64,${readFileSync(p).toString('base64')}` : null));

// Page-side helpers: an LRU of decoded tiles (row-major passes need about two tile rows).
await page.evaluate(
  ({ size, cap }) => {
    const w = window as any;
    const cache = new Map<string, Uint8ClampedArray | null>();
    const load = (src: string) =>
      new Promise<HTMLImageElement>((ok, err) => {
        const i = new Image();
        i.onload = () => ok(i);
        i.onerror = err;
        i.src = src;
      });
    w.pjLoad = load;
    w.pjPixels = async (id: string) => {
      const hit = cache.get(id);
      if (hit !== undefined) {
        cache.delete(id);
        cache.set(id, hit);
        return hit;
      }
      const c = document.createElement('canvas');
      c.width = c.height = size;
      const g = c.getContext('2d')!;
      const src = await w.pjTile(id);
      if (!src) {
        cache.set(id, null);
        return null;
      }
      g.drawImage(await load(src), 0, 0, size, size);
      const px = g.getImageData(0, 0, size, size).data;
      cache.set(id, px);
      if (cache.size > cap) cache.delete(cache.keys().next().value!);
      return px;
    };
  },
  { size: SIZE, cap: Math.max(64, 2 * grid.cols + 8) },
);

// The illustration pyramid is committed (the app bundles it); other sources stay git-ignored.
const pyrDir = source === 'illustration' ? resolve('data/paint-pyramid/illustration') : resolve(outDir, 'pyramid');
const cleanPyramid = pyrDir;
rmSync(cleanPyramid, { recursive: true, force: true });
const cellPath = (z: number, cx: number, cy: number) => resolve(pyrDir, String(z), `${cx}_${cy}.webp`);
const save = (path: string, url: string) => {
  mkdirSync(resolve(path, '..'), { recursive: true });
  writeFileSync(path, Buffer.from(url.split(',')[1], 'base64'));
};

try {
  // --- Level 0: feathered composite per cell -----------------------------------------------------
  const cx0 = Math.floor(bx0 / CELL), cy0 = Math.floor(by0 / CELL);
  const cx1 = Math.ceil(bx1 / CELL), cy1 = Math.ceil(by1 / CELL);
  const cells0: string[] = [];
  const t0 = Date.now();
  for (let cy = cy0; cy < cy1; cy++) {
    for (let cx = cx0; cx < cx1; cx++) {
      const x0 = cx * CELL, y0 = cy * CELL;
      // Tiles overlapping this cell, with which neighbours exist (they decide the feather sides).
      const cover = tiles
        .filter((t) => tx(t) < x0 + CELL && tx(t) + SIZE > x0 && ty(t) < y0 + CELL && ty(t) + SIZE > y0)
        .map((t) => ({
          id: t.id,
          ox: tx(t) - x0,
          oy: ty(t) - y0,
          l: !!at(t.row, t.col - 1),
          r: !!at(t.row, t.col + 1),
          u: !!at(t.row - 1, t.col),
          d: !!at(t.row + 1, t.col),
        }));
      if (!cover.length) continue;
      const url = await page.evaluate(
        async ({ cover, cell, size, overlap, q }) => {
          const w = window as any;
          const acc = new Float32Array(cell * cell * 3), ws = new Float32Array(cell * cell);
          const ramp = (v: number, lo: boolean, hi: boolean) =>
            Math.min(lo ? (v + 0.5) / overlap : 1, hi ? (size - v - 0.5) / overlap : 1, 1);
          for (const c of cover) {
            const px: Uint8ClampedArray = await w.pjPixels(c.id);
            // Painted pixels outside the scene (the empty backdrop) get no weight: they stay transparent.
            const mk: Uint8ClampedArray | null = await w.pjPixels(`mask:${c.id}`);
            const ya = Math.max(0, c.oy), yb = Math.min(cell, c.oy + size);
            const xa = Math.max(0, c.ox), xb = Math.min(cell, c.ox + size);
            for (let y = ya; y < yb; y++) {
              const ly = y - c.oy, wy = ramp(ly, c.u, c.d);
              for (let x = xa; x < xb; x++) {
                const lx = x - c.ox, j = 4 * (ly * size + lx);
                const wgt = wy * ramp(lx, c.l, c.r) * (mk ? mk[j] / 255 : 1);
                if (wgt <= 0) continue;
                const i = y * cell + x;
                acc[3 * i] += wgt * px[j];
                acc[3 * i + 1] += wgt * px[j + 1];
                acc[3 * i + 2] += wgt * px[j + 2];
                ws[i] += wgt;
              }
            }
          }
          const cv = document.createElement('canvas');
          cv.width = cv.height = cell;
          const g = cv.getContext('2d')!;
          const img = g.createImageData(cell, cell);
          for (let i = 0; i < cell * cell; i++) {
            if (ws[i] <= 0) continue; // uncovered: transparent
            for (let ch = 0; ch < 3; ch++) img.data[4 * i + ch] = acc[3 * i + ch] / ws[i];
            img.data[4 * i + 3] = 255;
          }
          g.putImageData(img, 0, 0);
          return cv.toDataURL('image/webp', q);
        },
        { cover, cell: CELL, size: SIZE, overlap: OVERLAP, q: WEBP_Q },
      );
      save(cellPath(0, cx, cy), url);
      cells0.push(`${cx}_${cy}`);
    }
    process.stdout.write(`\r  level 0: row ${cy - cy0 + 1}/${cy1 - cy0}, ${cells0.length} cells, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  }
  console.log();

  // --- Coarser levels: halve 2x2 cells ----------------------------------------------------------
  const levels = [{ z: 0, mpp: MPP, cells: cells0 }];
  let span = Math.max(cx1, cy1);
  for (let z = 1; span > 1; z++) {
    span = Math.ceil(span / 2);
    const prev = new Set(levels[z - 1].cells);
    const parents = new Set([...prev].map((k) => k.split('_').map((v) => Math.floor(+v / 2)).join('_')));
    const cells: string[] = [];
    for (const k of parents) {
      const [px, py] = k.split('_').map(Number);
      const kids = [0, 1, 2, 3]
        .map((i) => ({ dx: i & 1, dy: i >> 1 }))
        .filter(({ dx, dy }) => prev.has(`${2 * px + dx}_${2 * py + dy}`))
        .map(({ dx, dy }) => ({ dx, dy, path: cellPath(z - 1, 2 * px + dx, 2 * py + dy) }));
      const url = await page.evaluate(
        async ({ kids, cell, q }) => {
          const w = window as any;
          const cv = document.createElement('canvas');
          cv.width = cv.height = cell;
          const g = cv.getContext('2d')!;
          g.imageSmoothingEnabled = true;
          g.imageSmoothingQuality = 'high';
          for (const k of kids) g.drawImage(await w.pjLoad(await w.pjFile(k.path)), (k.dx * cell) / 2, (k.dy * cell) / 2, cell / 2, cell / 2);
          return cv.toDataURL('image/webp', q);
        },
        { kids, cell: CELL, q: WEBP_Q },
      );
      save(cellPath(z, px, py), url);
      cells.push(k);
    }
    levels.push({ z, mpp: MPP * 2 ** z, cells });
    console.log(`  level ${z}: ${cells.length} cells at ${(MPP * 2 ** z).toFixed(3)} m/px`);
  }

  // --- Manifest: everything the runtime tile layer needs ----------------------------------------
  // Mosaic px (0,0) is the top-left corner of tile r0c0; its centre is grid.originPx (screen px, y down).
  const originScreenPx = { x: grid.originPx.x - SIZE / 2, y: grid.originPx.y - SIZE / 2 };
  const [gx, gy] = toGround(originScreenPx.x * MPP, -originScreenPx.y * MPP);
  writeFileSync(
    resolve(pyrDir, 'manifest.json'),
    JSON.stringify(
      {
        source,
        rot: 0,
        cell: CELL,
        format: 'webp',
        mosaicPx: { w: W, h: H },
        /** Screen px (rot 0, x right, y down, at level-0 mpp) of mosaic px (0,0). */
        originScreenPx,
        /** Ground point (data metres, h = 0) that sits under mosaic px (0,0). */
        originGround: { x: +gx.toFixed(4), y: +gy.toFixed(4) },
        levels: levels.map((l) => ({ z: l.z, mpp: l.mpp, cells: l.cells.length })),
        tiles: tiles.map((t) => t.id),
        missingTiles: missing,
      },
      null,
      2,
    ),
  );

  // --- Seams: every neighbour pair present (stitch.ts definitions) ------------------------------
  const pairs = tiles.flatMap((t) =>
    [
      [at(t.row, t.col + 1), true],
      [at(t.row + 1, t.col), false],
    ]
      .filter(([b]) => b)
      .map(([b, h]) => ({ a: t.id, b: (b as GridTile).id, h: h as boolean })),
  );
  const seams = [];
  for (const p of pairs) {
    const r = await page.evaluate(
      async ({ p, size, step, overlap }) => {
        const w = window as any;
        const A: Uint8ClampedArray = await w.pjPixels(p.a), Bp: Uint8ClampedArray = await w.pjPixels(p.b);
        const MA: Uint8ClampedArray | null = await w.pjPixels(`mask:${p.a}`), MB: Uint8ClampedArray | null = await w.pjPixels(`mask:${p.b}`);
        // Only pixels inside the scene in both tiles count (the backdrop is dropped anyway).
        const ok = (x: number, y: number) =>
          (!MA || MA[4 * ((p.h ? y : y + step) * size + (p.h ? x + step : x))] >= 128) && (!MB || MB[4 * (y * size + x)] >= 128);
        const ww = p.h ? overlap : size, hh = p.h ? size : overlap;
        const pa = (x: number, y: number, ch: number) => A[4 * ((p.h ? y : y + step) * size + (p.h ? x + step : x)) + ch];
        const pb = (x: number, y: number, ch: number) => Bp[4 * (y * size + x) + ch];
        let s = 0, n = 0;
        for (let y = 0; y < hh; y++)
          for (let x = 0; x < ww; x++) {
            if (!ok(x, y)) continue;
            for (let ch = 0; ch < 3; ch++) (s += Math.abs(pa(x, y, ch) - pb(x, y, ch))), n++;
          }
        const B = 16;
        let ts = 0, tn = 0;
        for (let by = 0; by < hh; by += B)
          for (let bx = 0; bx < ww; bx += B)
            for (let ch = 0; ch < 3; ch++) {
              let sa = 0, sb = 0, k = 0;
              for (let y = by; y < by + B; y++)
                for (let x = bx; x < bx + B; x++) if (ok(x, y)) (sa += pa(x, y, ch)), (sb += pb(x, y, ch)), k++;
              if (k < (B * B) / 2) continue; // mostly backdrop
              ts += Math.abs(sa - sb) / k;
              tn++;
            }
        return { seam: n ? s / n : 0, tone: tn ? ts / tn : 0, covered: n > 0 };
      },
      { p, size: SIZE, step: STEP, overlap: OVERLAP },
    );
    if (!r.covered) continue; // overlap is all backdrop
    seams.push({ a: p.a, b: p.b, dir: p.h ? 'right' : 'down', seam: +r.seam.toFixed(2), tone: +r.tone.toFixed(2) });
  }
  seams.sort((x, y) => y.tone - x.tone);
  const avg = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0);
  const seamAvg = avg(seams.map((s) => s.seam)), toneAvg = avg(seams.map((s) => s.tone));
  writeFileSync(resolve(outDir, 'seams.json'), JSON.stringify({ pairs: seams.length, seam: seamAvg, tone: toneAvg, worst: seams.slice(0, 10), all: seams }, null, 2));
  console.log(`  seams: ${seams.length} pairs, seam ${seamAvg.toFixed(1)}, tone ${toneAvg.toFixed(1)}; worst tone ${seams.slice(0, 3).map((s) => `${s.a}|${s.b} ${s.tone}`).join(', ')}`);

  // --- Fidelity per tile (painted sources only) ----------------------------------------------------
  if (source !== 'controls') {
    const fid = [];
    for (const t of tiles) {
      const edges = resolve(root, 'controls', `${t.id}-edges.png`);
      if (!existsSync(edges)) continue;
      const s = await scoreEdges(page, tilePath(t.id), edges, existsSync(maskPath(t.id)) ? maskPath(t.id) : undefined);
      fid.push({ tile: t.id, f1: +s.f1.toFixed(3), precision: +s.precision.toFixed(3), recall: +s.recall.toFixed(3), flagged: s.f1 < FLAG_F1 });
    }
    fid.sort((a, b) => a.f1 - b.f1);
    writeFileSync(resolve(outDir, 'fidelity.json'), JSON.stringify(fid, null, 2));
    const flagged = fid.filter((f) => f.flagged);
    console.log(`  fidelity: mean F1 ${avg(fid.map((f) => f.f1)).toFixed(2)}, min ${fid[0]?.f1}, ${flagged.length} flagged${flagged.length ? ` (${flagged.map((f) => f.tile).join(' ')})` : ''}`);
  }

  // --- Full mosaic for small selections (pilot review) ------------------------------------------
  const mw = bx1 - bx0, mh = by1 - by0;
  if (mw * mh <= MOSAIC_MAX_PX) {
    const parts = cells0
      .map((k) => k.split('_').map(Number))
      .map(([cx, cy]) => ({ x: cx * CELL - bx0, y: cy * CELL - by0, path: cellPath(0, cx, cy) }));
    const url = await page.evaluate(
      async ({ parts, mw, mh }) => {
        const w = window as any;
        const cv = document.createElement('canvas');
        cv.width = mw;
        cv.height = mh;
        const g = cv.getContext('2d')!;
        for (const p of parts) g.drawImage(await w.pjLoad(await w.pjFile(p.path)), p.x, p.y);
        return cv.toDataURL('image/png');
      },
      { parts, mw, mh },
    );
    save(resolve(outDir, 'mosaic.png'), url);
    console.log(`  mosaic ${mw} x ${mh} px -> ${resolve(outDir, 'mosaic.png')}`);
  }
} finally {
  await browser.close();
}
