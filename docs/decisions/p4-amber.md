# p4-amber: Amber Fort and Maota Lake island

Stream W7. A separate floating-island scene, `?scene=amber`, reached from the city by a jeep ride
along a simplified Amer Road.

## Decisions

- **Separate scene, same app.** `?scene=amber` reuses main.ts's renderer, pixel pass, camera,
  controls, info cards and the day-cycle system; it skips the city (no chunks, no traffic, sound or
  weather systems). The island code (`src/amber/scene.ts` and what it imports) is a dynamic
  `import()`, so the city's initial download only gains the tiny params / places / button modules.
- **Hash for the way back.** The island never reads or rewrites the `#z/x/y/rot` hash. The city's
  "Ride to Amber" button puts the current city view in the hash; "← Pink City" drops `scene`/`ride`
  and keeps the hash, so the city opens where it was left.
- **Ride.** `ride=play` (set by the button) animates a 9 s ride (ease in/out) at level 3 with the
  camera leading the jeep by 14 m, then sets level 0 and eases (1.4 s) to the island view and
  removes `ride` from the URL. Skip button and Escape jump to the end. Reduced motion: the button
  links straight to the island (instant cut), and `ride=play` is ignored. `ride=0..1` freezes the
  ride (screenshots); shot mode never animates.
- **Layout is a diorama, not a survey.** Proportions compressed ~2x so the whole island fits one
  view at level 0. The lake lies south of the palace and the ridge north so the default rot-0 view
  (looking north-west) shows lake, fort and ridge stacked up the screen. Jaigarh sits on a summit at
  the north-west corner.
- **Ground = one vertex-coloured mesh** on a 3 m grid, **terraced in 2 m contour layers** (flat cells,
  rock risers, earth strata sides, palette colours baked per vertex). Smooth slopes were tried first:
  any back-slope steeper than ~12° sits at a grazing angle from the far rotations and the depth
  outline (threshold 3·mpp) fills it solid black. Flat-or-vertical ground has no such case and reads
  as a contour-cut diorama. Inverted 8-sided cones under it are the hanging rock.
  The terrain is levelled under the road and capped under the palace terraces.
- **Water is unlit** (`MeshBasicMaterial`), recoloured per sun preset from palette
  `amberWater*` / `amberRipple*` (water mirrors the sky; toon lighting would darken it twice).
  Fort windows get unlit glow panes, shown when the sun is below -1°.
- **Hero-scale jeep** (1.6x): at the ride zoom a true-size jeep is a dozen texels and doesn't read.
  It keeps left (1.8 m off the centre line). One merged vertex-coloured geometry, one draw call.
- **Draw calls:** ~27 for the island at level 0 (budget 80): ground, strip, water, ripples, glow,
  jeep, and one pooled InstancedMesh per shared geometry (box, cylinder, cone, hemisphere, finial,
  arch, blob), plus shadow passes.

## Hooks in shared files

- `src/main.ts` (all marked `p4-amber`): parse `scene`; island default view/level; ignore the hash
  in island mode (no read, no write, no hashchange); `places` = island places; systems filtered to
  `daycycle`; no painted mode / search / minimap / painted toggle on the island; `startAmberScene()`
  (dynamic import, lends target / addStatic / setBounds / setLevel / flyTo); "Ride to Amber" button
  in the city launch UI.
- `src/render/palette.ts`: new section "Amber (p4-amber)".

## DECISIONS line (for the coordinator)

| 2026-12-07 | Amber Fort + Maota Lake is a separate floating-island scene (`?scene=amber`, lazy-loaded), reached by a skippable jeep ride along a simplified Amer Road; the city hash rides along so Back returns to the same view |
