/**
 * AI-paint spike, step 2: paint control images with fal.ai models.
 * Usage: npx tsx scripts/paint/paint.ts [--models flux2,kontext] [--styles gouache] [--patches hawa] [--yes]
 * Without --yes it only prints the job list and estimated cost (no network). Results are cached at
 * data/paint/spike/<style>/<model-slug>/<patch>.png (+ .json with prompt, seed, timing, cost).
 *
 * City grid mode (painted city): crisp illustration on FLUX.2 edit, one seed for every tile.
 *   npx tsx scripts/paint/paint.ts --grid city [--pilot | --tiles r7c11,..] [--limit N]
 *        [--seed-override r3c7=42,..] [--redo r3c7,..] [--prompt-extra "..."] [--yes]
 * Controls come from data/paint/city/controls/ (export_controls.ts --grid city); paintings go to
 * data/paint/city/illustration/<tile>.png (+ .json). --redo repaints cached tiles (overwrites them).
 * Spend is added up in data/paint/city/spend.json.
 *
 * Sprite mode (painted actors): the same style, model and seed on the sprite sheets.
 *   npx tsx scripts/paint/paint.ts --grid sprites [--tiles auto-0,scooter-0] [--limit N] [--redo ids] [--yes]
 * Controls come from data/paint/sprites/controls/<sheet>-colour.png (export_sprites.ts); paintings
 * go to data/paint/sprites/illustration/<sheet>.png (+ .json); spend in data/paint/sprites/spend.json.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { ALL_PATCHES } from './patches';
import { cityGrid, pilotTiles } from './grid';
import { MIN_COVERAGE, paintable, readCoverage } from './coverage';
import { CELL_IN, cellControl, cellPainted, facesAway, facingWords } from './sprite_cells';
import { MODELS, SEEDS, STYLES } from './styles';
import { KITE_COLOUR_WORDS, PERSON_LOOKS, SHEETS, kiteVariant, personVariant } from '../../src/paint/spriteSheets';
import { download, FalError, imageRef, run, type ImageMode } from './fal';

const args = process.argv.slice(2);
const opt = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1]?.split(',') : undefined;
};
const pick = <T extends { id: string; slug?: string }>(all: T[], names?: string[]) =>
  names ? all.filter((x) => names.includes(x.id) || (x.slug && names.includes(x.slug))) : all;

const go = args.includes('--yes');
const sprites = opt('grid')?.[0] === 'sprites';
const city = opt('grid')?.[0] === 'city' || sprites;

/** The painted city's fixed style, model and seed (the seam test's shared seed). */
const CITY_STYLE = 'illustration';
const CITY_MODEL = 'flux2';
const CITY_SEED = 5505; // pilot round 2 seed (with CITY_PROMPT_SUFFIX)
/**
 * Pilot fix: r8c12 turned a cream wing pink and r8c13/r9c13 bleached pink houses white, so the
 * city run asks explicitly to keep each building's colour and an even exposure.
 */
const CITY_PROMPT_SUFFIX =
  ' Keep every building exactly the colour it has in the input: white and cream buildings stay white and cream, pink buildings stay pink. Even exposure across the whole image, no haze, no glow, no bright or faded patches.';


