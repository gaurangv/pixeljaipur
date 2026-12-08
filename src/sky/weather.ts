import { CAMERA_DISTANCE } from '../render/camera'; // fog is fitted around the camera's real distance
import { Color, Fog, type HemisphereLight } from 'three';
import type { WorldTime } from '../core/clock';
import type { System, WorldContext } from '../core/systems';
import { cameraBasis } from '../render/camera';
import { palette, type PaletteKey } from '../render/palette';
import { WeatherChip } from '../ui/weatherChip';
import { findSkyLight } from './light';
import { blendHex, effectiveAltitude, presetWeights, PRESET_KEYS, type PresetKey, sunPosition } from './sunModel';
import { createRain, patchAwnings, patchGround, pixelFog, wetUniforms, windUniforms, type Rain } from './weatherFx';
import {
  OPEN_METEO_URL,
  parseKind,
  presetState,
  stateFromOpenMeteo,
  swayAmplitude,
  type WeatherKind,
  type WeatherState,
} from './weatherModel';

/*
 * Weather: live Open-Meteo conditions for Jaipur (refreshed every 15 min), or a seeded preset
 * from ?weather=clear|haze|drizzle|rain|fog (optional ?wind=<m/s>). Shot mode never fetches:
 * clear (= no change at all) unless a preset is forced.
 *   haze / fog -> scene fog (distance-faded tint, lower contrast), dimmer sun, softer shadows
 *   rain       -> instanced streaks, wet paving with puddles, overcast light, fewer pedestrians
 *   wind       -> awnings sway (vertex shader on the shared instanced material)
 */

const REFRESH_MS = 15 * 60 * 1000;
/** Seconds to ease between two states. */
const EASE_SEC = 2.5;

/** Fog colour per weather family and sun preset. */
const TINTS: Record<'haze' | 'fog' | 'rain', Record<PresetKey, PaletteKey>> = {
  haze: { noon: 'hazeNoon', golden: 'hazeGolden', dusk: 'hazeDusk', night: 'hazeNight' },
  fog: { noon: 'fogNoon', golden: 'fogGolden', dusk: 'fogDusk', night: 'fogNight' },
  rain: { noon: 'rainNoon', golden: 'rainGolden', dusk: 'rainDusk', night: 'rainNight' },
};
const family = (k: WeatherKind): 'haze' | 'fog' | 'rain' => (k === 'fog' ? 'fog' : k === 'rain' || k === 'drizzle' ? 'rain' : 'haze');

/** Inverse of GLSL smoothstep on [0, 1]. */
const unsmooth = (y: number) => 0.5 - Math.sin(Math.asin(1 - 2 * Math.min(0.999, Math.max(0.001, y))) / 3);

const mixHex = (a: number, b: number, t: number) => {
  const ch = (s: number) => Math.round(((a >> s) & 255) * (1 - t) + ((b >> s) & 255) * t);
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
};

interface Mix {
  rain: number;
  haze: number;
  wind: number;
}

