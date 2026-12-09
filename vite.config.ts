import { defineConfig } from 'vitest/config';

/*
 * Base path: `/` by default (dev, Cloudflare branch previews at <branch>.pixeljaipur.pages.dev).
 * Production is served at https://pixelcities.in/jaipur/ through the pixelcities router Worker,
 * so the Cloudflare Pages production build sets BASE=/jaipur/ (docs/launch.md).
 */
// Cloudflare Pages sets CF_PAGES_BRANCH on every build: only the production branch uses BASE, so
// one shared variable list works and branch previews stay at their own root.
const preview = !!process.env.CF_PAGES_BRANCH && process.env.CF_PAGES_BRANCH !== 'master';
// The production build (Cloudflare Pages, master) is served at pixelcities.in/jaipur/ even if the
// dashboard's BASE variable doesn't reach the build (it didn't on the first deploy).
const production = process.env.CF_PAGES_BRANCH === 'master';
const base = preview ? '/' : (process.env.BASE ?? (production ? '/jaipur/' : '/'));
/*
 * Public URL for canonical / Open Graph tags in index.html (%VITE_SITE_URL%), and where a
 * production build opened straight on *.pages.dev sends the visitor (the guard in index.html).
 */
const site = process.env.SITE_URL ?? 'https://pixelcities.in/jaipur/';
process.env.VITE_SITE_URL = site.endsWith('/') ? site : site + '/';
process.env.VITE_BASE = base;

export default defineConfig({
  base,
  // Worktrees run side by side: PORT=5174 npm run dev (default 5173).
  server: { port: Number(process.env.PORT) || 5173, strictPort: true },
  test: { include: ['tests/**/*.test.ts'] },
});
