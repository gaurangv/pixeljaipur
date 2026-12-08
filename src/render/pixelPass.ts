import {
  type Camera,
  Color,
  DepthTexture,
  Mesh,
  NearestFilter,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  UnsignedIntType,
  Vector2,
  WebGLRenderTarget,
  WebGLRenderer,
} from 'three';
import { palette } from './palette';

/** Extra texels rendered on each side so the sub-pixel offset never samples outside. */
const MARGIN = 1;

/**
 * Renders the scene into a small render target, then draws it to the canvas
 * with nearest-neighbour upscaling at an integer factor (the zoom).
 */
export class PixelPass {
  readonly target: WebGLRenderTarget;
  /** Visible render-target size in texels (without the margin). */
  readonly size = new Vector2(1, 1);
  zoom = 3;
  /**
   * Drawn first into the low-res target, before the scene and with the same texel grid
   * (painted mode: the painted city, src/paint/paintedLayer.ts). It must not write depth.
   */
  underlay: { scene: Scene; camera: Camera } | null = null;
  /**
   * Keep the visible texel size even (painted mode): texel edges then sit on whole screen px of
   * the snapped centre, the same grid the painting was rendered on.
   */
  evenSize = false;

  private readonly quadScene = new Scene();
  private readonly quadCam = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly material: ShaderMaterial;

  constructor(private readonly renderer: WebGLRenderer) {
    this.target = new WebGLRenderTarget(1, 1, {
      minFilter: NearestFilter,
      magFilter: NearestFilter,
      depthBuffer: true,
    });
    this.target.depthTexture = new DepthTexture(1, 1, UnsignedIntType);
    this.material = new ShaderMaterial({
      uniforms: {
        tScene: { value: this.target.texture },
        uRtSize: { value: new Vector2(1, 1) },
        uZoom: { value: 3 },
        uOffset: { value: new Vector2(0, 0) },
        tDepth: { value: this.target.depthTexture },
        uOutline: { value: 1 },
        uOutlineColour: { value: new Color(palette.outline) },
        uNearFar: { value: new Vector2(1, 2000) },
        uDepthThreshold: { value: 1.5 },
        uBgTop: { value: new Color(palette.backdropTop) },
        uBgBottom: { value: new Color(palette.backdropBottom) },
        uCanvasH: { value: 1 },
        uView: { value: 0 },
      },
      vertexShader: /* glsl */ `
        void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D tScene;
        uniform vec2 uRtSize;
        uniform float uZoom;
        uniform vec2 uOffset;
        uniform sampler2D tDepth;
        uniform float uOutline;
        uniform vec3 uOutlineColour;
        uniform vec2 uNearFar;
        uniform float uDepthThreshold;
        uniform vec3 uBgTop;
        uniform vec3 uBgBottom;
        uniform float uCanvasH;
        uniform float uView; // 0 colour, 1 packed depth (RGB, 24 bit), 2 edge lines (AI-paint control images)

        // Orthographic depth is linear: map [0,1] back to metres from the camera.
        float depthAt(vec2 texel) {
          float d = texture2D(tDepth, texel / uRtSize).r;
          return uNearFar.x + d * (uNearFar.y - uNearFar.x);
        }

        void main() {
          vec2 p = gl_FragCoord.xy / uZoom + ${MARGIN.toFixed(1)} + uOffset;
          vec2 texel = floor(p) + 0.5;
          gl_FragColor = texture2D(tScene, texel / uRtSize);
          if (uView > 0.5) {
            // Control images for the AI-paint spike: written raw (no colour-space conversion).
            if (gl_FragColor.a < 0.5) { gl_FragColor = vec4(1.0); return; }
            float d0 = texture2D(tDepth, texel / uRtSize).r;
            if (uView < 1.5) {
              vec3 enc = fract(d0 * vec3(1.0, 255.0, 65025.0));
              enc -= enc.yzz * vec3(1.0 / 255.0, 1.0 / 255.0, 0.0);
              gl_FragColor = vec4(enc, 1.0);
              return;
            }
            float d = depthAt(texel);
            float far = max(max(depthAt(texel + vec2(1.0, 0.0)), depthAt(texel - vec2(1.0, 0.0))),
                            max(depthAt(texel + vec2(0.0, 1.0)), depthAt(texel - vec2(0.0, 1.0))));
            gl_FragColor = far - d > uDepthThreshold ? vec4(0.0, 0.0, 0.0, 1.0) : vec4(1.0);
            return;
          }
          if (gl_FragColor.a < 0.5) {
            // Empty space around the diorama: soft vertical gradient in 8 stepped bands (pixel-art banding).
            float t = floor(gl_FragCoord.y / uCanvasH * 8.0) / 7.0;
            gl_FragColor = vec4(mix(uBgBottom, uBgTop, t), 1.0);
          } else if (uOutline > 0.5) {
            // Outline the near side of a depth jump, so silhouettes get a 1 px edge. A jump counts
            // beyond what the surface's own slope predicts (the depth step on the other side), so
            // steep hillsides seen at a grazing angle don't fill with outline (p4-hills).
            float d = depthAt(texel);
            float l = depthAt(texel - vec2(1.0, 0.0));
            float r = depthAt(texel + vec2(1.0, 0.0));
            float b = depthAt(texel - vec2(0.0, 1.0));
            float t = depthAt(texel + vec2(0.0, 1.0));
            float jx = max(l, r) - d - max(0.0, d - min(l, r));
            float jy = max(b, t) - d - max(0.0, d - min(b, t));
            if (max(jx, jy) > uDepthThreshold) gl_FragColor.rgb = uOutlineColour;
          }
          #include <colorspace_fragment>
        }
      `,
      depthTest: false,
      depthWrite: false,
    });
    this.quadScene.add(new Mesh(new PlaneGeometry(2, 2), this.material));
  }

