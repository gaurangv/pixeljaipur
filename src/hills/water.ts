import {
  BufferGeometry,
  Color,
  DataTexture,
  DoubleSide,
  Float32BufferAttribute,
  LinearFilter,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  RedFormat,
  Shape,
  ShapeGeometry,
  UnsignedByteType,
  Vector2,
  Vector3,
  Vector4,
} from 'three';
import { palette } from '../render/palette';
import { pointInRing, type Pt } from '../world/geometry';
import type { Batch } from '../world/instancing';
import type { HillsLake } from './data';

/*
 * Man Sagar: an opaque, unlit water surface coloured by time of day, and a cheap reflection.
 *
 * The reflection is a mirrored copy of what stands round the lake (Jal Mahal, the nearby hill
 * slopes): one merged mesh, built once. In this orthographic view a planar reflection is exactly
 * the mirrored geometry seen "through" the water, so the vertex shader slides each mirrored
 * vertex along the view ray up to just above the water plane: same screen position, but at the
 * water's depth, so the surface doesn't hide it and anything standing in front of the water
 * still does. A small lake mask (the outline rasterised) discards what falls outside the lake,
 * and the mirrored copy of anything that was under water is dropped. Two draw calls, no extra
 * render pass.
 */

const MASK = 256;

/** Rasterise the lake outline into a mask over its bounding box (1 = water). */
export function lakeMask(ring: Pt[], size = MASK): { data: Uint8Array; box: [number, number, number, number] } {
  const xs = ring.map((p) => p[0]);
  const ys = ring.map((p) => p[1]);
  const box: [number, number, number, number] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  const data = new Uint8Array(size * size);
  for (let j = 0; j < size; j++) {
    const y = box[1] + ((j + 0.5) / size) * (box[3] - box[1]);
    for (let i = 0; i < size; i++) {
      const x = box[0] + ((i + 0.5) / size) * (box[2] - box[0]);
      data[j * size + i] = pointInRing(x, y, ring) ? 255 : 0;
    }
  }
  return { data, box };
}

/** Uniforms shared by the water and the reflection (updated by the hills system). */
export const waterUniforms = {
  uLevel: { value: 0 },
  /** Camera forward (unit, world). */
  uFwd: { value: new Vector3(0, -0.5, -0.7) },
  /** Camera up / metres per texel, and right / mpp: world-anchored texel rows for ripples. */
  uUp: { value: new Vector4(0, 1, 0, 1) },
  uTint: { value: new Color(1, 1, 1) },
  uRipple: { value: new Color(palette.waterRipple) },
  uMask: { value: null as DataTexture | null },
  uMaskBox: { value: new Vector4(0, 0, 1, 1) },
};

