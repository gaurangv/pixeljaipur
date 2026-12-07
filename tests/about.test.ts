import { describe, expect, it } from 'vitest';
import { credits } from '../src/ui/about';

describe('About credits', () => {
  const text = credits()
    .map((c) => c.what + ' ' + c.parts.map((p) => (typeof p === 'string' ? p : `${p.text} <${p.href}>`)).join(''))
    .join('\n');
  it('credits every data source the licences need', () => {
    for (const s of ['OpenStreetMap', 'ODbL', 'Overture', 'Google Open Buildings', 'Microsoft', 'Wikipedia', 'CC BY-SA', 'FLUX.2', 'fal.ai', 'three.js', 'SunCalc', 'MIT']) {
      expect(text).toContain(s);
    }
  });
  it('links over https only', () => {
    for (const c of credits()) for (const p of c.parts) if (typeof p !== 'string') expect(p.href).toMatch(/^https:\/\//);
  });
});
