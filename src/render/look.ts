/**
 * The core look, Sable-true: flat colour regions, hard two-tone light, black ink contour and crease
 * lines, a limited dusky palette.
 *
 * Every world mesh uses `inkMaterial(colour)`. Meshes carry `position` and flat per-face `normal`
 * (models.ts `flatGeometry`). The scene renders into two targets at once: colour, and a normal
 * buffer whose alpha says whether a pixel takes ink lines. `InkPass` then draws the lines where depth
 * or normals break, and lays the frame on a faint paper grain.
 *
 * Effects and telegraphs are not inked: they draw after the pass, straight to the screen (fxView).
 *
 * Colours are authored and output in display sRGB; three.js colour management is off.
 */
import * as THREE from 'three';

THREE.ColorManagement.enabled = false;

/** Ink and paper, and the default light. */
export const LOOK = {
  ink: 0x1d1a24,
  /** Shadow side of every surface = its colour times this (cool, a little violet: Moebius dusk). */
  shadowTint: new THREE.Color(0.5, 0.5, 0.66),
  /** Where the key light comes from (world, normalised at use): upper left, slightly toward the camera. */
  lightDir: new THREE.Vector3(-0.55, 0.75, 0.35).normalize(),
  /** N.L at which a face turns from lit to shadow. */
  terminator: 0.12,
  /** Background behind everything (the void past the walls). */
  void: 0x16141c,
};