/** The water surface (palette colour set per frame by the system). */
export function buildWater(lake: HillsLake): Mesh {
  const ring = lake.rings[0];
  const shape = new Shape(ring.map(([x, y]) => new Vector2(x, y)));
  const geo = new ShapeGeometry(shape);
  geo.rotateX(-Math.PI / 2); // (x, y, 0) -> (x, 0, -y)
  geo.translate(0, lake.level, 0);
  const mat = new MeshBasicMaterial({ color: palette.waterNoon });
  mat.name = 'hills:water';
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uUp: waterUniforms.uUp, uRipple: waterUniforms.uRipple });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPjW;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvPjW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vPjW; uniform vec4 uUp; uniform vec3 uRipple;\n${RIPPLE}`)
      .replace('#include <color_fragment>', '#include <color_fragment>\nif (pjRipple(vPjW, 0.0)) diffuseColor.rgb = mix(diffuseColor.rgb, uRipple, 0.3);');
  };
  mat.customProgramCacheKey = () => 'pj-water';
  const mesh = new Mesh(geo, mat);
  mesh.name = 'hills:water';
  mesh.receiveShadow = false;
  return mesh;
}

/**
 * Short light dashes on world-anchored texel rows (pixel-art ripples): a dash every few rows,
 * broken along the row by a hash. `phase` shifts them (reflections get their own breaks).
 */
const RIPPLE = /* glsl */ `
float pjRippleHash(vec2 p) { p = fract(p * vec2(127.1, 311.7)); p += dot(p, p + 19.19); return fract(p.x * p.y); }
bool pjRipple(vec3 w, float phase) {
  float row = floor(dot(w, uUp.xyz) / uUp.w + 0.5);
  if (mod(row + phase, 9.0) > 0.5) return false;
  vec3 right = normalize(cross(uUp.xyz, vec3(0.0, 1.0, 0.0)));
  float col = floor((dot(w, right) / uUp.w + row * 3.0) / 7.0);
  return pjRippleHash(vec2(col, row)) < 0.2;
}`;

const _v = new Vector3();
const _c = new Color();

/** Append every instance of `batches` (transformed by `m`, then mirrored about y = level). */
export function mirrorBatches(batches: Batch[], m: Matrix4, level: number, pos: number[], col: number[]): void {
  const mirror = new Matrix4().makeTranslation(0, 2 * level, 0).multiply(new Matrix4().makeScale(1, -1, 1));
  const full = new Matrix4();
  for (const b of batches) {
    _c.setHex(palette[b.colour]);
    const p = b.geometry.getAttribute('position');
    const idx = b.geometry.index;
    const n = idx ? idx.count : p.count;
    for (const inst of b.matrices) {
      full.copy(mirror).multiply(m).multiply(inst);
      for (let k = 0; k < n; k++) {
        const vi = idx ? idx.getX(k) : k;
        _v.fromBufferAttribute(p, vi).applyMatrix4(full);
        pos.push(_v.x, _v.y, _v.z);
        col.push(_c.r, _c.g, _c.b);
      }
    }
  }
}

/** Append a world-space triangle soup (position + colour attributes), mirrored about y = level. */
export function mirrorGeometry(geo: BufferGeometry, level: number, pos: number[], col: number[]): void {
  const p = geo.getAttribute('position');
  const c = geo.getAttribute('color');
  for (let k = 0; k < p.count; k++) {
    pos.push(p.getX(k), 2 * level - p.getY(k), p.getZ(k));
    col.push(c.getX(k), c.getY(k), c.getZ(k));
  }
}

/** The reflection mesh from mirrored positions / colours (see the header comment). */
export function buildReflection(lake: HillsLake, pos: number[], col: number[]): Mesh {
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new Float32BufferAttribute(col, 3));
  const mask = lakeMask(lake.rings[0]);
  const tex = new DataTexture(mask.data, MASK, MASK, RedFormat, UnsignedByteType);
  tex.minFilter = LinearFilter;
  tex.magFilter = LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  waterUniforms.uMask.value = tex;
  waterUniforms.uMaskBox.value.set(...mask.box);
  waterUniforms.uLevel.value = lake.level;

  const mat = new MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.62, depthWrite: false, side: DoubleSide });
  mat.name = 'hills:reflection';
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, waterUniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uLevel; uniform vec3 uFwd; varying vec3 vPjPlane; varying float vPjY;')
      .replace(
        '#include <project_vertex>',
        `vec4 pjW = modelMatrix * vec4(transformed, 1.0);
float pjT = (pjW.y - uLevel) / uFwd.y; // pjW = plane point + uFwd * pjT
vec3 pjPlane = pjW.xyz - uFwd * pjT;
vPjPlane = pjPlane;
vPjY = pjW.y;
// Just in front of the water, deeper reflections a hair further back (keeps their own order).
vec3 pjFlat = pjPlane - uFwd * (0.8 - min(abs(pjT), 700.0) * 0.001);
vec4 mvPosition = viewMatrix * vec4(pjFlat, 1.0);
gl_Position = projectionMatrix * mvPosition;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uLevel; uniform vec3 uTint; uniform sampler2D uMask; uniform vec4 uMaskBox; uniform vec4 uUp; uniform vec3 uRipple;
varying vec3 vPjPlane; varying float vPjY;
${RIPPLE}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
if (vPjY > uLevel + 0.01) discard; // the mirror image of something under water
vec2 pjUv = (vec2(vPjPlane.x, -vPjPlane.z) - uMaskBox.xy) / (uMaskBox.zw - uMaskBox.xy);
if (any(lessThan(pjUv, vec2(0.0))) || any(greaterThan(pjUv, vec2(1.0))) || texture2D(uMask, pjUv).r < 0.5) discard;
diffuseColor.rgb *= uTint;
if (pjRipple(vPjPlane, 2.0)) diffuseColor.a *= 0.35;`,
      );
  };
  mat.customProgramCacheKey = () => 'pj-reflection';
  const mesh = new Mesh(geo, mat);
  mesh.name = 'hills:reflection';
  mesh.frustumCulled = false; // the shader moves every vertex onto the water plane
  mesh.renderOrder = 1;
  return mesh;
}
