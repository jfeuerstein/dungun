/**
 * Enemies on screen, instanced: one InstancedMesh per (monster kind, mesh of its model), so a room of
 * forty enemies costs the same draw calls as one of each kind. Each enemy is posed on a shared rig
 * (a clone of the model: procedural animation of its named parts by attack state), and the rig's
 * mesh matrices are copied into the batches. Per-instance hit flash, death pop, grounding shadows
 * and health bars are instanced too.
 */
import * as THREE from 'three';
import type { Combat } from '../sim/combat/combat';
import type { Enemy } from '../sim/combat/types';
import { MONSTERS } from '../content/monsters';
import { blobShadowMaterial, COMFORT, instancedInk } from './look';
import { makeModel, part } from './models';

/** Enemies of one kind drawn at most. */
const CAPACITY = 64;
/** All enemies at most (shadows, bars). */
const TOTAL = 128;

interface Rest {
  obj: THREE.Object3D;
  p: THREE.Vector3;
  r: THREE.Euler;
  s: THREE.Vector3;
}

interface Batch {
  kind: string;
  rig: THREE.Object3D;
  model: THREE.Object3D;
  parts: Map<string, THREE.Object3D | null>;
  rest: Rest[];
  meshes: { src: THREE.Mesh; inst: THREE.InstancedMesh; flash: THREE.InstancedBufferAttribute }[];
  count: number;
}

interface Spring {
  wob: number;
  wobV: number;
  stamp: number;
}

/** Pull every non-glow palette colour of a material toward `hex` by `k`. */
function tintPalette(m: THREE.ShaderMaterial, hex: number, k: number): void {
  const pal = m.uniforms.uPalette?.value as THREE.Color[] | undefined;
  const glows = m.uniforms.uGlows?.value as number[] | undefined;
  if (!pal) return;
  const t = new THREE.Color(hex);
  pal.forEach((c, i) => {
    if (!glows || glows[i] < 0.5) c.lerp(t, k);
  });
}

const lerpAngle = (a: number, b: number, t: number): number => {
  let d = b - a;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return a + d * t;
};

const PART_NAMES = (() => {
  const n = ['body', 'shell', 'head', 'abdomen', 'sac', 'eye_L', 'eye_R', 'sack', 'mask', 'tail', 'arm_L', 'arm_R', 'cap', 'stem', 'crown'];
  for (let i = 0; i < 4; i++) n.push(`leg_L${i}`, `leg_R${i}`, `sac_${i}`);
  for (let i = 0; i < 6; i++) n.push(`seg${i}`);
  n.push('leg_FL', 'leg_FR', 'leg_BL', 'leg_BR', 'fin_L', 'fin_R');
  return n;
})();

export interface EnemyView {
  group: THREE.Group;
  update(combat: Combat, alpha: number, dt: number, camera: THREE.Camera): void;
  /** Kick an enemy's wobble spring (on hit). */
  kick(id: number, amount: number): void;
  dispose(): void;
}

