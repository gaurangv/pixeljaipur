/**
 * Audition page for generated audio: every clip from public/assets/audio/generated.json with its
 * prompt, loops set to loop (listen for the seam), takes side by side. Writes <out>/index.html
 * and copies the clips next to it. Usage: npx tsx scripts/sound/audition.ts <out-dir>
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { MUSIC, SFX } from './prompts';

const out = resolve(process.argv[2] ?? 'data/sound-audition');
mkdirSync(out, { recursive: true });
const dir = resolve('public/assets/audio');
const prov: Record<string, { generated?: string; model?: string }> = existsSync(resolve(dir, 'generated.json'))
  ? JSON.parse(readFileSync(resolve(dir, 'generated.json'), 'utf8'))
  : {};

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const groups = [
  ...SFX.map((s) => ({ name: s.name, prompt: s.prompt, loop: s.loop, files: s.loop ? [`${s.name}.mp3`] : Array.from({ length: s.takes }, (_, i) => `${s.name}-${i + 1}.mp3`), meta: `${s.loop ? 'loop' : `${s.takes} takes`} · ${s.duration} s` })),
  ...MUSIC.map((m) => ({ name: m.name, prompt: m.prompt, loop: true, files: [`${m.name}.mp3`], meta: `music · ${m.lengthMs / 1000} s` })),
]
  .map((g) => ({ ...g, files: g.files.filter((f) => existsSync(resolve(dir, f))) }))
  .filter((g) => g.files.length);

for (const g of groups) for (const f of g.files) copyFileSync(resolve(dir, f), resolve(out, f));

const rows = groups
  .map(
    (g) => `<article id="${g.name}">
  <header><h2>${esc(g.name)}</h2><span class="meta">${esc(g.meta)}${prov[g.files[0]]?.model ? ` · ${esc(prov[g.files[0]].model!)}` : ''}</span></header>
  <p class="prompt">${esc(g.prompt)}</p>
  <div class="takes">${g.files
    .map((f, i) => `<figure><figcaption>${g.files.length > 1 ? `take ${i + 1}` : g.loop ? 'looping: listen for the seam' : 'clip'}</figcaption><audio controls preload="none" src="${f}"${g.loop ? ' loop' : ''}></audio></figure>`)
    .join('')}</div>
</article>`,
  )
  .join('\n');

writeFileSync(
  resolve(out, 'index.html'),
  `<title>PixelJaipur Sound Audition</title>
<meta name="claude:viewport-fit-sides" content="cover">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600&family=JetBrains+Mono:wght@400&family=Space+Grotesk:wght@500;700&display=swap">
<style>
/* Layout: one column of clip cards, prompt under the name, takes in a wrapping row. */
:root { --bg: #f4f1f2; --panel: #ffffff; --fg: #2a1f24; --muted: #74656b; --line: #e3d9dc; --accent: #b9566a;
  --display: "Space Grotesk", system-ui, sans-serif; --body: "Inter", system-ui, sans-serif; --mono: "JetBrains Mono", ui-monospace, monospace; }
@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) { --bg: #1a1517; --panel: #241d20; --fg: #efe6e9; --muted: #a8979d; --line: #3a2f33; --accent: #e2879a; color-scheme: dark } }
:root[data-theme="dark"] { --bg: #1a1517; --panel: #241d20; --fg: #efe6e9; --muted: #a8979d; --line: #3a2f33; --accent: #e2879a; color-scheme: dark }
body { background: var(--bg); color: var(--fg); font-family: var(--body); line-height: 1.5; }
main { max-width: 920px; margin: 0 auto; padding-block: 28px 56px; padding-left: max(16px, env(safe-area-inset-left, 0px)); padding-right: max(16px, env(safe-area-inset-right, 0px)); display: grid; gap: 14px; }
h1 { font-family: var(--display); font-weight: 700; font-size: clamp(1.5rem, 3vw, 2rem); margin: 0; text-wrap: balance; }
.lede { color: var(--muted); margin: 4px 0 10px; max-width: 65ch; }
article { background: var(--panel); border: 1px solid var(--line); border-radius: 8px; padding: 14px 16px; display: grid; gap: 8px; min-width: 0; }
article header { display: flex; flex-wrap: wrap; gap: 4px 14px; align-items: baseline; }
h2 { font-family: var(--display); font-weight: 500; font-size: 1.1rem; margin: 0; }
.meta { font: 0.78rem var(--mono); color: var(--muted); }
.prompt { margin: 0; color: var(--muted); font-size: 0.9rem; max-width: 75ch; }
.takes { display: flex; flex-wrap: wrap; gap: 10px 16px; }
figure { margin: 0; display: grid; gap: 4px; min-width: 0; }
figcaption { font-size: 0.75rem; letter-spacing: 0.05em; text-transform: uppercase; color: var(--muted); }
audio { width: min(280px, 100%); accent-color: var(--accent); }
</style>
<main>
  <h1>PixelJaipur sound audition</h1>
  <p class="lede">Generated clips for the walled-city soundscape, before they go into the map. Note which ones sound wrong for Jaipur, loop with an audible seam, or carry stray music, and they get regenerated.</p>
  ${rows}
</main>
`,
);
console.log(`audition: ${groups.length} groups, ${groups.reduce((a, g) => a + g.files.length, 0)} clips -> ${resolve(out, 'index.html')}`);
