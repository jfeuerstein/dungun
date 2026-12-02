/**
 * Model registry: Blender glTF models where they exist (assets/models, listed by the manifests the
 * Blender scripts write), primitive stand-ins (standins.ts) everywhere else, behind one API.
 *
 * Every model is consolidated on load: one palette material for the whole model (its `pal_<role>`
 * colours from the manifest, display sRGB) and one mesh per named part, each vertex carrying its
 * role index. A part draws in one call however many colours it has. `makeModel(name)` returns a
 * fresh instance whose named parts can be found with `part(obj, name)` and animated by code.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { hexColor, paletteMaterial, type PaletteEntry } from './look';
import { STANDINS, type Shape, type StandinSpec } from './standins';

export interface ModelEntry {
  name: string;
  file: string;
  size: [number, number, number];
  tris: number;
  parts: string[];
  sockets: string[];
  roles: Record<string, string>;
}

const manifests = import.meta.glob<ModelEntry[]>('../../assets/models/manifest.*.json', { eager: true, import: 'default' });
const urls = import.meta.glob<string>('../../assets/models/*.glb', { eager: true, query: '?url', import: 'default' });

const ENTRIES = new Map<string, ModelEntry>();
for (const list of Object.values(manifests)) for (const e of list) ENTRIES.set(e.name, e);

function urlFor(name: string): string | null {
  const e = ENTRIES.get(name);
  const file = e?.file.split('/').pop() ?? `${name}.glb`;
  for (const [path, url] of Object.entries(urls)) if (path.endsWith('/' + file)) return url;
  return null;
}

/** Roles drawn unlit and never inked. */
const GLOW_ROLES = new Set(['pal_glow']);
/** Roles drawn with lighter crease lines, so the ground stays calm under the action (docs/ART.md). */
const CALM_ROLES: Record<string, number> = { pal_floor: 0.55, pal_floor_alt: 0.55 };
/** Roles drawn see-through, per model (the Wisp is half transparent). */
const TRANSLUCENT: Record<string, number> = { 'wisp:pal_body': 0.55 };

const templates = new Map<string, THREE.Object3D>();
/** Where each loaded model came from, for the debug panel and tests. */
export const modelSource = new Map<string, 'glb' | 'standin'>();

/** A stand-in piece's placeholder material: just carries its role and colour until consolidation. */
function tagMaterial(role: string, hex: string): THREE.Material {
  const m = new THREE.MeshBasicMaterial();
  m.name = role;
  m.userData.hex = hex;
  return m;
}

/** Non-indexed, position + flat per-face normal only: what the ink material expects. */
export function flatGeometry(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const out = g.index ? g.toNonIndexed() : g;
  for (const attr of Object.keys(out.attributes)) if (attr !== 'position') out.deleteAttribute(attr);
  out.computeVertexNormals();
  if (out !== g) g.dispose();
  return out;
}

function shapeGeometry(s: Shape): THREE.BufferGeometry {
  return flatGeometry(rawShape(s));
}

function rawShape(s: Shape): THREE.BufferGeometry {
  switch (s.kind) {
    case 'box':
      return new THREE.BoxGeometry(s.w, s.h, s.d);
    case 'cyl':
      return new THREE.CylinderGeometry(s.rTop, s.rBottom, s.h, s.segs ?? 8);
    case 'cone':
      return new THREE.ConeGeometry(s.r, s.h, s.segs ?? 8);
    case 'sphere': {
      const g = new THREE.IcosahedronGeometry(s.r, 1);
      g.scale(s.sx ?? 1, s.sy ?? 1, s.sz ?? 1);
      return g;
    }
  }
}

function buildStandin(name: string, spec: StandinSpec): THREE.Object3D {
  const root = new THREE.Group();
  root.name = name;
  const byName = new Map<string, THREE.Object3D>();
  for (const p of spec.parts) {
    const part = new THREE.Group();
    part.name = p.name;
    part.position.set(...p.pivot);
    const pieces = [{ at: p.at, shape: p.shape, role: p.role }, ...(p.extra ?? [])];
    for (const piece of pieces) {
      const mesh = new THREE.Mesh(shapeGeometry(piece.shape), tagMaterial(piece.role, spec.roles[piece.role] ?? '#ff00ff'));
      mesh.position.set(...piece.at);
      mesh.name = `${p.name}_mesh`;
      part.add(mesh);
    }
    (p.parent ? byName.get(p.parent) : root)?.add(part);
    byName.set(p.name, part);
  }
  for (const s of spec.sockets ?? []) {
    const o = new THREE.Object3D();
    o.name = s.name;
    o.position.set(...s.at);
    byName.get(s.parent)?.add(o);
  }
  return root;
}

