import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/** Every shipped asset needs a line in public/assets/LICENSES.md (p4-launch audit). */
const root = join(__dirname, '..');
const md = readFileSync(join(root, 'public/assets/LICENSES.md'), 'utf8');
/** Back-ticked paths in LICENSES.md, as regexes (`*` = one path segment). */
const patterns = [...md.matchAll(/`([^`\s]+\/[^`\s]+)`/g)].map(
  (m) => new RegExp('^' + m[1].replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*') + '$'),
);

function walk(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(relative(root, p).replace(/\\/g, '/'));
  }
  return out;
}

/** Hosting config and the licence file itself are not assets. */
const notAssets = new Set(['public/assets/LICENSES.md', 'public/_headers', 'public/_redirects']);

describe('LICENSES.md', () => {
  it('has a line for every file in public/', () => {
    const missing = walk(join(root, 'public')).filter((f) => !notAssets.has(f) && !patterns.some((r) => r.test(f)));
    expect(missing).toEqual([]);
  });

  it('has a line for every bundled data file', () => {
    const shipped = [
      ...walk(join(root, 'data/build')),
      ...walk(join(root, 'data/paint-pyramid')),
      ...walk(join(root, 'data/paint-sprites')),
      ...walk(join(root, 'data/boundary')),
      'data/landmarks.curated.json',
      'data/places.curated.json',
      'data/sound_zones.json',
    ];
    const missing = shipped.filter((f) => !patterns.some((r) => r.test(f)));
    expect(missing).toEqual([]);
  });
});
