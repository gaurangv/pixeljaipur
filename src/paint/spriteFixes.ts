/**
 * Painted sprite cells the painter drew facing the wrong way (checked by eye on 2026-12-08 against
 * the heading arrow: the front shows where the back should be). Almost all are headings driving
 * AWAY from the rot-0 camera (north / north-west), where FLUX.2 paints the familiar front view.
 *
 * `headingTable` treats these cells as missing, so a vehicle at such a heading shows the nearest
 * correct cell instead (at most ~45 degrees off, never reversed). After a repaint of a cell, delete
 * its entry. Repaint list: docs/decisions/feedback-1208.md.
 */
const PERSON_AWAY = [1, 2, 3]; // 76.5, 121.5, 166.5 deg: walking away, painted from the front

/*
 * 2026-12-09: the 48 backwards vehicle cells were repainted with a "seen from behind" prompt and
 * now face the right way. Left here: the cows' k6, which came back as boxes (not a cow), and the
 * people walking away, painted from the front (repaint with the rear-view prompt to fix).
 */
export const REVERSED_CELLS: Readonly<Record<string, readonly number[]>> = {
  'cow-0': [6],
  'cow-2': [6],
  ...Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`person-${i}`, PERSON_AWAY])),
};
