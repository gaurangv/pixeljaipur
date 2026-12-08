import type { LandmarkDef } from './registry';

/*
 * The ONE shared landmark list. Each Phase 3 landmark stream adds exactly one import line
 * in its own block and one entry in its own slot below; nothing else.
 */
import { hawaMahal } from './hawaMahal';

// --- p3-walls imports ---
import { walls } from './walls';

// --- p3-palace imports ---
import { cityPalace } from './cityPalace';

// --- p3-jantar imports ---
import { jantarMantar } from './jantarMantar';

// --- p3-temples imports ---
import { govindDevJi } from './govindDevJi';
import { isarlat } from './isarlat';
import { tripolia } from './tripolia';

// --- p4-hills imports ---
import { hillWalls } from './hillWalls';
import { jalMahal } from './jalMahal';
import { nahargarh } from './nahargarh';

export const LANDMARKS: LandmarkDef[] = [
  hawaMahal,

  // --- p3-walls landmarks ---
  walls,

  // --- p3-palace landmarks ---
  cityPalace,

  // --- p3-jantar landmarks ---
  jantarMantar,

  // --- p3-temples landmarks ---
  govindDevJi,
  isarlat,
  tripolia,
];

/**
 * p4-hills: landmarks beyond the walls (Nahargarh, its walls on the ridge, Jal Mahal). Their
 * placements come from data/hills/hills.json (scripts/fetch_hills.py), not the walled slice,
 * so they are a list of their own; main.ts builds them with the hills placements in city mode.
 */
export const HILL_LANDMARKS: LandmarkDef[] = [nahargarh as LandmarkDef, hillWalls as LandmarkDef, jalMahal];
