# Launch (Phase 4)

What's ready in the repo, and the steps only you can do (accounts, money, posting).

## Ready in the repo

| Item | Where |
| --- | --- |
| Open Graph / Twitter card, canonical URL, description | `index.html` (`%VITE_SITE_URL%` comes from `SITE_URL`, default the GitHub Pages URL) |
| 1200×630 social image (52 KB) | `public/og.png`, rebuilt with `npm run og` |
| About panel (credits, sources, how it's built) | `src/ui/about.ts`, the "i" button under the zoom/rotate buttons |
| Asset licences, enforced by a test | `public/assets/LICENSES.md`, `tests/licenses.test.ts` |
| Touch controls, reduced motion, 44 px targets, visible focus | `src/ui/controls.ts`, `src/ui/a11y.ts`, `src/ui/launch.css` |
| Cloudflare Pages config | `public/_headers`, `public/_redirects`, `wrangler.toml` |
| 30 s dusk video | `npm run video` -> `tests/video/dusk.mp4` (git-ignored) |

## Builds: GitHub Pages and a custom domain

- `npm run build` builds for the site root `/` (Cloudflare Pages, `*.pages.dev`, a custom domain).
- `PAGES=1 npm run build` builds for `https://gaurangv.github.io/pixeljaipur/` (the GitHub workflow does this).
- `BASE=/somewhere/` overrides the base path; `SITE_URL=https://pixeljaipur.com/` sets the canonical and Open Graph URLs.
- `public/_redirects` sends old `/pixeljaipur/...` links to `/...` on the custom domain. The `#z/x/y/rot` view survives the redirect.
- Cloudflare limits: 20,000 files and 25 MiB per file. The build has about 1,150 files, and the largest is about 1.1 MB.

## Your steps

### 1. Buy the domain (about $10/year)

1. In the Cloudflare dashboard, go to **Domain Registration > Register Domains** and search for `pixeljaipur.com`. Cloudflare sells at cost, and DNS is set up for you. Other choices: `pixeljaipur.in`, `pinkcity.pixel`.
2. Turn on auto-renew and WHOIS privacy (both free there).

### 2. Connect Cloudflare Pages (free)

1. Go to **Workers & Pages > Create > Pages > Connect to Git**, authorise GitHub as **gaurangv**, and pick `gaurangv/pixeljaipur`.
2. Build settings:
   - Framework preset: **None**
   - Build command: `npm run build`
   - Build output directory: `dist`
   - Root directory: (empty)
   - Environment variables (Production **and** Preview): `NODE_VERSION` = `24`; `SITE_URL` = `https://pixeljaipur.com/` (Production only; Preview can leave it unset).
3. Production branch: `master`. **Preview deployments: All non-production branches.** Every pushed branch then gets its own URL, `https://<branch>.pixeljaipur.pages.dev`, and every PR gets a comment with its preview link.
4. Save and deploy. The first build takes about 2 minutes (`npm ci` plus the build; the map data is committed, so Python isn't needed).
5. Open `https://pixeljaipur.pages.dev/` and check that the city loads, `?painted=1` works, and an info card fetches its Wikipedia text.

(Without Git: run `npm run build && npx wrangler pages deploy` once you're logged in with `npx wrangler login`. `wrangler.toml` already names the project and `dist`.)

### 3. Custom domain

1. In the Pages project, go to **Custom domains > Set up a domain** and add `pixeljaipur.com`, then `www.pixeljaipur.com`. Cloudflare adds the DNS records because the domain is on Cloudflare.
2. Redirect `www` to the apex: **Rules > Redirect Rules > "Redirect from WWW to root"** template (301).
3. Check: `https://pixeljaipur.com/#3/25/147/0` opens on Hawa Mahal, and `https://pixeljaipur.com/pixeljaipur/` redirects to `/`.

### 4. Keep or retire GitHub Pages

- Keep it as a mirror: nothing to do. Its canonical tag points at the GitHub URL until you set `SITE_URL` in `.github/workflows/pages.yml` (`env: SITE_URL: https://pixeljaipur.com/`). Do that once the domain is live, so search engines treat the domain as the main copy.
- Or retire it: disable the workflow and add a one-line `index.html` redirect on the `gh-pages` side. Old links would break without the redirect, so keeping the mirror is simpler.

### 5. Social preview check

After the deploy, paste the URL into https://www.opengraph.xyz/ (or the X / LinkedIn post composer) and check that the card shows `og.png`. If you change the view or the title, run `npm run og` and commit `public/og.png`.

### 6. The dusk video

`npm run video` renders 30 s at 30 fps on the real GPU (about 2–3 minutes) to `tests/video/dusk.mp4` (H.264, about 15–25 MB, so it's git-ignored; don't commit it). Upload that file to X, Instagram, Mastodon or LinkedIn. Suggested post:

> PixelJaipur: Jaipur's walled Pink City as a living pixel diorama. The sun sets over Badi Chaupar, the bazaar lamps come on one by one, and autos, rickshaws and cows keep moving. Built with three.js and OpenStreetMap. Pan around: https://pixeljaipur.com

Tags: #pixelart #isometric #threejs #Jaipur #OpenStreetMap

## isometriccities.com submission

isometriccities.com lists isometric city maps. Send this through their submission form or email.

- **Link:** https://pixeljaipur.com (until the domain is live: https://gaurangv.github.io/pixeljaipur/)
- **City:** Jaipur, Rajasthan, India (the walled Pink City)
- **Creator:** `<your name as you want it credited>` (GitHub: gaurangv)
- **Short description (about 50 words):**
  PixelJaipur is a living isometric pixel diorama of Jaipur's walled Pink City. Hawa Mahal, the City Palace, Jantar Mantar, the temples, all eight gates and over 5 km of city wall are hand-built, and the whole 1727 grid is streamed from OpenStreetMap. A real Jaipur sun, traffic, crowds and bazaar sounds run in your browser. An AI-painted map mode is included.
- **One-liner:** Jaipur's Pink City as a living pixel diorama: real sun, traffic and bazaar sounds, built from OpenStreetMap.
- **Tech:** three.js, WebGL, orthographic 2:1 dimetric camera, low-res render target with nearest-neighbour upscale.
- **Screenshot:** `public/og.png` (1200×630), or a fresh `npm run shots` frame without the title plate.

### Offer: a Hawa Mahal floating island

For their "Landmarks in pixels" set:

> We'd be glad to contribute a Hawa Mahal floating island: the five-storey screen with its 953 jharokha windows, built from the same modules as in PixelJaipur, cut out on a sandstone base with the street and a few pigeons. We can deliver it as a transparent PNG at your tile size (and an animated version with the pigeons taking off), in our palette or adjusted to yours. Credit line: "Hawa Mahal by PixelJaipur (pixeljaipur.com)".

How to make it later: a `?island=hawaMahal` mode (landmark only on a cropped base, transparent backdrop) plus `npm run shots -- --q "island=hawaMahal"`. This isn't built yet; it's about a day of work once they say yes.

## Checklist before you announce

- [ ] Domain bought, Cloudflare Pages connected, preview deploys on
- [ ] `SITE_URL` set in Cloudflare Production (and in the Pages workflow if you keep the mirror)
- [ ] Social card checked
- [ ] Sounds: merge `sound-assets` after the audition, then turn its LICENSES.md "Pending" line into per-file lines (the About panel switches its sound credit to ElevenLabs by itself)
- [ ] Video recorded and posted
- [ ] isometriccities.com submission sent, with the island offer
