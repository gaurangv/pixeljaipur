import { defineConfig } from 'vitest/config';

/*
 * Base path: GitHub Pages serves the site from /pixeljaipur/ (the Pages workflow sets PAGES=1).
 * Anywhere else (dev, Cloudflare Pages on a custom domain or *.pages.dev) it is the root `/`.
 * BASE=/sub/ overrides both.
 */
const base = process.env.BASE ?? (process.env.PAGES ? '/pixeljaipur/' : '/');
/*
 * Public URL for canonical / Open Graph tags in index.html (%VITE_SITE_URL%). Defaults to the
 * GitHub Pages URL; a custom-domain deploy sets SITE_URL=https://pixeljaipur.com/ (docs/launch.md).
 */
const site = process.env.SITE_URL ?? 'https://gaurangv.github.io/pixeljaipur/';
process.env.VITE_SITE_URL = site.endsWith('/') ? site : site + '/';

export default defineConfig({
  base,
  // Worktrees run side by side: PORT=5174 npm run dev (default 5173).
  server: { port: Number(process.env.PORT) || 5173, strictPort: true },
  test: { include: ['tests/**/*.test.ts'] },
});