const root = resolve(sprites ? 'data/paint/sprites' : city ? 'data/paint/city' : 'data/paint/spike');
interface Job {
  s: (typeof STYLES)[number];
  m: (typeof MODELS)[number];
  p: { id: string };
  out: string;
  control: string;
  seed: number;
}
let jobs: Job[];
/** What each sprite sheet shows, for the sprite prompt: by variant id first, then by kind. */
const SPRITE_NAMES: Record<string, string> = {
  auto: 'Indian auto-rickshaw (a small three-wheeled taxi with a green body and a yellow canopy)',
  eRickshaw: 'Indian electric rickshaw with a canopy, a driver and passengers',
  cycleRickshaw: 'Indian cycle rickshaw (maroon) with its rider',
  scooter: 'motor scooter with its rider',
  bus: 'orange Indian city bus',
  camelCart: 'camel pulling a wooden cart with a driver',
  cow: 'Indian cow standing',
  ...Object.fromEntries(PERSON_LOOKS.map((l, i) => [personVariant(i), `Rajasthani person walking, in ${l.desc}`])),
  'pigeon-s': 'grey city pigeon standing',
  'pigeon-f': 'grey city pigeon flying with wings raised',
  ...Object.fromEntries(
    KITE_COLOUR_WORDS.flatMap((w, c) => [
      [kiteVariant(c, 'flat'), `paper kite (patang), diamond shaped, ${w}, with a small tail`],
      [kiteVariant(c, 'bank'), `paper kite (patang), diamond shaped, ${w}, with a small tail, tilted to one side as it banks`],
    ]),
  ),
};
const spriteName = (sh: { variant: string; kind: string }) => SPRITE_NAMES[sh.variant] ?? SPRITE_NAMES[sh.kind] ?? sh.kind;
if (sprites) {
  // Sprites get their own prompt: built on the city prompt, the model painted a city (2026-12-06 test).
  const base = STYLES.find((x) => x.id === CITY_STYLE)!;
  const spritePrompt = (name: string) =>
    `Repaint this image as a crisp clean vector-like isometric illustration: flat colours with subtle gradients, thin dark outlines, sharp detail. ` +
    `It is a sprite sheet: a 4 by 4 grid showing the same ${name}, one in each cell, seen from above at an isometric angle and turned to a different direction in each cell, on plain flat sand-coloured ground. ` +
    `Keep every one exactly in its place, size and outline, and keep its colours exactly as in the input. Keep the ground plain and empty between them. ` +
    `No buildings, no city, no scenery, no extra objects, no text, no border.`;
  const m = MODELS.find((x) => x.slug === CITY_MODEL)!;
  const ids = opt('tiles');
  const unknown = (ids ?? []).filter((id) => !SHEETS.some((sh) => sh.id === id));
  if (unknown.length) {
    console.error(`unknown sheet ids: ${unknown.join(' ')}; known: ${SHEETS.map((sh) => sh.id).join(' ')}`);
    process.exit(1);
  }
  // --single: one cell per call (sprite_cells.ts split first), the direction spelled out.
  const single = args.includes('--single');
  const onlyCells = opt('cells')?.map(Number);
  // Kites face the camera: no direction words, no ground.
  const singlePrompt = (name: string, deg: number, kind: string) =>
    `Repaint this image as a crisp clean vector-like isometric illustration: flat colours with subtle gradients, thin dark outlines, sharp detail. ` +
    (kind === 'kite'
      ? `It shows one ${name}, facing the viewer, on a plain flat sand-coloured background. `
      : `It shows one ${name}, seen from above at an isometric angle, on plain flat sand-coloured ground. ` +
        `Its front points toward the ${facingWords(deg)} of the image. ` +
        (facesAway(deg) && kind !== 'person' && kind !== 'pigeon'
          ? `It is driving away from the viewer: we see it from behind, its rear end and back panel face the viewer, and its front, windscreen and headlights are hidden on the far side. `
          : '')) +
    `Keep it exactly in its place, size and outline, and keep its colours exactly as in the input. ` +
    `Keep the ground plain and empty. No buildings, no scenery, no extra objects, no text, no border.`;
  const m1 = {
    ...m,
    cost: 0.006,
    input: (prompt: string, image: string, seed: number) => ({ ...m.input(prompt, image, seed), image_size: { width: CELL_IN, height: CELL_IN } }),
  };
  const picked = SHEETS.filter((sh) => !ids || ids.includes(sh.id));
  jobs = single
    ? picked.flatMap((sh) =>
        sh.cells
          .filter((c) => !onlyCells || onlyCells.includes(c.k))
          .map((c) => ({
            s: { ...base, prompt: singlePrompt(spriteName(sh), c.deg, sh.kind) },
            m: m1,
            p: { id: `${sh.id}-k${c.k}` },
            out: cellPainted(sh.id, c.k),
            control: cellControl(sh.id, c.k),
            seed: CITY_SEED,
          })),
      )
    : picked.map((sh) => ({
        s: { ...base, prompt: spritePrompt(spriteName(sh)) },
        m,
        p: { id: sh.id },
        out: resolve(root, CITY_STYLE, `${sh.id}.png`),
        control: resolve(root, 'controls', `${sh.id}-colour.png`),
        seed: CITY_SEED,
      }));
  const noControl = jobs.filter((j) => !existsSync(j.control));
  if (noControl.length) {
    console.error(`${noControl.length} sheets have no control yet (${noControl.slice(0, 6).map((j) => j.p.id).join(' ')}): run export_sprites.ts first`);
    process.exit(1);
  }
} else if (city) {
  const base = STYLES.find((x) => x.id === CITY_STYLE)!;
  // --prompt-extra "...": a line added for this run only (e.g. the Talkatora water tiles).
  const extra = args.includes('--prompt-extra') ? ` ${args[args.indexOf('--prompt-extra') + 1]}` : '';
  const s = { ...base, prompt: `${base.prompt}${CITY_PROMPT_SUFFIX}${extra}` };
  const m = MODELS.find((x) => x.slug === CITY_MODEL)!;
  const ids = opt('tiles');
  const overrides = Object.fromEntries((opt('seed-override') ?? []).map((kv) => kv.split('=')).map(([k, v]) => [k, +v]));
  const cov = readCoverage();
  const all = (args.includes('--pilot') ? pilotTiles() : cityGrid().tiles).filter((t) => !ids || ids.includes(t.id));
  const tiles = all.filter((t) => paintable(t.id, cov));
  if (tiles.length < all.length) console.log(`${all.length - tiles.length} tiles skipped: under ${MIN_COVERAGE * 100}% city (coverage.ts)`);
  jobs = tiles.map((t) => ({
    s,
    m,
    p: t,
    out: resolve(root, CITY_STYLE, `${t.id}.png`),
    control: resolve(root, 'controls', `${t.id}-colour-noshadow.png`),
    seed: overrides[t.id] ?? CITY_SEED,
  }));
  const noControl = jobs.filter((j) => !existsSync(j.control));
  if (noControl.length) {
    console.error(`${noControl.length} tiles have no control yet (${noControl.slice(0, 6).map((j) => j.p.id).join(' ')} ...): run export_controls.ts --grid city first`);
    process.exit(1);
  }
} else {
  const models = pick(MODELS, opt('models'));
  const styles = pick(STYLES, opt('styles'));
  const patches = pick(ALL_PATCHES, opt('patches'));
  jobs = styles.flatMap((s) =>
    models.flatMap((m) =>
      patches.map((p) => ({
        s,
        m,
        p,
        out: resolve(root, s.id, m.slug, `${p.id}.png`),
        control: resolve(root, 'controls', `${p.id}-${m.control}.png`),
        seed: SEEDS[p.id] ?? 1,
      })),
    ),
  );
}
// Style-anchor models: the anchor tile itself is the reference model's painting (copied, free).
for (const j of jobs)
  if (j.m.refFrom && j.p.id === j.m.refFrom.patch && !existsSync(j.out)) {
    const src = resolve(root, j.s.id, j.m.refFrom.slug, `${j.p.id}.png`);
    if (existsSync(src)) {
      mkdirSync(dirname(j.out), { recursive: true });
      copyFileSync(src, j.out);
    }
  }
