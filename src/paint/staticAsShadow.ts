import { Material, MeshToonMaterial, type Mesh, type Object3D, type WebGLProgramParametersWithUniforms } from 'three';
import type { PaintUniforms } from './paintedLayer';

/*
 * Painted mode: the static city (ground, buildings, trees, landmarks) keeps its geometry, so it
 * still writes depth (actors walk behind painted buildings) and still receives the live sun
 * shadow map, but where the painting covers a fragment it shows the PAINTING at that texel
 * instead of its own toon colour, darkened only where the sun's shadow falls. Like a
 * ShadowMaterial over the painting, but opaque (no blending, no sort changes) and decided per
 * fragment, so the city outside the painted area keeps its normal look.
 *
 * Each original material gets one painted twin (cached), so actors, which share some of the same
 * materials (toonInstanced), are untouched. Walls facing away from the sun take no extra shadow:
 * the painting already shades them.
 */

const twins = new WeakMap<Material, Material>();
const isTwin = new WeakSet<Material>();

function twin(orig: MeshToonMaterial, u: PaintUniforms): Material {
  let m = twins.get(orig);
  if (m) return m;
  const t = orig.clone();
  t.name = `${orig.name}:painted`;
  const base = orig.onBeforeCompile.bind(orig);
  t.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms, renderer) => {
    base(shader, renderer); // e.g. the world-space dither (shares its uniforms)
    Object.assign(shader.uniforms, u);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <shadowmap_pars_fragment>',
        `#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
uniform sampler2D tPjPaint; uniform vec2 uPjSize; uniform vec3 uPjTint; uniform vec3 uPjShadow;`,
      )
      .replace(
        '#include <opaque_fragment>',
        `#include <opaque_fragment>
{
  vec4 pjP = texture2D(tPjPaint, gl_FragCoord.xy / uPjSize);
  if (pjP.a > 0.5) {
    float pjM = 1.0;
    #if NUM_DIR_LIGHTS > 0
      if (dot(normal, directionalLights[0].direction) > 0.0) pjM = getShadowMask();
    #endif
    gl_FragColor = vec4(pjP.rgb * uPjTint * mix(uPjShadow, vec3(1.0), pjM), 1.0);
  }
}`,
      );
  };
  const key = orig.customProgramCacheKey();
  t.customProgramCacheKey = () => `${key}|pj-painted`;
  twins.set(orig, t);
  isTwin.add(t);
  return t;
}

/** Give every toon mesh under `root` its painted twin material (idempotent; cheap to repeat). */
export function paintStatics(root: Object3D, u: PaintUniforms): void {
  root.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    const mat = mesh.material;
    if (Array.isArray(mat)) {
      mesh.material = mat.map((x) => (x instanceof MeshToonMaterial && !isTwin.has(x) ? twin(x, u) : x));
    } else if (mat instanceof MeshToonMaterial && !isTwin.has(mat)) {
      mesh.material = twin(mat, u);
    }
  });
}
