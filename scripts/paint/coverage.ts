/**
 * Painted city: which grid tiles get painted. Tiles that are mostly empty backdrop make FLUX.2
 * invent scenery (pilot edge test, 2026-12-06), so tiles whose share of scene pixels (from the
 * coverage mask, recorded by export_controls.ts) is below MIN_COVERAGE are not painted. Their
 * slivers of city fall in a neighbour's overlap or show the normal 3D render.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

export const MIN_COVERAGE = 0.15;
export const COVERAGE_FILE = resolve('data/paint/city/controls/coverage.json');

export function readCoverage(): Record<string, number> {
  return existsSync(COVERAGE_FILE) ? JSON.parse(readFileSync(COVERAGE_FILE, 'utf8')) : {};
}

export function writeCoverage(update: Record<string, number>): void {
  writeFileSync(COVERAGE_FILE, JSON.stringify({ ...readCoverage(), ...update }, null, 1));
}

/** True when a tile should be painted (unknown coverage counts as painted). */
export function paintable(id: string, cov: Record<string, number> = readCoverage()): boolean {
  return (cov[id] ?? 1) >= MIN_COVERAGE;
}