/** glTF base colours are linear; the game authors colours in display sRGB. */
function linearToHex(c: THREE.Color): string {
  const tmp = c.clone().convertLinearToSRGB();
  return '#' + tmp.getHexString();
}

function adoptGltf(name: string, scene: THREE.Object3D): THREE.Object3D {
  const entry = ENTRIES.get(name);
  scene.name = name;
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const tag = (m: THREE.Material): THREE.Material => {
      const role = m.name && m.name.startsWith('pal_') ? m.name.replace(/\.\d+$/, '') : 'pal_misc';
      const std = m as THREE.MeshStandardMaterial;
      return tagMaterial(role, entry?.roles[role] ?? (std.color ? linearToHex(std.color) : '#ff00ff'));
    };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(tag) : tag(mesh.material);
  });
  return scene;
}

/**
 * One palette material per model, one mesh per named part (plus one per see-through role). Meshes
 * that are not parts themselves merge into the nearest named ancestor, in its own space.
 */
function consolidate(name: string, root: THREE.Object3D, owners: ReadonlySet<string>): THREE.Object3D {
  root.updateMatrixWorld(true);
  const entries: PaletteEntry[] = [];
  const index = new Map<string, number>();
  const roleIndex = (role: string, hex: string): number => {
    let i = index.get(role);
    if (i === undefined) {
      i = entries.length;
      index.set(role, i);
      entries.push({ hex, glow: GLOW_ROLES.has(role), ink: CALM_ROLES[role] ?? 1 });
    }
    return i;
  };
  const meshes: THREE.Mesh[] = [];
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
  });
  const pieces = new Map<THREE.Object3D, Map<number, THREE.BufferGeometry[]>>();
  const inv = new THREE.Matrix4();
  const rel = new THREE.Matrix4();
  for (const mesh of meshes) {
    let owner: THREE.Object3D = mesh;
    while (owner !== root && !owners.has(owner.name) && owner.parent) owner = owner.parent;
    const mat = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.Material;
    const role = mat.name || 'pal_misc';
    const idx = roleIndex(role, (mat.userData.hex as string | undefined) ?? '#ff00ff');
    const g = flatGeometry(mesh.geometry.clone());
    inv.copy(owner.matrixWorld).invert();
    rel.multiplyMatrices(inv, mesh.matrixWorld);
    g.applyMatrix4(rel);
    const n = g.getAttribute('position').count;
    g.setAttribute('role', new THREE.BufferAttribute(new Float32Array(n).fill(idx), 1));
    const opacity = TRANSLUCENT[`${name}:${role}`] ?? 1;
    const byOpacity = pieces.get(owner) ?? new Map<number, THREE.BufferGeometry[]>();
    const list = byOpacity.get(opacity) ?? [];
    list.push(g);
    byOpacity.set(opacity, list);
    pieces.set(owner, byOpacity);
  }
  const solid = paletteMaterial(entries);
  const clear = new Map<number, THREE.ShaderMaterial>();
  const materialFor = (opacity: number): THREE.ShaderMaterial => {
    if (opacity >= 1) return solid;
    let m = clear.get(opacity);
    if (!m) {
      m = paletteMaterial(entries, opacity);
      clear.set(opacity, m);
    }
    return m;
  };
  // Drop the original meshes (named-part meshes keep their node and take the merged geometry).
  for (const mesh of meshes) {
    if (pieces.has(mesh)) continue;
    const parent = mesh.parent;
    if (!parent) continue;
    for (const child of [...mesh.children]) parent.attach(child);
    parent.remove(mesh);
  }
  for (const [owner, byOpacity] of pieces) {
    // A part that is itself a mesh but holds only see-through pieces keeps its node with no geometry.
    if ((owner as THREE.Mesh).isMesh && !byOpacity.has(1)) {
      const om = owner as THREE.Mesh;
      om.geometry.dispose();
      om.geometry = emptyGeometry();
      om.material = solid;
    }
    for (const [opacity, list] of byOpacity) {
      const merged = mergeGeometries(list, false);
      for (const g of list) g.dispose();
      if (!merged) continue;
      const mat = materialFor(opacity);
      if ((owner as THREE.Mesh).isMesh && opacity >= 1) {
        const om = owner as THREE.Mesh;
        om.geometry.dispose();
        om.geometry = merged;
        om.material = mat;
      } else {
        const m = new THREE.Mesh(merged, mat);
        m.name = `${owner.name}_mesh${opacity < 1 ? '_clear' : ''}`;
        owner.add(m);
      }
    }
  }
  return root;
}

