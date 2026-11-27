# Zoom-out look: how the reference isometric cities do it

Research, 2026-11-27. Prompted by: "ours is pixelated even when zoomed out completely."
Method: READMEs and write-ups where they exist, plus headless Chrome captures at 1280×800 (DPR 1 and 2): default view, wheel fully out, wheel fully in. For each map I measured canvas size against CSS size, which gives the render-target ratio. The screenshots are third-party art and stay out of the repo.

## The maps

| Map | Technique | Rendering | Resting view | Zoomed fully out | Zoomed fully in |
| --- | --- | --- | --- | --- | --- |
| [Isometric NYC](https://isometric.nyc/) (Andy Coenen) | AI-painted tiles (renders of Google 3D tiles, repainted by Nano Banana / Qwen-Image-Edit), 512 px quadrants | OpenSeadragon image pyramid | ~1 art px per screen px; dense detail | all 5 boroughs as a downsampled image | art enlarged **smoothly** (soft, painterly) |
| [Isometric Mumbai](https://isometricmumbai.com/) (flash1405) | AI-painted (FLUX.2 klein LoRA; three.js block render at 0.29 m/px as input); ~5 GB WebP | Leaflet, 512 px tiles (`/v12/z/x/y.webp`), shown at 1 tile px per CSS px; traffic canvas at device res | ~1:1, crisp | whole city as a downsampled image | slightly blocky enlargement |
| [Seoul Miniature](https://midagedev.github.io/seoul-miniature/) | Blender render from OSM, AI restyle, image pyramid z1/2/4/8 (0.5 → 0.0625 m/px) | WebGL2 canvas at **device res** (2560×1600 at DPR 2) | ~1:1, whole palace district crisp | the z1 image | **nearest-neighbour blocks**, pixel art only past native scale |
| [Isometric London](https://arikhanacademic-cpu.github.io/isometric-london/) (Ari Khan) | Open data, drawn in code (Canvas 2D), per-chunk LOD bitmaps | Canvas at **device res**, `image-rendering: pixelated` | 1 CSS px per art px. It still reads as pixel art: flat colours, hard edges, 1 px window dots | whole London zone 1–2 as a small diorama slab | blocks |
| [Isometric NYC in code](https://nyc.infinite.games/) (internetphysics) | Open data + lidar, live 3D, dither toggle | Canvas **427×267 for 1280×800 when zoomed in (3 CSS px per texel, like ours); 1280×800 when zoomed out (1 CSS px per texel)** | chunky close-up | crisp, several km² of city visible | chunky |
| [Iso Cincy](https://isocincy.com/) | Live 3D, 34k buildings, live traffic, day/night | Canvas at device res (2560×1600 at DPR 2) | smooth 3D, about the whole downtown in view | — | — |
| [Isometric Berlin](https://isometricberlin.com/) (Mert Peker) | Live 3D, official 3D buildings, live transit | Canvas at device res, with **dynamic resolution** (drops to about 0.7× while moving) | smooth 3D | — | — |
| **PixelJaipur (ours)** | Open data + hand-built landmarks, live three.js | Canvas at device res (2562×1602 at DPR 2), but the scene renders into an internal target of about 427×267 that the pixel pass upscales. That is **3 CSS px per texel at every level** (`src/render/zoomLevels.ts`, `cssPerTexel`) | 0.33 m texels, 3 px blocks | **level 0: 1 m texels in 3 px blocks, about 430 m across** | 0.11 m texels, 3 px blocks |

## What this shows

1. **Every reference rests at about 1 art pixel per screen pixel.** Big pixels appear only when you zoom *past* native scale, if at all. We are the only one that is chunky at every zoom.
2. **"Pixel-art look" doesn't mean big pixels.** Isometric London and NYC-in-code read as pixel art at 1 CSS px per texel. The look comes from flat palette colours, hard edges, 1 px outlines and dither, and we already have all of those.
3. **The closest match to us, NYC-in-code, already does the fix:** same chunky low-res target when zoomed in, full-resolution canvas when zoomed out. So the texel size on screen is a per-level setting, not a constant.
4. **Zoomed fully out, every reference shows the whole city (or a big part of it).** Ours shows about 430 m of a city about 3.5 km across.

## Options

### A. Live map zoom (recommended)
Make the CSS px per texel a per-level value instead of a constant. Zoomed-in levels keep 3 px blocks (today's look). Zoomed-out levels step down to 2 px, then 1 CSS px per texel, like NYC-in-code. Then add zoom-out levels until the whole walled city fits.
- Touches `src/render/zoomLevels.ts` (a `cssPerTexel` per level), the outline threshold and `setDitherCell` (both already follow the level), and the chunk radius in `src/world/chunks.ts`.
- **Cost:** at 1 CSS px the render target has 9× the texels of today's 3 px (1280×800 instead of 427×267). On DPR 2 we would stay at 1 CSS px, not 1 device px. Fill cost is the main risk on the laptop iGPU. If needed, add dynamic resolution while moving, like Berlin.
- **The whole-city view** loads all 157 chunks (35k buildings). That needs the PLAN's far-chunk LOD ("simple boxes with baked colour"): a merged box mesh per chunk, with no details, trees or people.
- Keeps everything live: traffic, the day cycle and cards.

### B. Baked overview pyramid
Render the whole city offline with our own pipeline (`npm run shots` style, 4 rotations) into a Leaflet- or OpenSeadragon-style pyramid, and switch to live 3D past a zoom threshold.
- It looks like the AI maps when zoomed out, and the overview can be baked at high quality.
- The overview is frozen (no traffic, no time of day unless baked per time), adds tens of MB of tiles, and needs a rebuild on every data change. Switching between the two needs a careful cross-fade.

### C. AI-painted overview
Follow isometric-mumbai (render, repaint with a LoRA, serve a pyramid). This would change the 2026-11-18 decision ("hand-built, not AI tiles"), and it needs a cloud GPU and a budget. It fits better as the PLAN's optional experiment for the city *outside* the walls.

## Recommendation
**A.** It's what the code-drawn references do, it builds on our level system, and it keeps the diorama alive. Steps: (1) a per-level texel size with 2 or 3 new zoom-out levels and a GPU fill-cost check (`npm run travel -- --gpu`); (2) far-chunk LOD boxes so the whole city fits; (3) tune the outline and dither at 1 px texels. B can still come later as a share-image or postcard export.
