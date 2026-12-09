# Launch (Phase 4)

What's ready in the repo, and the steps only you can do (accounts, money, posting).

## Ready in the repo

| Item | Where |
| --- | --- |
| Open Graph / Twitter card, canonical URL, description | `index.html` (`%VITE_SITE_URL%` comes from `SITE_URL`, default `https://pixelcities.in/jaipur/`) |
| 1200×630 social image (52 KB) | `public/og.png`, rebuilt with `npm run og` |
| About panel (credits, sources, how it's built) | `src/ui/about.ts`, the "i" button under the zoom/rotate buttons |
| Asset licences, enforced by a test | `public/assets/LICENSES.md`, `tests/licenses.test.ts` |
| Touch controls, reduced motion, 44 px targets, visible focus | `src/ui/controls.ts`, `src/ui/a11y.ts`, `src/ui/launch.css` |
| Cloudflare Pages config | `public/_headers` (immutable caching for `/assets/*`), `wrangler.toml` |
| 30 s dusk video | `npm run video` -> `tests/video/dusk.mp4` (git-ignored) |

## Hosting: pixelcities.in/<city>

The site is **https://pixelcities.in/jaipur/**. Each city gets its own folder (`/mumbai`, `/delhi` later).

```
pixelcities.in/*  ->  Worker "pixelcities" (repo gaurangv/pixelcities)
                        /jaipur       -> 301 /jaipur/
                        /jaipur/*     -> proxied to pixeljaipur.pages.dev/* (prefix stripped)
                        anything else -> the hub page (the Worker's own static assets)
www.pixelcities.in -> 301 -> pixelcities.in
```

- **Jaipur** is the Cloudflare Pages project `pixeljaipur`, connected by Git to `gaurangv/pixeljaipur`.
  - Production (`master`) builds with `BASE=/jaipur/` and `SITE_URL=https://pixelcities.in/jaipur/`.
  - Other branches ignore `BASE` (`CF_PAGES_BRANCH` check in `vite.config.ts`), so every branch works at `https://<branch>.pixeljaipur.pages.dev/`.
  - The Worker strips `/jaipur`, so `_headers` still matches `/assets/*`.
  - If someone opens the production build straight on `pixeljaipur.pages.dev`, the guard in `index.html` sends them to `SITE_URL`.
- **The hub** (landing page + router) is a Worker with static assets in `gaurangv/pixelcities`. Adding a city: a new Pages project built with `BASE=/<city>/`, one line in the Worker's `CITIES` map, one card on the hub page.
- **GitHub Pages** only serves a redirect now (`public-redirect/`). Old `gaurangv.github.io/pixeljaipur/#z/x/y/rot` links land on the same view. The workflow still runs the tests and the production build as CI.
- Cloudflare limits: 20,000 files and 25 MiB per file. The build has about 3,900 files, and the largest is about 1.1 MB.
- Why Cloudflare over GitHub Pages: GitHub Pages fixes `max-age=600` on every file, so returning visitors re-check thousands of chunk and painted cells every 10 minutes. It also has a soft 100 GB/month bandwidth cap. Cloudflare honours `_headers` (1-year immutable assets), has no bandwidth cap, and gives a preview URL per branch.

## Your steps

### 1. Move DNS to Cloudflare (the domain stays registered at Hostinger)

1. Create a free Cloudflare account. Click **Add a domain**, enter `pixelcities.in`, and pick the **Free** plan. Cloudflare shows two nameservers (for example `xxx.ns.cloudflare.com`).
2. Go to **Hostinger** -> Domains -> pixelcities.in -> **DNS / Nameservers** -> **Change nameservers** and paste in Cloudflare's two. If DNSSEC is on at Hostinger, turn it off first.
3. Wait for Cloudflare's "your domain is active" email (minutes to a few hours). Check with `nslookup -type=ns pixelcities.in`.
4. In Cloudflare go to **SSL/TLS** -> set **Full (strict)**. Then **SSL/TLS -> Edge Certificates** -> turn on **Always Use HTTPS**.

### 2. Connect the Jaipur Pages project

1. Go to **Workers & Pages** -> **Create** -> **Pages** -> **Connect to Git**. Authorise GitHub as **gaurangv** and pick `gaurangv/pixeljaipur`.
2. Project name: `pixeljaipur`. Framework preset: **None**. Build command: `npm run build`. Output directory: `dist`. Production branch: `master`.
3. Environment variables (one shared list is fine): `NODE_VERSION=24`, `BASE=/jaipur/`, `SITE_URL=https://pixelcities.in/jaipur/`. Only `master` builds use `BASE` (`vite.config.ts` checks `CF_PAGES_BRANCH`), so branch previews still build at the root.
4. Save and deploy. The first build takes about 3 minutes; the map data and the painting are committed, so Python isn't needed.

### 3. Deploy the hub Worker

1. In this terminal, run `! npx wrangler login` once.
2. `cd ../pixelcities && npx wrangler deploy`. Its `wrangler.toml` attaches the custom domains `pixelcities.in` and `www.pixelcities.in` (Cloudflare creates the DNS records).
3. Check:
   - `https://pixelcities.in/` shows the hub.
   - `https://pixelcities.in/jaipur/#3/25/147/0` opens on Hawa Mahal.
   - `https://gaurangv.github.io/pixeljaipur/#3/25/147/0` lands on the same view.

### 4. Social preview check

After the deploy, paste the URL into https://www.opengraph.xyz/ (or the X / LinkedIn post composer) and check that the card shows `og.png`. If you change the view or the title, run `npm run og` and commit `public/og.png`.

### 5. The dusk video

`npm run video` renders 30 s at 30 fps on the real GPU (about 2–3 minutes) to `tests/video/dusk.mp4` (H.264, about 7 MB; the folder is git-ignored). Upload that file to X, Instagram, Mastodon or LinkedIn. Suggested post:

> PixelJaipur: Jaipur's walled Pink City as a living pixel diorama. The sun sets over Badi Chaupar, the bazaar lamps come on one by one, and autos, rickshaws and cows keep moving. Built with three.js and OpenStreetMap. Pan around: https://pixelcities.in/jaipur

Tags: #pixelart #isometric #threejs #Jaipur #OpenStreetMap

## isometriccities.com submission

isometriccities.com lists isometric city maps. Send this through their submission form or email.

- **Link:** https://pixelcities.in/jaipur/
- **City:** Jaipur, Rajasthan, India (the walled Pink City)
- **Creator:** `<your name as you want it credited>` (GitHub: gaurangv)
- **Short description (about 50 words):**
  PixelJaipur is a living isometric pixel diorama of Jaipur's walled Pink City. Hawa Mahal, the City Palace, Jantar Mantar, the temples, all eight gates and over 5 km of city wall are hand-built, and the whole 1727 grid is streamed from OpenStreetMap. A real Jaipur sun, traffic, crowds and bazaar sounds run in your browser. An AI-painted map mode is included.
- **One-liner:** Jaipur's Pink City as a living pixel diorama: real sun, traffic and bazaar sounds, built from OpenStreetMap.
- **Tech:** three.js, WebGL, orthographic 2:1 dimetric camera, low-res render target with nearest-neighbour upscale.
- **Screenshot:** `public/og.png` (1200×630), or a fresh `npm run shots` frame without the title plate.

### Offer: a Hawa Mahal floating island

For their "Landmarks in pixels" set:

> We'd be glad to contribute a Hawa Mahal floating island: the five-storey screen with its 953 jharokha windows, built from the same modules as in PixelJaipur, cut out on a sandstone base with the street and a few pigeons. We can deliver it as a transparent PNG at your tile size (and an animated version with the pigeons taking off), in our palette or adjusted to yours. Credit line: "Hawa Mahal by PixelJaipur (pixelcities.in/jaipur)".

How to make it later: a `?island=hawaMahal` mode (landmark only on a cropped base, transparent backdrop) plus `npm run shots -- --q "island=hawaMahal"`. This isn't built yet; it's about a day of work once they say yes.

## Checklist before you announce

- [x] Domain bought (pixelcities.in, Hostinger)
- [ ] Nameservers moved to Cloudflare, Pages project connected (Production `BASE`/`SITE_URL` set), hub Worker deployed
- [ ] Social card checked
- [ ] Sounds: merge `sound-assets` after the audition, then turn its LICENSES.md "Pending" line into per-file lines (the About panel switches its sound credit to ElevenLabs by itself)
- [ ] Video recorded and posted
- [ ] isometriccities.com submission sent, with the island offer