function emptyGeometry(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(0), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(0), 3));
  g.setAttribute('role', new THREE.BufferAttribute(new Float32Array(0), 1));
  return g;
}

/** Named parts of a model: from its manifest, else its stand-in spec. */
function ownersOf(name: string): Set<string> {
  const e = ENTRIES.get(name);
  const out = new Set<string>([name]);
  if (e) for (const p of e.parts) out.add(p);
  const spec = STANDINS[name];
  if (spec) for (const p of spec.parts) out.add(p.name);
  return out;
}

let forceStandins = false;
/** Draw stand-ins even where Blender models exist (?standins). */
export function setForceStandins(on: boolean): void {
  forceStandins = on;
}

/** Load every model in `names` (GLB where present, stand-in otherwise). Safe to call repeatedly. */
export async function loadModels(names: readonly string[]): Promise<void> {
  const loader = new GLTFLoader();
  await Promise.all(
    names.map(async (name) => {
      if (templates.has(name)) return;
      const url = forceStandins ? null : urlFor(name);
      if (url) {
        try {
          const gltf = await loader.loadAsync(url);
          templates.set(name, consolidate(name, adoptGltf(name, gltf.scene), ownersOf(name)));
          modelSource.set(name, 'glb');
          return;
        } catch (_e) {
          /* fall through to the stand-in */
        }
      }
      const spec = STANDINS[name];
      if (!spec) throw new Error(`no model or stand-in for '${name}'`);
      templates.set(name, consolidate(name, buildStandin(name, spec), ownersOf(name)));
      modelSource.set(name, 'standin');
    }),
  );
}

/** A new instance of a loaded model. Materials are shared with the template unless `ownMaterials`. */
export function makeModel(name: string, ownMaterials = false): THREE.Object3D {
  const t = templates.get(name);
  if (!t) throw new Error(`model '${name}' not loaded`);
  const o = t.clone(true);
  if (ownMaterials) {
    const cache = new Map<THREE.Material, THREE.Material>();
    o.traverse((c) => {
      const mesh = c as THREE.Mesh;
      if (!mesh.isMesh) return;
      const own = (m: THREE.Material): THREE.Material => {
        let n = cache.get(m);
        if (!n) {
          n = m.clone();
          n.userData.role = m.userData.role;
          const u = (m as THREE.ShaderMaterial).uniforms;
          const nu = (n as THREE.ShaderMaterial).uniforms;
          // Keep the shared look uniforms shared; copy the per-material ones.
          if (u && nu) for (const k of ['uShadow', 'uLight', 'uTerminator']) if (u[k]) nu[k] = u[k];
          cache.set(m, n);
        }
        return n;
      };
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(own) : own(mesh.material);
    });
  }
  return o;
}

/** A named part of a model instance (or null). */
export function part(obj: THREE.Object3D, name: string): THREE.Object3D | null {
  return obj.getObjectByName(name) ?? null;
}

/** Every distinct material of an instance. */
export function modelMaterials(obj: THREE.Object3D): THREE.Material[] {
  const out = new Set<THREE.Material>();
  obj.traverse((c) => {
    const mesh = c as THREE.Mesh;
    if (!mesh.isMesh) return;
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) out.add(m);
  });
  return [...out];
}

/** Model footprint from the manifest, or measured from the template. */
export function modelSize(name: string): [number, number, number] {
  const e = ENTRIES.get(name);
  if (e) return e.size;
  const t = templates.get(name);
  if (!t) return [1, 1, 1];
  const b = new THREE.Box3().setFromObject(t);
  return [b.max.x - b.min.x, b.max.z - b.min.z, b.max.y - b.min.y];
}

export { hexColor };
