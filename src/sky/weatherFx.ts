import {
  AdditiveBlending,
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LineSegments,
  NormalBlending,
  ShaderChunk,
  ShaderMaterial,
  Vector2,
  Vector3,
  type Material,
  type Object3D,
  type WebGLProgramParametersWithUniforms,
} from 'three';
import { toonInstanced } from '../render/materials';
import { palette } from '../render/palette';
import { mulberry32 } from '../world/rng';

/*
 * The three.js side of the weather: rain streaks (one instanced LineSegments, one draw call),
 * wet paving with puddles (a patch on the ground dither materials) and awning sway (a patch on
 * the shared instanced toon material). Patches are applied only once a wet / windy state is
 * first shown, so clear-weather renders are byte-identical to the unpatched ones.
 */

// ---------------------------------------------------------------------------
// Rain streaks
// ---------------------------------------------------------------------------

/** Streaks in the rain volume (drizzle draws a share of them). */
export const RAIN_STREAKS = 1700;

export interface Rain {
  mesh: LineSegments;
  uniforms: {
    uCentre: { value: Vector3 };
    uSize: { value: Vector3 };
    uTime: { value: number };
    uSpeed: { value: number };
    uLen: { value: number };
    uSlant: { value: Vector2 };
    uColour: { value: Color };
    uOpacity: { value: number };
  };
  /** Share of the streaks drawn, 0..1. */
  setAmount(a: number): void;
}

