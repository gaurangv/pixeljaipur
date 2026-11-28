/** Test patches for the AI-paint spike: rot 0, SIZE x SIZE px at MPP m/px (about 340 m across). */
export const SIZE = 1024;
export const MPP = 0.33;

export interface Patch {
  id: string;
  label: string;
  /** Camera target, local metres (east, north). */
  x: number;
  y: number;
}

export const PATCHES: Patch[] = [
  { id: 'hawa', label: 'Hawa Mahal and Badi Chaupar', x: 0, y: 90 },
  { id: 'palace', label: 'City Palace and Jantar Mantar', x: -280, y: 330 },
  { id: 'gate', label: 'Sanganeri Gate, wall and houses', x: -192, y: -730 },
];