export function createWeather(): System {
  let target: WeatherState = presetState('clear', 1);
  let forced: WeatherKind | null = null;
  let live: WeatherState | null = null;
  const cur: Mix = { rain: 0, haze: 0, wind: 0 };
  let easing = false;
  /** Anything non-clear was ever shown: from then on the weather owns fog, light tweaks etc. */
  let engaged = false;
  let shot = false;
  let reduced = false;
  let rain: Rain | null = null;
  let fog: Fog | null = null;
  let sky: HemisphereLight | null = null;
  let chip: WeatherChip | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  let t = 0;
  let windOverride: number | undefined;
  const fogColour = new Color();
  let ctxRef: WorldContext | null = null;

  const setTarget = (s: WeatherState, ctx: WorldContext) => {
    target = s;
    ctx.events.emit('weather', { kind: s.kind, rain: s.rain, wind: s.wind, windDirDeg: s.windDirDeg, crowd: s.crowd });
    const dir = ((s.windDirDeg + 180) * Math.PI) / 180; // blowing towards
    windUniforms.uPjWindDir.value.set(Math.sin(dir), -Math.cos(dir)); // three.js xz (−z north)
    if (s.kind !== 'clear' || swayAmplitude(s.wind) > 0) engage(ctx);
    if (shot || reduced) Object.assign(cur, { rain: s.rain, haze: s.haze, wind: s.wind });
    easing = !shot && !reduced;
    chip?.show(s, forced === null);
    ctx.invalidate();
  };

  const engage = (ctx: WorldContext) => {
    if (engaged) return;
    engaged = true;
    patchGround(ctx.scene);
    patchAwnings();
    pixelFog();
    sky = findSkyLight(ctx.scene);
  };

  const fetchLive = async (ctx: WorldContext) => {
    try {
      const ctl = new AbortController();
      const to = setTimeout(() => ctl.abort(), 8000);
      const res = await fetch(OPEN_METEO_URL, { signal: ctl.signal });
      clearTimeout(to);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as { current?: Parameters<typeof stateFromOpenMeteo>[0] };
      if (!json.current) throw new Error('no current block');
      live = stateFromOpenMeteo(json.current);
    } catch (err) {
      console.warn('[pixeljaipur] live weather unavailable, using clear', err);
      live = { ...presetState('clear', ctx.seed), source: 'fallback' };
    }
    if (forced === null) setTarget(live, ctx);
  };

  /** Chip click: live -> clear -> haze -> drizzle -> rain -> fog -> live. */
  const cycle = () => {
    const ctx = ctxRef;
    if (!ctx) return;
    const order: (WeatherKind | null)[] = [null, 'clear', 'haze', 'drizzle', 'rain', 'fog'];
    forced = order[(order.indexOf(forced) + 1) % order.length];
    if (forced === null) {
      if (live) setTarget(live, ctx);
      else void fetchLive(ctx);
    } else {
      setTarget(presetState(forced, ctx.seed, windOverride), ctx);
    }
  };

  return {
    id: 'weather',

    init(ctx: WorldContext) {
      ctxRef = ctx;
      shot = ctx.shot;
      reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
      const w = ctx.params.get('wind');
      windOverride = w !== null && Number.isFinite(Number(w)) ? Math.max(0, Number(w)) : undefined;
      forced = parseKind(ctx.params.get('weather'));
      if (!shot) chip = new WeatherChip(ctx.overlay, cycle);
      if (forced) setTarget(presetState(forced, ctx.seed, windOverride), ctx);
      else if (shot) target = presetState('clear', ctx.seed, 0); // no fetch, no change
      else {
        chip?.show(target, true, true);
        void fetchLive(ctx);
        timer = setInterval(() => forced === null && void fetchLive(ctx), REFRESH_MS);
      }
    },

    update(dt: number, now: WorldTime, ctx: WorldContext) {
      if (!engaged) return;
      // 1. Ease towards the target state.
      if (easing) {
        const k = Math.min(1, dt / EASE_SEC);
        let done = true;
        for (const key of ['rain', 'haze', 'wind'] as const) {
          const d = target[key] - cur[key];
          cur[key] = Math.abs(d) < 0.01 ? target[key] : cur[key] + d * Math.max(k, 0.02);
          if (cur[key] !== target[key]) done = false;
        }
        if (done) easing = false;
      }
      if (!reduced && !shot) t += dt;

      // 2. Light: haze and cloud dim the sun and soften shadows (day cycle set them this frame).
      const sunK = Math.max(0.35, 1 - 0.3 * cur.haze - 0.5 * cur.rain);
      ctx.sun.intensity *= sunK;
      ctx.sun.shadow.intensity *= Math.max(0.2, 1 - 0.45 * cur.haze - 0.7 * cur.rain);
      if (sky) sky.intensity *= 1 - 0.12 * cur.rain;

      // 3. Fog: tint by sun preset, strength by screen position (far = more).
      const w = presetWeights(effectiveAltitude(sunPosition(now.date)));
      const tints = TINTS[family(target.kind)];
      const tintHex = PRESET_KEYS.reduce((acc, k, i) => {
        // running weighted blend in sRGB, like blendHex
        const sum = PRESET_KEYS.slice(0, i + 1).reduce((s, kk) => s + w[kk], 0);
        return sum > 0 ? mixHex(acc, palette[tints[k]], w[k] / sum) : acc;
      }, palette[tints.noon] as number);
      fogColour.setHex(tintHex);
      const view = ctx.screenView();
      const halfH = (view.size.y * view.mpp) / 2;
      const amount = cur.haze;
      // Painted mode: the painting can't be fogged, so fogging only the 3D actors on it would look wrong.
      if (amount > 0.005 && !ctx.paint) {
        const near = 0.25 * amount; // fog share at the bottom of the screen
        const far = 0.7 * amount; // ... and at the top
        const dBottom = CAMERA_DISTANCE - 0.866 * 2 * halfH;
        const dTop = CAMERA_DISTANCE + 0.866 * 2 * halfH;
        const tb = unsmooth(near);
        const tt = unsmooth(far);
        const range = (dTop - dBottom) / (tt - tb);
        if (!fog) fog = new Fog(fogColour.getHex(), 1, 2);
        fog.color.copy(fogColour);
        fog.near = dBottom - tb * range;
        fog.far = fog.near + range;
        ctx.scene.fog = fog;
        // Backdrop: the empty margins fade into the haze too.
        const top = blendHex(w, (p) => p.bgTop);
        const bottom = blendHex(w, (p) => p.bgBottom);
        ctx.setBackdrop(mixHex(top, tintHex, Math.min(1, far * 1.1)), mixHex(bottom, tintHex, near + 0.25 * amount));
      } else if (ctx.scene.fog === fog && fog) {
        ctx.scene.fog = null;
      }

      // 4. Rain streaks and wet ground.
      wetUniforms.uPjWet.value = Math.min(1, cur.rain * 1.4);
      if (cur.rain > 0.005) {
        if (!rain) {
          rain = createRain(ctx.seed);
          ctx.scene.add(rain.mesh);
        }
        rain.setAmount(cur.rain);
        const u = rain.uniforms;
        const halfW = (view.size.x * view.mpp) / 2;
        const span = Math.hypot(2 * halfW, 4 * halfH) * 1.05;
        const height = Math.max(30, halfH * 0.9);
        // Centre the volume where the view meets the ground, pushed back so falling streaks fill the top.
        const { forward } = cameraBasis(view.rot);
        u.uCentre.value.set(view.target.x + forward.x * height * 0.5, 0, view.target.z + forward.z * height * 0.5);
        u.uSize.value.set(span, height, span);
        u.uTime.value = t;
        u.uLen.value = (view.mpp * (2.5 + 2.5 * cur.rain)) / 0.866;
        u.uSpeed.value = 6 + 90 * view.mpp;
        const dir = windUniforms.uPjWindDir.value;
        const slant = Math.min(0.5, cur.wind * 0.05);
        u.uSlant.value.set(dir.x * slant, dir.y * slant);
        // Streaks dim with the light: bright lines on a dark night would glow.
        const light = Math.max(0.25, Math.min(1, w.noon + 0.85 * w.golden + 0.5 * w.dusk + 0.22 * w.night));
        u.uColour.value.setHex(palette.rainStreak).multiplyScalar(light);
        u.uOpacity.value = 0.4 + 0.3 * cur.rain;
      } else if (rain) {
        rain.setAmount(0);
      }

      // 5. Wind: awning sway.
      windUniforms.uPjWindAmp.value = swayAmplitude(cur.wind);
      windUniforms.uPjWindT.value = t;
    },

    animating() {
      if (shot) return false;
      if (easing) return true;
      return !reduced && engaged && (cur.rain > 0.005 || swayAmplitude(cur.wind) > 0);
    },

    onChunk(_id, type, chunk, ctx) {
      if (engaged && type === 'load') patchGround(ctx.scene);
      void chunk;
    },

    dispose() {
      if (timer) clearInterval(timer);
      chip?.dispose();
    },
  };
}