  /** Fit the canvas to the viewport (CSS px) at the given integer zoom. */
  resize(cssWidth: number, cssHeight: number, dpr: number, zoom: number): void {
    this.zoom = Math.max(1, Math.round(zoom));
    let w = Math.ceil((cssWidth * dpr) / this.zoom);
    let h = Math.ceil((cssHeight * dpr) / this.zoom);
    if (this.evenSize) {
      w += w & 1;
      h += h & 1;
    }
    this.size.set(w, h);
    this.target.setSize(w + 2 * MARGIN, h + 2 * MARGIN);

    const canvas = this.renderer.domElement;
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(w * this.zoom, h * this.zoom, false);
    canvas.style.width = `${(w * this.zoom) / dpr}px`;
    canvas.style.height = `${(h * this.zoom) / dpr}px`;

    this.material.uniforms.uRtSize.value.set(w + 2 * MARGIN, h + 2 * MARGIN);
    this.material.uniforms.uZoom.value = this.zoom;
    this.material.uniforms.uCanvasH.value = h * this.zoom;
  }

  /** Render target texels including the margin; size the camera frustum with these. */
  get renderSize(): Vector2 {
    return new Vector2(this.size.x + 2 * MARGIN, this.size.y + 2 * MARGIN);
  }

  /** Colours of the stepped backdrop gradient painted where nothing was drawn (palette hex values). */
  setBackdrop(top: number, bottom: number): void {
    this.material.uniforms.uBgTop.value.setHex(top);
    this.material.uniforms.uBgBottom.value.setHex(bottom);
  }

  /** Turn the 1 px outline on/off. `threshold` is the depth jump in metres that counts as an edge. */
  setOutline(enabled: boolean, threshold: number): void {
    this.material.uniforms.uOutline.value = enabled ? 1 : 0;
    this.material.uniforms.uDepthThreshold.value = threshold;
  }

  /** Control-image view for scripts/paint: 0 colour (normal), 1 packed depth, 2 edge lines. */
  setView(mode: 0 | 1 | 2): void {
    this.material.uniforms.uView.value = mode;
  }

  render(scene: Scene, camera: OrthographicCamera, offsetPx: { x: number; y: number }): void {
    this.material.uniforms.uOffset.value.set(offsetPx.x, offsetPx.y);
    this.material.uniforms.uNearFar.value.set(camera.near, camera.far);
    this.renderer.setRenderTarget(this.target);
    if (this.underlay) {
      this.renderer.render(this.underlay.scene, this.underlay.camera); // clears, then draws the underlay
      const auto = this.renderer.autoClear;
      this.renderer.autoClear = false;
      this.renderer.render(scene, camera);
      this.renderer.autoClear = auto;
    } else {
      this.renderer.render(scene, camera);
    }
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.quadScene, this.quadCam);
  }
}
