import type { Group, Vector3 } from 'three';
import type { System } from '../core/systems';
import type { PaletteKey } from '../render/palette';
import { blendHex, effectiveAltitude, PRESET_KEYS, PRESETS, presetWeights, sunPosition, type PresetKey } from '../sky/sunModel';
import { buildIsland } from './island';
import { createJeep } from './jeep';
import { AMBER_VIEW, cityUrl, type SceneParams } from './params';
import { RIDE_MS, rideFrame, SETTLE_MS } from './ride';
import { STRIP } from './strip';
import { AmberUi } from './ui';

/*
 * The Amber island scene (p4-amber), lazy-loaded by main.ts for `?scene=amber`. main.ts keeps
 * its camera, controls, pixel pass, day cycle and info cards; this module builds the island
 * into the scene and returns a System that runs the jeep ride, recolours Maota Lake by the
 * time of day and lights the fort at night.
 */

/** What main.ts lends the island (its camera state and a few helpers). */
export interface AmberHost {
  /** The live camera target (three.js coords: x east, -z north). */
  target: Vector3;
  overlay: HTMLElement;
  shot: boolean;
  reducedMotion: boolean;
  seed: number;
  addStatic(o: Group): void;
  setBounds(b: { x0: number; y0: number; x1: number; y1: number }): void;
  /** Switch the detail zoom level (no-op in fixed screenshot mode). */
  setLevel(level: number): void;
  flyTo(x: number, y: number, ms: number): void;
  invalidate(): void;
}

const WATER: Record<PresetKey, PaletteKey> = { noon: 'amberWaterNoon', golden: 'amberWaterGolden', dusk: 'amberWaterDusk', night: 'amberWaterNight' };
const RIPPLE: Record<PresetKey, PaletteKey> = { noon: 'amberRippleNoon', golden: 'amberRippleGolden', dusk: 'amberRippleDusk', night: 'amberRippleNight' };
const keyOf = (p: (typeof PRESETS)[PresetKey]) => PRESET_KEYS.find((k) => PRESETS[k] === p)!;

/** Level the camera rides at (the default close look), and the island overview. */
const RIDE_LEVEL = 3;
/** Lane offset of the jeep (m, left of the centre line). */
const JEEP_LANE = 1.8;

export function startAmber(host: AmberHost, sp: SceneParams): System {
  const island = buildIsland(host.seed);
  host.addStatic(island.group);
  host.setBounds(island.bounds);
  const jeep = createJeep();
  island.group.add(jeep);

  const placeJeep = (k: number) => {
    const f = rideFrame(island.path, k);
    // Keep left (India drives on the left): offset to the left of the centre line.
    const lx = -Math.sin(f.jeep.heading) * JEEP_LANE;
    const ly = Math.cos(f.jeep.heading) * JEEP_LANE;
    jeep.position.set(f.jeep.x + lx, STRIP.top + 0.04, -(f.jeep.y + ly));
    jeep.rotation.y = f.jeep.heading;
    jeep.updateMatrixWorld();
    return f;
  };

  const ride = sp.ride === 'play' && (host.reducedMotion || host.shot) ? null : sp.ride;
  let k = typeof ride === 'number' ? ride : 0;
  let riding = ride === 'play';
  let ui: AmberUi | null = null;

  const finish = () => {
    if (!riding) return;
    riding = false;
    placeJeep(1);
    ui?.rideDone();
    // The URL no longer asks for a ride (a reload lands on the island).
    try {
      const u = new URL(location.href);
      u.searchParams.delete('ride');
      history.replaceState(null, '', u.toString());
    } catch {
      /* ignore */
    }
    host.setLevel(AMBER_VIEW.zoom);
    host.flyTo(AMBER_VIEW.x, AMBER_VIEW.y, host.reducedMotion ? 0 : SETTLE_MS);
    host.invalidate();
  };

  if (ride === null) placeJeep(1);
  else {
    if (riding) host.setLevel(RIDE_LEVEL);
    const f = placeJeep(k);
    host.target.set(f.camera.x, 0, -f.camera.y);
  }

  if (!host.shot) {
    ui = new AmberUi(host.overlay, {
      back: () => location.assign(cityUrl(location.href)),
      skip: finish,
      riding,
    });
  }

  let lastHex = -1;
  let lit = false;
  return {
    id: 'amber',
    init() {},
    update(dt, now) {
      // Water colours and night glow follow the sun.
      const alt = effectiveAltitude(sunPosition(now.date));
      const w = presetWeights(alt);
      const hex = blendHex(w, (p) => WATER[keyOf(p)]);
      if (hex !== lastHex) {
        lastHex = hex;
        island.water.color.setHex(hex);
        island.ripples.color.setHex(blendHex(w, (p) => RIPPLE[keyOf(p)]));
        host.invalidate();
      }
      const on = alt < -1;
      if (on !== lit) {
        lit = on;
        island.glow.visible = on;
        host.invalidate();
      }
      if (riding && dt > 0) {
        k = Math.min(1, k + (dt * 1000) / RIDE_MS);
        const f = placeJeep(k);
        host.target.set(f.camera.x, 0, -f.camera.y);
        host.invalidate();
        if (k >= 1) finish();
      }
    },
    animating() {
      return riding;
    },
    dispose() {
      ui?.dispose();
    },
  };
}