const redo = new Set(opt('redo') ?? []); // city tiles or sprite cells (e.g. auto-0-k4)
let todo = jobs.filter((j) => !existsSync(j.out) || redo.has(j.p.id));
const limit = Number(opt('limit')?.[0] ?? 0);
if (limit > 0) todo = todo.slice(0, limit);
const est = todo.reduce((a, j) => a + j.m.cost, 0);
console.log(`${jobs.length} jobs, ${jobs.length - todo.length} cached, ${todo.length} to run, est. $${est.toFixed(2)}`);
for (const j of todo.slice(0, 30)) console.log(`  ${j.s.id} / ${j.m.slug} / ${j.p.id}  seed ${j.seed}  ($${j.m.cost})`);
if (todo.length > 30) console.log(`  ... and ${todo.length - 30} more`);
if (!go || !todo.length) {
  if (todo.length) console.log('dry run: add --yes to spend');
  process.exit(0);
}

let mode: ImageMode = 'data';
let spent = 0;
let failed = 0;

async function one(j: (typeof todo)[number]) {
  const { control, seed } = j;
  const t0 = Date.now();
  let ref: string | undefined;
  if (j.m.refFrom) {
    const refPath = resolve(root, j.s.id, j.m.refFrom.slug, `${j.m.refFrom.patch}.png`);
    if (!existsSync(refPath)) throw new Error(`paint ${j.m.refFrom.slug} ${j.m.refFrom.patch} first (style anchor)`);
    ref = await imageRef(refPath, mode);
  }
  const call = async () => j.m.input(j.s.prompt, await imageRef(control, mode), seed, ref);
  let res;
  try {
    res = await run(j.m.id, await call());
  } catch (e) {
    // Data URIs not accepted? Switch to fal storage uploads for the rest of the run.
    if (e instanceof FalError && mode === 'data' && e.status >= 400 && e.status < 500 && e.status !== 401 && e.status !== 403) {
      console.warn(`  ${j.m.slug}: ${e.message.slice(0, 200)}; retrying with storage upload`);
      mode = 'upload';
      res = await run(j.m.id, await call());
    } else throw e;
  }
  const url = res?.images?.[0]?.url;
  if (!url) throw new Error(`no image in response: ${JSON.stringify(res).slice(0, 300)}`);
  mkdirSync(dirname(j.out), { recursive: true });
  writeFileSync(j.out, await download(url));
  const ms = Date.now() - t0;
  spent += j.m.cost;
  if (city) {
    const sp = resolve(root, 'spend.json');
    const tot = existsSync(sp) ? JSON.parse(readFileSync(sp, 'utf8')) : { usd: 0, images: 0 };
    writeFileSync(sp, JSON.stringify({ usd: +(tot.usd + j.m.cost).toFixed(3), images: tot.images + 1, updated: new Date().toISOString() }, null, 2));
  }
  writeFileSync(
    j.out.replace(/\.png$/, '.json'),
    JSON.stringify(
      { model: j.m.id, style: j.s.id, patch: j.p.id, seed, prompt: j.s.prompt, ms, cost: j.m.cost, imageMode: mode, width: res.images[0].width, height: res.images[0].height, nsfw: res.has_nsfw_concepts },
      null,
      2,
    ),
  );
  console.log(`  done ${j.s.id} / ${j.m.slug} / ${j.p.id} in ${(ms / 1000).toFixed(1)} s`);
}

const queue = [...todo];
await Promise.all(
  Array.from({ length: 3 }, async () => {
    for (let j = queue.shift(); j; j = queue.shift()) {
      try {
        await one(j);
      } catch (e) {
        failed++;
        console.error(`  FAILED ${j.s.id} / ${j.m.slug} / ${j.p.id}: ${(e as Error).message}`);
        if (e instanceof FalError && (e.status === 401 || e.status === 403)) queue.length = 0; // bad key: stop
      }
    }
  }),
);
console.log(`spent ~$${spent.toFixed(2)}, ${failed} failed`);
process.exit(failed ? 1 : 0);