export function hexColor(hex: number | string, out: THREE.Color = new THREE.Color()): THREE.Color {
  const v = typeof hex === 'string' ? parseInt(hex.replace('#', ''), 16) : hex;
  return out.setRGB(((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255);
}

/** Player comfort settings the renderer reads (src/app/settings.ts). */
export const COMFORT = { flash: 1 };

/** Shared uniforms: changing these restyles every ink material at once. */
export const SHARED = {
  uShadow: { value: LOOK.shadowTint.clone() },
  uLight: { value: LOOK.lightDir.clone() },
  uTerminator: { value: LOOK.terminator },
};

const INK_VERT = /* glsl */ `
  out vec3 vWorld;
  out vec3 vNormalV;
  #ifdef INSTANCED_FLASH
    in float instanceFlash;
    out float vFlash;
  #endif
  #ifdef PALETTE
    in float role;
    flat out int vRole;
  #endif
  void main() {
    #ifdef PALETTE
      vRole = int(role + 0.5);
    #endif
    vec4 local = vec4(position, 1.0);
    vec3 n = normal;
    #ifdef USE_INSTANCING
      local = instanceMatrix * local;
      n = mat3(instanceMatrix) * n;
    #endif
    #ifdef INSTANCED_FLASH
      vFlash = instanceFlash;
    #endif
    vec4 world = modelMatrix * local;
    vWorld = world.xyz;
    vNormalV = normalize(normalMatrix * n);
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const INK_FRAG = /* glsl */ `
  precision highp float;
  uniform vec3 uColor;
  uniform vec3 uShadow;
  uniform vec3 uLight;
  uniform float uTerminator;
  uniform float uGlow;
  uniform float uOpacity;
  uniform float uFlash;
  uniform float uInkWeight;
  in vec3 vWorld;
  in vec3 vNormalV;
  #ifdef INSTANCED_FLASH
    in float vFlash;
  #endif
  #ifdef PALETTE
    flat in int vRole;
    uniform vec3 uPalette[PALETTE_SIZE];
    uniform float uGlows[PALETTE_SIZE];
    uniform float uInks[PALETTE_SIZE];
  #endif
  layout(location = 0) out vec4 gColor;
  layout(location = 1) out vec4 gNormal;
  void main() {
    // Geometry carries flat per-face normals (models.ts), so faces seen edge-on stay stable.
    vec3 base = uColor;
    float glow = uGlow;
    float inkW = uInkWeight;
    #ifdef PALETTE
      base = uPalette[vRole];
      glow = uGlows[vRole];
      inkW = uInks[vRole];
    #endif
    vec3 vn = normalize(vNormalV);
    vec3 n = normalize((vec4(vn, 0.0) * viewMatrix).xyz);
    float ndl = dot(n, normalize(uLight));
    vec3 lit = base * mix(0.94, 1.04, clamp(n.y * 0.5 + 0.5, 0.0, 1.0));
    vec3 col = ndl > uTerminator ? lit : base * uShadow;
    col = mix(col, base, glow);
    float flash = uFlash;
    #ifdef INSTANCED_FLASH
      flash = max(flash, vFlash);
    #endif
    col = mix(col, vec3(1.0, 0.97, 0.9), flash);
    gColor = vec4(col, uOpacity);
    // View-space normal for crease lines; alpha 1 = takes ink, 0 = never inked (glow).
    gNormal = vec4(vn * 0.5 + 0.5, (1.0 - glow) * uOpacity * inkW);
  }
`;

export interface InkOptions {
  /** Unlit and never inked (eyes, fungus glow). */
  glow?: boolean;
  /** Strength of the crease lines inside this material, 0..1 (floors are drawn calm). */
  inkWeight?: number;
  /** < 1 draws see-through (the Wisp), without depth write. */
  opacity?: number;
}

/** A flat ink material in display-sRGB colour `hex`. */
export function inkMaterial(hex: number | string, opts: InkOptions = {}): THREE.ShaderMaterial {
  const opacity = opts.opacity ?? 1;
  const mat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: {
      uColor: { value: hexColor(hex) },
      uShadow: SHARED.uShadow,
      uLight: SHARED.uLight,
      uTerminator: SHARED.uTerminator,
      uGlow: { value: opts.glow ? 1 : 0 },
      uOpacity: { value: opacity },
      uFlash: { value: 0 },
      uInkWeight: { value: opts.inkWeight ?? 1 },
    },
    vertexShader: INK_VERT,
    fragmentShader: INK_FRAG,
    transparent: opacity < 1,
    depthWrite: opacity >= 1,
  });
  mat.name = `ink:${typeof hex === 'number' ? hex.toString(16) : hex}`;
  return mat;
}

/** Entries a palette material can hold. */
export const PALETTE_SIZE = 32;

export interface PaletteEntry {
  hex: string;
  /** Unlit and never inked. */
  glow: boolean;
  /** Crease line strength. */
  ink: number;
}

/**
 * One material for a whole model: each vertex carries a `role` index into a palette of colours (and
 * glow and ink weights), so every part draws in one call whatever colours it has, and recolouring a
 * role is a uniform change.
 */
export function paletteMaterial(entries: readonly PaletteEntry[], opacity = 1): THREE.ShaderMaterial {
  if (entries.length > PALETTE_SIZE) throw new Error(`palette of ${entries.length} entries is over ${PALETTE_SIZE}`);
  const m = inkMaterial(entries[0]?.hex ?? '#ff00ff', { opacity });
  const colors: THREE.Color[] = [];
  const glows: number[] = [];
  const inks: number[] = [];
  for (let i = 0; i < PALETTE_SIZE; i++) {
    const e = entries[i];
    colors.push(hexColor(e?.hex ?? '#ff00ff'));
    glows.push(e?.glow ? 1 : 0);
    inks.push(e?.ink ?? 1);
  }
  m.uniforms.uPalette = { value: colors };
  m.uniforms.uGlows = { value: glows };
  m.uniforms.uInks = { value: inks };
  m.defines = { ...(m.defines ?? {}), PALETTE: '', PALETTE_SIZE: String(PALETTE_SIZE) };
  m.userData.palette = entries.map((e) => ({ ...e }));
  return m;
}

/**
 * The instanced twin of an ink material: same colour and look uniforms, plus a per-instance white
 * flash read from the `instanceFlash` attribute (enemy batches).
 */
export function instancedInk(mat: THREE.Material): THREE.ShaderMaterial {
  const src = mat as THREE.ShaderMaterial;
  const m = src.clone();
  for (const k of ['uShadow', 'uLight', 'uTerminator']) if (src.uniforms[k]) m.uniforms[k] = src.uniforms[k];
  m.defines = { ...(m.defines ?? {}), INSTANCED_FLASH: '' };
  m.userData.role = src.userData.role;
  return m;
}

/** Set an ink material's colour (display sRGB). */
export function setInkColor(mat: THREE.Material, hex: number | string): void {
  const u = (mat as THREE.ShaderMaterial).uniforms?.uColor;
  if (u) hexColor(hex, u.value as THREE.Color);
}

/** White hit flash on an ink material, 0..1. */
export function setInkFlash(mat: THREE.Material, k: number): void {
  const u = (mat as THREE.ShaderMaterial).uniforms?.uFlash;
  if (u) u.value = k;
}

/**
 * A soft dark ellipse on the floor under an actor (Sable's grounding shadow). Draws into both
 * targets but leaves the normal buffer untouched (alpha 0 there), so it never makes ink lines.
 */
export function blobShadowMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: { uInk: { value: hexColor(LOOK.ink) }, uAlpha: { value: 0.42 } },
    vertexShader: /* glsl */ `
      out vec2 vUv;
      void main() {
        vUv = uv * 2.0 - 1.0;
        vec4 local = vec4(position, 1.0);
        #ifdef USE_INSTANCING
          local = instanceMatrix * local;
        #endif
        gl_Position = projectionMatrix * modelViewMatrix * local;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform vec3 uInk;
      uniform float uAlpha;
      in vec2 vUv;
      layout(location = 0) out vec4 gColor;
      layout(location = 1) out vec4 gNormal;
      void main() {
        float r = length(vUv);
        float a = (1.0 - smoothstep(0.7, 1.0, r)) * uAlpha;
        gColor = vec4(uInk, a);
        gNormal = vec4(0.0);
      }
    `,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
}

export interface InkPass {
  enabled: boolean;
  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera): void;
  setSize(width: number, height: number, pixelRatio: number): void;
  dispose(): void;
}

/**
 * Renders the scene into colour + normal + depth, then composites to the screen with ink lines:
 * silhouettes where depth steps, creases where the face normal turns.
 */
export function createInkPass(): InkPass {
  const target = new THREE.WebGLRenderTarget(4, 4, {
    count: 2,
    depthBuffer: true,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    generateMipmaps: false,
  });
  const depth = new THREE.DepthTexture(4, 4);
  depth.minFilter = THREE.NearestFilter;
  depth.magFilter = THREE.NearestFilter;
  target.depthTexture = depth;

  const mat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: {
      tColor: { value: target.textures[0] },
      tNormal: { value: target.textures[1] },
      tDepth: { value: depth },
      uTexel: { value: new THREE.Vector2(1, 1) },
      uPx: { value: 2 },
      uNear: { value: 1 },
      uFar: { value: 100 },
      uInk: { value: hexColor(LOOK.ink) },
      uVoid: { value: hexColor(LOOK.void) },
    },
    vertexShader: /* glsl */ `
      out vec2 vUv;
      void main() {
        vUv = position.xy * 0.5 + 0.5;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform sampler2D tColor;
      uniform sampler2D tNormal;
      uniform sampler2D tDepth;
      uniform vec2 uTexel;
      uniform float uPx;
      uniform float uNear;
      uniform float uFar;
      uniform vec3 uInk;
      uniform vec3 uVoid;
      in vec2 vUv;
      out vec4 outColor;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      float dist(vec2 uv) {
        float z = texture(tDepth, uv).x * 2.0 - 1.0;
        return (2.0 * uNear * uFar) / (uFar + uNear - z * (uFar - uNear));
      }
      void main() {
        vec4 src = texture(tColor, vUv);
        float rawDepth = texture(tDepth, vUv).x;
        vec3 c = rawDepth >= 1.0 ? uVoid : src.rgb;

        vec2 o = uTexel * max(1.0, uPx * 0.75);
        vec2 ox = vec2(o.x, 0.0);
        vec2 oy = vec2(0.0, o.y);
        // Silhouettes: second differences of inverse view distance. 1/z is linear across the screen
        // on any plane, so floors and walls seen edge-on draw nothing; only real steps in depth ink.
        float d = 1.0 / dist(vUv);
        float dl = 1.0 / dist(vUv - ox);
        float dr = 1.0 / dist(vUv + ox);
        float du = 1.0 / dist(vUv + oy);
        float dd = 1.0 / dist(vUv - oy);
        float step2 = max(abs(dl + dr - 2.0 * d), abs(du + dd - 2.0 * d));
        float sil = smoothstep(0.02, 0.05, step2 / d);

        // Creases: the face normal turns between neighbours. Only where both pixels take ink.
        vec4 n0 = texture(tNormal, vUv);
        vec4 nl = texture(tNormal, vUv - ox);
        vec4 nr = texture(tNormal, vUv + ox);
        vec4 nu = texture(tNormal, vUv + oy);
        vec4 nd = texture(tNormal, vUv - oy);
        vec3 a = n0.xyz * 2.0 - 1.0;
        float turn = 0.0;
        turn = max(turn, (1.0 - dot(a, nl.xyz * 2.0 - 1.0)) * nl.a);
        turn = max(turn, (1.0 - dot(a, nr.xyz * 2.0 - 1.0)) * nr.a);
        turn = max(turn, (1.0 - dot(a, nu.xyz * 2.0 - 1.0)) * nu.a);
        turn = max(turn, (1.0 - dot(a, nd.xyz * 2.0 - 1.0)) * nd.a);
        // Faces seen edge-on crowd many creases into a few pixels: fade them out there.
        float facing = smoothstep(0.12, 0.32, a.z);
        float crease = smoothstep(0.18, 0.32, turn) * n0.a * facing;

        // Glow pixels keep their outer silhouette but no inner lines.
        float inkable = min(1.0, 2.0 * max(n0.a, max(max(nl.a, nr.a), max(nu.a, nd.a))));
        float line = max(sil * inkable, crease);
        c = mix(c, uInk, clamp(line, 0.0, 1.0) * 0.92);

        // Paper: faint grain and a soft vignette into the dark.
        float grain = hash(floor(gl_FragCoord.xy / max(1.0, uPx * 0.6)));
        c += (grain - 0.5) * 0.022;
        vec2 q = vUv - 0.5;
        c *= 1.0 - 0.28 * smoothstep(0.35, 0.78, length(q * vec2(1.0, 0.8)));
        outColor = vec4(clamp(c, 0.0, 1.0), 1.0);
      }
    `,
    depthTest: false,
    depthWrite: false,
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const quad = new THREE.Mesh(geo, mat);
  quad.frustumCulled = false;
  const post = new THREE.Scene();
  post.add(quad);
  const postCam = new THREE.Camera();

  return {
    enabled: true,
    render(renderer, scene, camera) {
      if (!this.enabled) {
        renderer.setRenderTarget(null);
        renderer.setClearColor(LOOK.void, 1);
        renderer.clear();
        renderer.render(scene, camera);
        renderer.setClearColor(LOOK.void, 0);
        return;
      }
      mat.uniforms.uNear.value = camera.near;
      mat.uniforms.uFar.value = camera.far;
      renderer.setRenderTarget(target);
      renderer.clear();
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      renderer.render(post, postCam);
    },
    setSize(width, height, pixelRatio) {
      const w = Math.max(1, Math.floor(width * pixelRatio));
      const h = Math.max(1, Math.floor(height * pixelRatio));
      target.setSize(w, h);
      mat.uniforms.uTexel.value.set(1 / w, 1 / h);
      mat.uniforms.uPx.value = pixelRatio;
    },
    dispose() {
      target.dispose();
      depth.dispose();
      mat.dispose();
      geo.dispose();
    },
  };
}
