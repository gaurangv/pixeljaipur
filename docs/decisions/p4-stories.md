# p4-stories decisions

Stream W8: tours, history slider, postcards (PLAN.md Phase 4 "Stories").

## Shape

- One System, `src/stories/index.ts` (`createStories(host)`), added by `main.ts` before `systems.init` (not via `register.ts`, because it needs camera access). main.ts passes a small `StoryHost`: `goTo`, `view`, `renderNow`, `canvas`, `openCardId`, `reducedMotion`, `painted`, `ui`. Pure logic lives in `src/stories/{tours,history,postcard}.ts` and is unit-tested; UI in `src/ui/{storiesBar,tourPlayer,historySlider,postcardView}.ts` + `stories.css`.
- Stories toolbar sits bottom centre (Tours menu, History, Postcard). Tour card and history panel open above it, one at a time (starting a tour closes the history slider and returns to today).
- No new meshes: draw calls are unchanged.

## Tours

- Data-driven: `data/tours.json` (stop: x/y, level, rot, time "HH:MM" IST, place id, title, 2-3 sentences). Text set with `textContent`. `validateTours` checks the file in tests (stops inside the walled boundary, 2-3 sentences, sane level/rot/time).
- Camera: level and rotation switch at the start of a move, the target eases with the existing `flyTo` (duration 0.7-2.6 s by distance). Reduced motion and shot=1 cut.
- Time scrubs with the move and always forward (a 20:30 -> 06:50 hop runs through the night). The day-cycle system follows the clock as usual.
- "A city gate" = Sanganeri Gate (end of Johari Bazaar; the walls landmark builds it). Chandpol/Suraj Pol are 1.5-2 km from the other stops.
- Deep link `?tour=<id>&stop=<n>`, n 1-based. The live app keeps `tour`/`stop` in the query while touring (replaceState), so the address bar is a shareable deep link. Keys: ← / → / Esc; autoplay holds each stop 9 s after the camera arrives.

## History slider

- `?year=` 1727..2026 (decimals allowed). Build years: walls, gates and City Palace 1727 (founding; the slider starts there), Jantar Mantar and Tripolia 1734, Govind Dev Ji 1735, Isarlat 1749, Hawa Mahal 1799. Tripolia's 1734 is the usual cited date and is approximate.
- Recolour: a shader patch (chained onto any hook already there, e.g. the weather's awning sway) on the shared city toon materials (merged walls' vertex-colour toon, the pooled instanced toon, per-colour toons; found by traversing the scene, again on chunk load). Pink is picked by hue (4..20 deg, saturation 0.22..0.74, measured in sRGB: the vertex/instance colours are linear, and in linear space terracotta's saturation jumps to 0.78), so awning reds, rani-pink cloth, skin, wood/cow browns and sandstone stay. Before 1876 it becomes a lime-white or ochre wash (large-scale noise picks which), scaled to keep each texel's shade. Materials are only patched once history is used, so default renders are untouched; at full wash the patch returns the original colour.
- The 1876 pink wash spreads from the City Palace: the wash front radius (+ a 12 m cell jitter, so it advances block by block) grows over slider years 1876.0 -> 1877.0. The live slider animates it over 2.5 s when you cross 1876; `?year=1876.5` is a deterministic half-washed city.
- Landmarks rise out of their plots over the 5 years before completion: a world y-scale premultiplied onto their instances in the city InstancePools (new hook `InstancePools.transformOwner(owner, m | null)`), no rebuild, no draw calls; zero scale also removes their shadows. City mode only (the legacy `?slice=slice1` keeps landmarks, recolour still works). Generic houses do not fade in: the slider starts at the founding and the plan says buildings "fade in or recolour", so houses recolour and landmarks appear.
- Disabled in painted mode (the painting has its own colours).

## Postcards

- "Postcard" renders a frame synchronously and draws the canvas into a 3:2 2D canvas (long side 900-1500 px): paper card, terracotta diamond border, cover-cropped pixel-sharp view, perforated stamp with a pixel Hawa Mahal and the year, indigo postmark ring (JAIPUR, day, year) with cancel lines, place name (open card, tour stop, else the nearest place within 400 m) with its Hindi name, a caption by hour/era, and the in-game IST date (the history year replaces the calendar year when the slider is in the past).
- Preview dialog with Download PNG (blob: link + `download` attribute, revoked after 10 s). `?postcard=1` with shot=1 opens the preview after the final frame for screenshots.

## Shared-file hooks

- `src/main.ts`: import; `goTo()` helper; create/add the stories system before `systems.init`; in shot mode `await chunks.loadAll(screenView())` before the final frame (a tour deep link moves the camera after the first load) and `await stories?.shotReady()`.
- `src/world/pools.ts`: `InstancePools.transformOwner` (+ per-pool saved originals, dropped on remove).
- `src/render/palette.ts`: section "Stories (p4-stories)".

## Checks

- Default `npm run shots`: draw calls and triangles identical to master; all mpp/level/card PNGs byte-identical. `desktop-ui`/`phone-ui`/`*-about` differ by the new toolbar (expected); `phone-default` differs by 45 px in the credits text band (deterministic within each build, not a scene change).
- `npx tsx scripts/storyshots.ts` writes `tests/shots/stories-*.png` (tour cards, 1750/1797/1880 at one view, the 1876.2 wash spreading at level -3, Hawa Mahal at 1750/1880, postcards); `--phone` for 390x844.
- On phones the toolbar sits 64 px up so the two-line map credits stay readable; the tour card can cover the lower view buttons while open.
