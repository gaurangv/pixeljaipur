import type { LandmarkPlacement } from '../landmarks/registry';
import type { Place } from '../ui/places';

/*
 * Beyond the walls (Phase 4, p4-hills): the Aravalli ridge with Nahargarh Fort and Man Sagar
 * with Jal Mahal, north of the walled city. One small file written by scripts/fetch_hills.py
 * (~65 KB, ~20 KB gzipped, so it ships with the initial download): a low-poly heightmap, the
 * lake outline, landmark placements and info-card places that live outside the walled slice.
 */

export interface HillsLake {
  /** Outer ring (data coords: x east, y north, metres). */
  rings: [number, number][][];
  /** Water surface height (three.js y, metres). */
  level: number;
  /** Lake bed height (metres above the plain; the grid stores it as decimetres). */
  bed: number;
  name: string;
  id: string;
}

export interface HillsData {
  attribution: string[];
  /** Heightmap box (x0, y0, x1, y1), data coords. */
  box: [number, number, number, number];
  /** Grid spacing, metres. */
  cell: number;
  nx: number;
  ny: number;
  /** Decimetres above the plain, row-major from the south-west corner; -1 = no ground (the city's own slab). */
  h: number[];
  lake: HillsLake;
  landmarks: LandmarkPlacement[];
  places: Place[];
}

const files = import.meta.glob('../../data/hills/hills.json', { import: 'default', eager: true });

/** The hills data, or null when the file isn't there (a fresh checkout before the data step). */
export const hillsData = (Object.values(files)[0] ?? null) as HillsData | null;