export function createEnemyView(fx: THREE.Scene): EnemyView {
  const group = new THREE.Group();
  group.name = 'enemies';
  const batches = new Map<string, Batch>();
  const springs = new Map<number, Spring>();
  let t = 0;
  let frameNo = 0;

  const shadows = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), blobShadowMaterial(), TOTAL);
  shadows.frustumCulled = false;
  shadows.count = 0;
  group.add(shadows);
  const barGeo = new THREE.PlaneGeometry(1, 1);
  const barBg = new THREE.InstancedMesh(barGeo, new THREE.MeshBasicMaterial({ color: 0x16141c, depthTest: false, transparent: true, opacity: 0.85 }), TOTAL);
  const barFg = new THREE.InstancedMesh(barGeo, new THREE.MeshBasicMaterial({ color: 0xefe6d2, depthTest: false }), TOTAL);
  for (const b of [barBg, barFg]) {
    b.frustumCulled = false;
    b.count = 0;
  }
  barBg.renderOrder = 1;
  barFg.renderOrder = 2;
  fx.add(barBg, barFg);

  const m4 = new THREE.Matrix4();
  const v = new THREE.Vector3();
  const sc = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const inv = new THREE.Matrix4();

  /** Mutated monsters draw from their own batch, tinted toward violet (the mutation colour). */
  const batchFor = (kind: string, mutated: boolean): Batch => {
    const key = mutated ? `${kind}+m` : kind;
    let b = batches.get(key);
    if (b) return b;
    const def = MONSTERS[kind];
    const rig = new THREE.Group();
    const model = makeModel(def?.model ?? kind);
    rig.add(model);
    rig.updateMatrixWorld(true);
    const parts = new Map<string, THREE.Object3D | null>();
    for (const n of PART_NAMES) parts.set(n, part(model, n));
    const rest: Rest[] = [];
    model.traverse((o) => rest.push({ obj: o, p: o.position.clone(), r: o.rotation.clone(), s: o.scale.clone() }));
    const meshes: Batch['meshes'] = [];
    const matCache = new Map<THREE.Material, THREE.Material>();
    model.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || Array.isArray(mesh.material)) return;
      let mat = matCache.get(mesh.material);
      if (!mat) {
        mat = instancedInk(mesh.material);
        if (mutated) tintPalette(mat as THREE.ShaderMaterial, 0xb48ae8, 0.38);
        matCache.set(mesh.material, mat);
      }
      const inst = new THREE.InstancedMesh(mesh.geometry, mat, CAPACITY);
      const flash = new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY), 1);
      flash.setUsage(THREE.DynamicDrawUsage);
      inst.geometry = mesh.geometry.clone();
      inst.geometry.setAttribute('instanceFlash', flash);
      inst.frustumCulled = false;
      inst.count = 0;
      inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      group.add(inst);
      meshes.push({ src: mesh, inst, flash });
    });
    b = { kind, rig, model, parts, rest, meshes, count: 0 };
    batches.set(key, b);
    return b;
  };

  const animate = (b: Batch, e: Enemy, spring: Spring, dt: number): void => {
    const def = MONSTERS[e.kind];
    const P = (n: string): THREE.Object3D | null => b.parts.get(n) ?? null;
    const model = b.model;
    const moving = Math.sqrt(e.vx * e.vx + e.vz * e.vz);
    const ph = t * 6 + e.seed;
    spring.wobV += (-spring.wob * 180 - spring.wobV * 12) * dt;
    spring.wob += spring.wobV * dt;
    if (!def || def.archetype === 'dummy') {
      const sack = P('sack');
      if (sack) sack.rotation.x += spring.wob * 0.9;
      return;
    }
    const windK = e.state === 'windup' ? 1 - Math.max(0, e.t) / Math.max(0.01, def.windup) : 0;
    if (def.archetype === 'lunger') {
      // Gloop-like: hops while moving, squashes through the wind-up, stretches into the lunge.
      const hop = Math.abs(Math.sin(ph * 0.9)) * Math.min(1, moving / 1.5);
      let sy = 1 + hop * 0.12 - windK * 0.28;
      let sxz = 1 - hop * 0.05 + windK * 0.16;
      let sz = sxz;
      if (e.state === 'windup') model.rotation.z = Math.sin(t * 60) * 0.05 * windK;
      if (e.state === 'attack') {
        sy = 0.82;
        sxz = 1.0;
        sz = 1.35;
      }
      if (e.state === 'recover') {
        const k = Math.max(0, e.t) / def.recover;
        sy = 1 + Math.sin(k * 14) * 0.1 * k;
      }
      model.scale.set(sxz, sy + spring.wob * 0.3, sz);
      model.position.y = hop * 0.18;
    } else if (def.archetype === 'spitter') {
      // Stringer-like: legs scuttle, the abdomen rears through the wind-up and snaps on the shot.
      const run = Math.min(1, moving / 1.5);
      for (let i = 0; i < 4; i++) {
        const l = P(`leg_L${i}`);
        const r = P(`leg_R${i}`);
        const s = Math.sin(ph * 2.2 + i * 1.6) * 0.45 * run;
        if (l) l.rotation.y += s;
        if (r) r.rotation.y -= s;
      }
      const abd = P('abdomen');
      if (abd) abd.rotation.x += -windK * 0.7 + (e.state === 'attack' ? 0.4 : 0) + spring.wob * 0.5;
      const body = P('body');
      if (body) body.position.y += Math.abs(Math.sin(ph * 2.2)) * 0.03 * run + windK * 0.08;
    } else if (def.archetype === 'charger') {
      // Shellback: legs scuttle; it rocks back on its shell through the wind-up, then ducks and runs.
      const run = e.state === 'attack' ? 2 : Math.min(1, moving / 1.2);
      for (let i = 0; i < 3; i++) {
        const l = P(`leg_L${i}`);
        const r = P(`leg_R${i}`);
        const sw = Math.sin(ph * 3 + i * 2.1) * 0.5 * run;
        if (l) l.rotation.y += sw;
        if (r) r.rotation.y -= sw;
      }
      model.rotation.x = -windK * 0.35 + (e.state === 'attack' ? 0.15 : 0);
      const shell = P('shell');
      if (shell) shell.position.y += windK * 0.06 + spring.wob * 0.05;
    } else if (def.archetype === 'phaser') {
      // Wisp: floats and sways; arms rise through the wind-up.
      model.position.y = 0.15 + Math.sin(t * 2.6 + e.seed) * 0.08;
      const tail = P('tail');
      if (tail) tail.rotation.z += Math.sin(t * 3 + e.seed) * 0.25;
      for (const n of ['arm_L', 'arm_R']) {
        const a = P(n);
        if (a) a.rotation.x += -windK * 1.4;
      }
    } else if (def.archetype === 'bomber') {
      // Boomtoad: hops; the throat sac and body swell through the wind-up until it bursts.
      const hop = Math.abs(Math.sin((t * 3.2 + e.seed) * Math.PI)) * Math.min(1, moving / 1.5);
      model.position.y = hop * 0.25;
      const sac = P('sac');
      const swell = 1 + windK * 0.9 + (e.state === 'windup' ? Math.sin(t * 40) * 0.05 * windK : 0);
      if (sac) sac.scale.multiplyScalar(swell);
      model.scale.set(1 + windK * 0.25, 1 + windK * 0.2 - hop * 0.05 + spring.wob * 0.2, 1 + windK * 0.25);
    } else if (def.archetype === 'zapper') {
      // Sparkeel: floats and undulates along its segments; fins buzz through the wind-up.
      model.position.y = Math.sin(t * 2 + e.seed) * 0.06;
      // seg0 and seg1 share the neck pivot (seg0 swings the whole eel): the wave runs seg1..seg5.
      for (let i = 1; i < 6; i++) {
        const sgm = P(`seg${i}`);
        if (sgm) sgm.rotation.y += Math.sin(t * 5 - i * 0.9 + e.seed) * 0.22 * (1 - windK * 0.7);
      }
      for (const n of ['fin_L', 'fin_R']) {
        const f = P(n);
        if (f) f.rotation.z += Math.sin(t * 60) * 0.3 * windK;
      }
    }
  };

  return {
    group,
    update(combat, alpha, dt, camera) {
      t += dt;
      frameNo++;
      for (const b of batches.values()) b.count = 0;
      let ns = 0;
      let nb = 0;
      for (const e of combat.enemies) {
        // Phased-out Wisps draw as ghosts (trophyFxView), not as bodies.
        if (e.phased) continue;
        const b = batchFor(e.kind, e.mutation !== null);
        if (b.count >= CAPACITY) continue;
        let spring = springs.get(e.id);
        if (!spring) {
          spring = { wob: 0, wobV: 0, stamp: 0 };
          springs.set(e.id, spring);
        }
        spring.stamp = frameNo;
        // Reset the shared rig to rest, then pose it for this enemy.
        for (const r of b.rest) {
          r.obj.position.copy(r.p);
          r.obj.rotation.copy(r.r);
          r.obj.scale.copy(r.s);
        }
        const x = e.px + (e.x - e.px) * alpha;
        const z = e.pz + (e.z - e.pz) * alpha;
        b.rig.position.set(x, 0, z);
        b.rig.rotation.set(0, lerpAngle(e.pfacing, e.facing, alpha), 0);
        const base = MONSTERS[e.kind]?.scale ?? 1;
        b.rig.scale.set(base, base, base);
        animate(b, e, spring, dt);
        let shadowK = 1;
        if (e.alive && e.spawnT > 0) {
          // Emerging: rises out of the floor.
          const k = 1 - Math.min(1, e.spawnT / 0.6);
          b.rig.scale.set(base * (0.3 + 0.7 * k), base * k, base * (0.3 + 0.7 * k));
          b.rig.position.y = -0.4 * (1 - k);
          shadowK = k;
        }
        if (!e.alive) {
          // Death: a quick swell, then shrink into the floor.
          const k = Math.min(1, e.deadT / 0.35);
          const s = k < 0.25 ? 1 + k * 0.8 : Math.max(0.001, 1.2 * (1 - (k - 0.25) / 0.75));
          b.rig.scale.set(s * base, s * (1 - k * 0.5) * base, s * base);
          shadowK = Math.max(0, 1 - k);
        }
        b.rig.updateMatrixWorld(true);
        const flash = e.flash > 0 ? Math.min(1, e.flash / 0.1) * 0.85 * COMFORT.flash : 0;
        for (const m of b.meshes) {
          m.inst.setMatrixAt(b.count, m.src.matrixWorld);
          m.flash.setX(b.count, flash);
        }
        b.count++;
        if (ns < TOTAL && shadowK > 0) {
          const r = e.radius * 2.4 * shadowK * (e.dummy ? 1 : 1);
          m4.compose(v.set(x, 0.01, z), q.identity(), sc.set(r, 1, r * 0.8));
          shadows.setMatrixAt(ns++, m4);
        }
        if (e.alive && !e.dummy && e.hp < e.maxHp && nb < TOTAL) {
          const k = Math.max(0, e.hp / e.maxHp);
          v.set(x, 1.25 + e.radius, z);
          m4.compose(v, camera.quaternion, sc.set(0.74, 0.12, 1));
          barBg.setMatrixAt(nb, m4);
          // The fill shrinks toward the left end of the bar.
          inv.makeTranslation(-0.34 * (1 - k), 0, 0.001);
          m4.compose(v, camera.quaternion, sc.set(1, 1, 1)).multiply(inv).scale(sc.set(0.68 * k, 0.06, 1));
          barFg.setMatrixAt(nb, m4);
          nb++;
        }
      }
      for (const b of batches.values()) {
        for (const m of b.meshes) {
          m.inst.count = b.count;
          m.inst.instanceMatrix.needsUpdate = true;
          m.flash.needsUpdate = true;
        }
      }
      shadows.count = ns;
      shadows.instanceMatrix.needsUpdate = true;
      barBg.count = barFg.count = nb;
      barBg.instanceMatrix.needsUpdate = true;
      barFg.instanceMatrix.needsUpdate = true;
      for (const [id, s] of springs) if (s.stamp !== frameNo) springs.delete(id);
    },
    kick(id, amount) {
      const s = springs.get(id);
      if (s) s.wobV += amount;
    },
    dispose() {
      fx.remove(barBg, barFg);
    },
  };
}
