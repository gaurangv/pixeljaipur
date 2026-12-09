/**
 * Painted sprite cells the painter drew facing the wrong way (checked by eye on 2026-12-08 against
 * the heading arrow: the front shows where the back should be). Almost all are headings driving
 * AWAY from the rot-0 camera (north / north-west), where FLUX.2 paints the familiar front view.
 *
 * `headingTable` treats these cells as missing, so a vehicle at such a heading shows the nearest
 * correct cell instead (at most ~45 degrees off, never reversed). After a repaint of a cell, delete
 * its entry. Repaint list: docs/decisions/feedback-1208.md.
 */
const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const ERICK = range(4, 7);

export const REVERSED_CELLS: Readonly<Record<string, readonly number[]>> = {
  'auto-0': range(4, 7),
  'eRickshaw-0a': ERICK,
  'eRickshaw-0b': ERICK,
  'eRickshaw-1a': ERICK,
  'eRickshaw-1b': ERICK,
  'eRickshaw-2a': ERICK,
  'eRickshaw-2b': ERICK,
  'scooter-0': [4, 5],
  'scooter-1': [4],
  'scooter-2': [4],
  'scooter-3': [4, 5],
  'scooter-4': [4, 5],
  'bus-0': range(7, 16),
  'cow-0': [6],
  'cow-2': [6],
};