export function createRain(seed: number): Rain {
  const base = new BufferGeometry();
  base.setAttribute('position', new Float32BufferAttribute([0, 0, 0, 0, 1, 0], 3));
  const geo = new InstancedBufferGeometry();
  geo.index = null;
  geo.setAttribute('position', base.getAttribute('position'));
  const rng = mulberry32(seed ^ 0x9e3779b9);
  const off = new Float32Array(RAIN_STREAKS * 3);
  for (let i = 0; i < off.length; i++) off[i] = rng();
  geo.setAttribute('aOffset', new InstancedBufferAttribute(off, 3));
  geo.instanceCount = RAIN_STREAKS;

  const uniforms = {
    uCentre: { value: new Vector3() },
    uSize: { value: new Vector3(200, 40, 200) },
    uTime: { value: 0 },
    uSpeed: { value: 30 },
    uLen: { value: 2 },
    uSlant: { value: new Vector2() },
    uColour: { value: new Color(palette.rainStreak) },
    uOpacity: { value: 0.7 },
  };
  const material = new ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      attribute vec3 aOffset;
      uniform vec3 uCentre;
      uniform vec3 uSize;
      uniform float uTime;
      uniform float uSpeed;
      uniform float uLen;
      uniform vec2 uSlant;
      void main() {
        // Fixed in the world modulo the volume size, so panning doesn't drag the rain along.
        vec2 lo = uCentre.xz - 0.5 * uSize.xz;
        vec2 xz = lo + mod(aOffset.xz * uSize.xz - lo, uSize.xz);
        float y = uSize.y * fract(aOffset.y - uTime * uSpeed / uSize.y) + position.y * uLen;
        xz += uSlant * y;
        gl_Position = projectionMatrix * viewMatrix * vec4(xz.x, y, xz.y, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColour;
      uniform float uOpacity;
      void main() { gl_FragColor = vec4(uColour, uOpacity); }
    `,
    transparent: true,
    depthWrite: false,
    blending: NormalBlending,
  });
  const mesh = new LineSegments(geo, material);
  mesh.name = 'weather:rain';
  mesh.frustumCulled = false;
  mesh.renderOrder = 10;
  return {
    mesh,
    uniforms,
    setAmount(a: number) {
      geo.instanceCount = Math.round(RAIN_STREAKS * Math.min(1, Math.max(0, a)));
      mesh.visible = geo.instanceCount > 0;
    },
  };
}

// ---------------------------------------------------------------------------
// Wet ground: patch every ground dither material (src/render/materials.ts toonDither)
// ---------------------------------------------------------------------------

export const wetUniforms = {
  uPjWet: { value: 0 },
  uPjWetTint: { value: new Color(palette.wetTint) },
  uPjPuddle: { value: new Color(palette.puddle) },
  uPjSheen: { value: new Color(palette.puddleSheen) },
};

const WET_GLSL = /* glsl */ `
if (uPjWet > 0.0) {
  diffuseColor.rgb *= mix(vec3(1.0), uPjWetTint, uPjWet);
  // Puddles: blobs of value noise (2.4 m cells), only in the hollows.
  vec2 q = vPjWorld.xz / 2.4;
  vec2 i0 = floor(q);
  vec2 fq = fract(q);
  fq = fq * fq * (3.0 - 2.0 * fq);
  float n = mix(mix(pjHash(i0), pjHash(i0 + vec2(1.0, 0.0)), fq.x),
                mix(pjHash(i0 + vec2(0.0, 1.0)), pjHash(i0 + vec2(1.0, 1.0)), fq.x), fq.y);
  float t = 1.0 - 0.3 * uPjWet;
  if (n > t) {
    vec3 col = uPjPuddle;
    // Sky glints: short diagonal stripes, a texel wide.
    vec2 cc = floor(vPjWorld.xz / uCell);
    float s = mod(cc.x + cc.y, 7.0);
    if (s < 1.0 && pjHash(floor(cc / 3.0)) > 0.35) col = uPjSheen;
    else if (n < t + 0.015) col = mix(diffuseColor.rgb, uPjPuddle, 0.5); // soft rim
    diffuseColor.rgb = col;
  }
}
`;

const patchedGround = new WeakSet<Material>();

/** Add the wet / puddle shader to every ground dither material under `root`, and keep additive glows out of the fog (idempotent). */
export function patchGround(root: Object3D): void {
  root.traverse((o) => {
    const mats = (o as { material?: Material | Material[] }).material;
    if (!mats) return;
    for (const m of Array.isArray(mats) ? mats : [mats]) {
      // Additive light pools would add the fog colour too and glow white: keep them out of the fog.
      if (m.blending === AdditiveBlending && (m as { fog?: boolean }).fog) {
        (m as { fog?: boolean }).fog = false;
        m.needsUpdate = true;
      }
      if (patchedGround.has(m) || !m.name.startsWith('toon:dither:')) continue;
      patchedGround.add(m);
      const prev = m.onBeforeCompile.bind(m);
      const prevKey = m.customProgramCacheKey.bind(m);
      m.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms, renderer) => {
        prev(shader, renderer);
        Object.assign(shader.uniforms, wetUniforms);
        shader.fragmentShader = shader.fragmentShader
          .replace('uniform float uCell;', 'uniform float uCell;\nuniform float uPjWet; uniform vec3 uPjWetTint; uniform vec3 uPjPuddle; uniform vec3 uPjSheen;')
          .replace('diffuseColor.rgb = col;\n}', `diffuseColor.rgb = col;\n}\n${WET_GLSL}`);
      };
      m.customProgramCacheKey = () => `${prevKey()}-wet`;
      m.needsUpdate = true;
    }
  });
}

// ---------------------------------------------------------------------------
// Awning sway: patch the shared instanced toon material
// ---------------------------------------------------------------------------

export const windUniforms = {
  uPjWindT: { value: 0 },
  uPjWindAmp: { value: 0 },
  uPjWindDir: { value: new Vector2(1, 0) },
  uPjAwn: {
    value: (['awningRed', 'awningBlue', 'awningGreen', 'awningYellow', 'awningCanvas'] as const).map((k) => new Color(palette[k])),
  },
};

/*
 * Awnings (src/world/dressing.ts) are unit boxes 8 cm thick and 1.5 m deep in one of the five
 * awning colours, local +z pointing out of the shop front. Nothing else in the pools matches
 * all three, so the shader can find them without a separate pool (no extra draw call).
 */
const SWAY_GLSL = /* glsl */ `
#if defined(USE_INSTANCING) && defined(USE_INSTANCING_COLOR)
if (uPjWindAmp > 0.0) {
  float pjSy = length(instanceMatrix[1].xyz);
  float pjSz = length(instanceMatrix[2].xyz);
  if (pjSy < 0.12 && pjSz > 1.3 && pjSz < 1.7) {
    float pjD = 1.0;
    for (int i = 0; i < 5; i++) pjD = min(pjD, distance(instanceColor, uPjAwn[i]));
    if (pjD < 0.004) {
      vec3 pjO = instanceMatrix[3].xyz;
      float pjPh = fract(sin(dot(pjO.xz, vec2(12.9898, 78.233))) * 43758.5453) * 6.2831;
      vec2 pjOut = normalize(instanceMatrix[2].xz + vec2(1e-5));
      float pjPush = dot(pjOut, uPjWindDir);
      float pjWave = 0.65 * sin(uPjWindT * 4.2 + pjPh) + 0.3 * sin(uPjWindT * 10.7 + pjPh * 1.7) + 0.35 * pjPush;
      transformed.y += uPjWindAmp * pjWave * (position.z + 0.5) / pjSy;
    }
  }
}
#endif
`;

let swayPatched = false;

export function patchAwnings(): void {
  if (swayPatched) return;
  swayPatched = true;
  const m = toonInstanced();
  const prev = m.onBeforeCompile.bind(m);
  m.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms, renderer) => {
    prev(shader, renderer);
    Object.assign(shader.uniforms, windUniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uPjWindT; uniform float uPjWindAmp; uniform vec2 uPjWindDir; uniform vec3 uPjAwn[5];')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${SWAY_GLSL}`);
  };
  m.customProgramCacheKey = () => 'pj-toon-instanced-wind';
  m.needsUpdate = true;
}

// ---------------------------------------------------------------------------
// Pixel fog: stepped bands with a 2x2 ordered dither instead of a smooth gradient
// ---------------------------------------------------------------------------

const FOG_MIX = 'gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );';

/**
 * Only the weather turns scene fog on, so this changes nothing else. One render-target texel =
 * one fragment, so the dither is a crisp pixel checker between bands (like the backdrop bands).
 */
export function pixelFog(): void {
  if (!ShaderChunk.fog_fragment.includes(FOG_MIX)) return;
  ShaderChunk.fog_fragment = ShaderChunk.fog_fragment.replace(
    FOG_MIX,
    `{
    vec2 pjP = mod(floor(gl_FragCoord.xy), 2.0);
    float pjB = (pjP.x * 2.0 + pjP.y * 3.0 - pjP.x * pjP.y * 4.0) / 4.0;
    fogFactor = floor(fogFactor * 12.0 + 0.5) / 12.0; // stepped bands, like the backdrop
  }
  ${FOG_MIX}`,
  );
}
