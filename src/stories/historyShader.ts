import { Color, MeshToonMaterial, Vector2, type Material, type Object3D } from 'three';
import { palette } from '../render/palette';
import { WASH_CENTRE } from './history';

/*
 * History recolour (p4-stories): one shared set of uniforms patched into the city's shared toon
 * materials (the merged walls' vertex-colour toon, the pooled instanced toon, per-colour toons).
 * Nothing is rebuilt: pink/terracotta texels outside the wash front are swapped for a lighter
 * lime-white / ochre wash of the same shade. Materials are only patched once the history
 * slider is used (or `?year=` is set), so the default view renders exactly as before; at full
 * wash the patched shader returns the original colour unchanged.
 *
 * "Pink" is picked by hue: 4..20 degrees (terracotta, wall/temple/palace/bazaar pinks, and their
 * deep shades) with a mid saturation, which leaves awning reds, rani-pink cloth, skin (23 deg),
 * wood and cow browns (25+ deg) and the sandstone/ochre family (34+ deg) alone.
 */

export const historyUniforms = {
  uPjWashR: { value: 1e6 },
  uPjWashC: { value: new Vector2(WASH_CENTRE[0], -WASH_CENTRE[1]) }, // three.js xz (z = -north)
  uPjLime: { value: new Color(palette.storiesLime) },
  uPjOchre: { value: new Color(palette.storiesOchre) },
};

/** Luminance of palette.terracotta: a terracotta texel maps exactly to the original wash colour. */
const REF_LUM = (() => {
  const c = new Color(palette.terracotta);
  return 0.3 * c.r + 0.59 * c.g + 0.11 * c.b;
})();

const VERT_DECL = 'varying vec3 vPjHistW;';
const VERT_BODY = `{
  vec4 pjW = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    pjW = instanceMatrix * pjW;
  #endif
  vPjHistW = (modelMatrix * pjW).xyz;
}`;
const FRAG_DECL = `varying vec3 vPjHistW;
uniform float uPjWashR; uniform vec2 uPjWashC; uniform vec3 uPjLime; uniform vec3 uPjOchre;
float pjHistHash(vec2 p) { p = fract(p * vec2(127.1, 311.7)); p += dot(p, p + 19.19); return fract(p.x * p.y); }
float pjHistNoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(pjHistHash(i), pjHistHash(i + vec2(1.0, 0.0)), f.x), mix(pjHistHash(i + vec2(0.0, 1.0)), pjHistHash(i + vec2(1.0, 1.0)), f.x), f.y);
}`;
const FRAG_BODY = `{
  vec3 c = diffuseColor.rgb;
  vec3 sc = pow(max(c, vec3(0.0)), vec3(1.0 / 2.2)); // hue / saturation in sRGB (palette space)
  float mx = max(sc.r, max(sc.g, sc.b));
  float mn = min(sc.r, min(sc.g, sc.b));
  float sat = mx > 0.0 ? (mx - mn) / mx : 0.0;
  float hue = (mx == sc.r && mx > mn) ? 60.0 * (sc.g - sc.b) / (mx - mn) : -99.0;
  float pink = smoothstep(2.0, 4.5, hue) * (1.0 - smoothstep(19.5, 21.5, hue))
             * smoothstep(0.22, 0.3, sat) * (1.0 - smoothstep(0.68, 0.74, sat));
  // Ragged, street-by-street wash front: distance plus a 12 m cell jitter.
  float d = distance(vPjHistW.xz, uPjWashC) + pjHistHash(floor(vPjHistW.xz / 12.0)) * 60.0;
  float before = step(uPjWashR, d);
  if (pink * before > 0.0) {
    float lum = dot(c, vec3(0.3, 0.59, 0.11));
    vec3 wash = mix(uPjLime, uPjOchre, step(0.55, pjHistNoise(vPjHistW.xz / 46.0)));
    diffuseColor.rgb = mix(c, wash * (lum / ${REF_LUM.toFixed(4)}), pink);
  }
}`;

const patched = new WeakSet<Material>();

function patch(m: Material): void {
  if (patched.has(m) || !(m instanceof MeshToonMaterial)) return;
  // Only the city's palette toons; the dither ground is never pink.
  if (!m.name.startsWith('toon:') || m.name.startsWith('toon:dither:')) return;
  patched.add(m);
  // Chain onto hooks already there (e.g. the weather's awning sway on the instanced toon).
  const prev = m.onBeforeCompile.bind(m);
  const prevKey = m.customProgramCacheKey.bind(m);
  m.onBeforeCompile = (shader, renderer) => {
    prev(shader, renderer);
    Object.assign(shader.uniforms, historyUniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERT_DECL}`)
      .replace('#include <project_vertex>', `#include <project_vertex>\n${VERT_BODY}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAG_DECL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${FRAG_BODY}`);
  };
  m.customProgramCacheKey = () => `${prevKey()}-pj-history`;
  m.needsUpdate = true;
}

/** Patch every shared city toon material found under `root` (call again after chunk loads). */
export function patchHistoryMaterials(root: Object3D): void {
  root.traverse((o) => {
    const mat = (o as { material?: Material | Material[] }).material;
    if (!mat) return;
    for (const m of Array.isArray(mat) ? mat : [mat]) patch(m);
  });
}
