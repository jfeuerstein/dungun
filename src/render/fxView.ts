/**
 * Effects: never inked, drawn over the world. Player shots and their trails, melee arcs, slam
 * shockwaves and the hammer's charge ring, hit sparks and dust, damage numbers. Enemy telegraphs
 * and enemy shots draw in their own scene, last, in the reserved red-orange (docs/ART.md).
 *
 * Everything is pooled: instanced meshes for shots and particles, small mesh pools for arcs, rings
 * and telegraphs, a DOM pool for numbers.
 */
import * as THREE from 'three';
import type { Combat } from '../sim/combat/combat';
import { PROJ_LOOK } from '../sim/combat/types';

/** The one colour no player effect may use: enemy telegraphs and enemy attacks. */
export const TELEGRAPH_COLOR = 0xff5a26;

/** Player effect colours (element colours come with trophies). */
export const FX = {
  bone: 0xefe6d2,
  teal: 0x7fc8b0,
  gold: 0xe3b54a,
  dust: 0xb8ab98,
};

const MAX_PARTICLES = 256;
const MAX_ARCS = 6;
const MAX_RINGS = 6;
const MAX_NUMBERS = 24;

interface Particle {
  alive: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  max: number;
  size: number;
  color: THREE.Color;
}

interface Timed {
  mesh: THREE.Mesh;
  t: number;
  max: number;
  alive: boolean;
}

export interface FxView {
  update(combat: Combat, alpha: number, dt: number, camera: THREE.Camera, playerPos: THREE.Vector3): void;
  burst(x: number, y: number, z: number, n: number, color: number, speed: number, size?: number, life?: number): void;
  strike(x: number, z: number, dx: number, dz: number, reach: number, halfArc: number, side: number): void;
  shockwave(x: number, z: number, radius: number, color?: number): void;
  number(x: number, y: number, z: number, amount: number, big: boolean): void;
  dispose(): void;
}

export function createFxView(fx: THREE.Scene, telegraphs: THREE.Scene, uiRoot: HTMLElement, project: (v: THREE.Vector3) => { x: number; y: number }): FxView {
  // --- Shots ---
  const arrowGeo = new THREE.OctahedronGeometry(1, 0);
  arrowGeo.scale(0.07, 0.07, 0.42);
  const arrows = new THREE.InstancedMesh(arrowGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false }), 320);
  arrows.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(320 * 3), 3);
  arrows.frustumCulled = false;
  arrows.renderOrder = 5;
  const trailGeo = new THREE.PlaneGeometry(1, 1);
  trailGeo.rotateX(-Math.PI / 2);
  trailGeo.translate(0, 0, 0.5);
  const trails = new THREE.InstancedMesh(trailGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.4, depthTest: false, depthWrite: false }), 320);
  trails.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(320 * 3), 3);
  trails.frustumCulled = false;
  trails.renderOrder = 4;
  fx.add(trails, arrows);
  const spitGeo = new THREE.IcosahedronGeometry(1, 1);
  const spits = new THREE.InstancedMesh(spitGeo, new THREE.MeshBasicMaterial({ color: TELEGRAPH_COLOR, depthTest: false }), 128);
  spits.frustumCulled = false;
  spits.renderOrder = 20;
  const spitCore = new THREE.InstancedMesh(spitGeo, new THREE.MeshBasicMaterial({ color: 0x2a0f08, depthTest: false }), 128);
  spitCore.frustumCulled = false;
  spitCore.renderOrder = 21;
  telegraphs.add(spits, spitCore);

  // --- Particles (camera-facing quads) ---
  const pGeo = new THREE.PlaneGeometry(1, 1);
  const pMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthTest: false, depthWrite: false });
  const parts = new THREE.InstancedMesh(pGeo, pMat, MAX_PARTICLES);
  parts.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PARTICLES * 3), 3);
  parts.frustumCulled = false;
  parts.renderOrder = 6;
  fx.add(parts);
  const particles: Particle[] = [];
  for (let i = 0; i < MAX_PARTICLES; i++) particles.push({ alive: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, max: 1, size: 0.1, color: new THREE.Color() });

  // --- Melee arcs, shockwave rings, the charge ring ---
  const arcs: Timed[] = [];
  for (let i = 0; i < MAX_ARCS; i++) {
    const m = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: FX.bone, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide }));
    m.renderOrder = 7;
    m.visible = false;
    fx.add(m);
    arcs.push({ mesh: m, t: 0, max: 0.13, alive: false });
  }
  const ringGeo = new THREE.RingGeometry(0.86, 1, 40);
  ringGeo.rotateX(-Math.PI / 2);
  const rings: Timed[] = [];
  for (let i = 0; i < MAX_RINGS; i++) {
    const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: FX.bone, transparent: true, depthTest: false, depthWrite: false }));
    m.renderOrder = 7;
    m.visible = false;
    fx.add(m);
    rings.push({ mesh: m, t: 0, max: 0.3, alive: false });
  }
  const chargeGeo = new THREE.RingGeometry(0.9, 1, 40);
  chargeGeo.rotateX(-Math.PI / 2);
  const chargeRing = new THREE.Mesh(chargeGeo, new THREE.MeshBasicMaterial({ color: FX.gold, transparent: true, opacity: 0.8, depthTest: false, depthWrite: false }));
  const chargeFill = new THREE.Mesh(new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: FX.gold, transparent: true, opacity: 0.18, depthTest: false, depthWrite: false }));
  chargeRing.renderOrder = 3;
  chargeFill.renderOrder = 3;
  fx.add(chargeFill, chargeRing);

  // --- Telegraphs ---
  const tLineGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0, 0.5);
  const tCircGeo = new THREE.CircleGeometry(1, 36).rotateX(-Math.PI / 2);
  interface TMesh {
    bg: THREE.Mesh;
    fill: THREE.Mesh;
    edge: THREE.Mesh;
  }
  const tMeshes: TMesh[] = [];
  const tBgMat = new THREE.MeshBasicMaterial({ color: TELEGRAPH_COLOR, transparent: true, opacity: 0.2, depthTest: false, depthWrite: false });
  const tFillMat = new THREE.MeshBasicMaterial({ color: TELEGRAPH_COLOR, transparent: true, opacity: 0.5, depthTest: false, depthWrite: false });
  const tEdgeMat = new THREE.MeshBasicMaterial({ color: TELEGRAPH_COLOR, transparent: true, opacity: 0.95, depthTest: false, depthWrite: false });

  // --- Damage numbers (DOM) ---
  const numLayer = document.createElement('div');
  numLayer.style.cssText = 'position:absolute;inset:0;pointer-events:none;overflow:hidden';
  uiRoot.appendChild(numLayer);
  interface Num {
    el: HTMLDivElement;
    alive: boolean;
    t: number;
    pos: THREE.Vector3;
    big: boolean;
  }
  const nums: Num[] = [];
  for (let i = 0; i < MAX_NUMBERS; i++) {
    const el = document.createElement('div');
    el.style.cssText = 'position:absolute;left:0;top:0;font:900 15px ui-rounded,system-ui,sans-serif;color:#efe6d2;text-shadow:0 2px 0 #16141c,1px 0 0 #16141c,-1px 0 0 #16141c,0 -1px 0 #16141c;display:none;will-change:transform';
    numLayer.appendChild(el);
    nums.push({ el, alive: false, t: 0, pos: new THREE.Vector3(), big: false });
  }

  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const v = new THREE.Vector3();
  const s = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const arcGeos = new Map<string, THREE.BufferGeometry>();
  const tint = new THREE.Color();
  const trailTeal = new THREE.Color(FX.teal);
  let time = 0;

  const view: FxView = {
    burst(x, y, z, n, color, speed, size = 0.12, life = 0.4) {
      let made = 0;
      for (const p of particles) {
        if (made >= n) break;
        if (p.alive) continue;
        made++;
        const a = Math.random() * Math.PI * 2;
        const sp = speed * (0.4 + Math.random() * 0.8);
        p.alive = true;
        p.x = x;
        p.y = y;
        p.z = z;
        p.vx = Math.cos(a) * sp;
        p.vz = Math.sin(a) * sp;
        p.vy = speed * (0.4 + Math.random() * 0.9);
        p.life = p.max = life * (0.7 + Math.random() * 0.6);
        p.size = size * (0.7 + Math.random() * 0.6);
        p.color.setHex(color);
      }
    },
    strike(x, z, dx, dz, reach, halfArc, side) {
      const a = arcs.find((x2) => !x2.alive) ?? arcs[0];
      a.alive = true;
      a.t = 0;
      const key = `${reach.toFixed(2)}:${halfArc.toFixed(2)}`;
      let geo = arcGeos.get(key);
      if (!geo) {
        geo = new THREE.RingGeometry(reach * 0.35, reach, 18, 1, -halfArc, halfArc * 2);
        geo.rotateX(-Math.PI / 2);
        arcGeos.set(key, geo);
      }
      a.mesh.geometry = geo;
      a.mesh.position.set(x, 0.55, z);
      // Ring angle 0 is +x; rotate so the arc's middle points along (dx, dz).
      a.mesh.rotation.set(0, -Math.atan2(dz, dx), 0);
      a.mesh.scale.set(1, 1, side ? 1 : -1);
      a.mesh.visible = true;
    },
    shockwave(x, z, radius, color = FX.bone) {
      const r = rings.find((x2) => !x2.alive) ?? rings[0];
      r.alive = true;
      r.t = 0;
      r.max = 0.32;
      r.mesh.userData.radius = radius;
      (r.mesh.material as THREE.MeshBasicMaterial).color.setHex(color);
      r.mesh.position.set(x, 0.05, z);
      r.mesh.visible = true;
    },
    number(x, y, z, amount, big) {
      const n = nums.find((x2) => !x2.alive) ?? nums[0];
      n.alive = true;
      n.t = 0;
      n.big = big;
      n.pos.set(x + (Math.random() - 0.5) * 0.4, y, z);
      n.el.textContent = String(Math.round(amount));
      n.el.style.fontSize = big ? '22px' : '15px';
      n.el.style.color = big ? '#e3b54a' : '#efe6d2';
      n.el.style.display = 'block';
    },
    update(combat, alpha, dt, camera, _playerPos) {
      time += dt;
      // Shots.
      let na = 0;
      let ns = 0;
      for (const pr of combat.projectiles) {
        if (!pr.alive) continue;
        const x = pr.px + (pr.x - pr.px) * alpha;
        const z = pr.pz + (pr.z - pr.pz) * alpha;
        if (pr.team === 'player') {
          // Shape from the shot (arrow, shard), colour from the build (frame, then trophy).
          const k = pr.look === PROJ_LOOK.arrow ? 1 : 0.6;
          const yaw = Math.atan2(pr.vx, pr.vz);
          q.setFromAxisAngle(up, yaw);
          m4.compose(v.set(x, 0.75, z), q, s.set(k * (pr.damage > 25 ? 1.4 : 1), k, k));
          arrows.setMatrixAt(na, m4);
          tint.setHex(pr.color);
          arrows.setColorAt(na, tint);
          const sp = Math.sqrt(pr.vx * pr.vx + pr.vz * pr.vz);
          m4.compose(v.set(x, 0.74, z), q.setFromAxisAngle(up, yaw + Math.PI), s.set(0.07 * k, 1, Math.min(1.6, sp * 0.06) * k));
          trails.setMatrixAt(na, m4);
          trails.setColorAt(na, pr.color === FX.bone ? trailTeal : tint);
          na++;
        } else {
          const r = pr.radius;
          m4.compose(v.set(x, 0.6, z), q.identity(), s.set(r, r, r));
          spits.setMatrixAt(ns, m4);
          m4.compose(v.set(x, 0.6 + r * 0.6, z), q, s.set(r * 0.45, r * 0.45, r * 0.45));
          spitCore.setMatrixAt(ns, m4);
          ns++;
        }
      }
      arrows.count = na;
      trails.count = na;
      spits.count = ns;
      spitCore.count = ns;
      arrows.instanceMatrix.needsUpdate = true;
      trails.instanceMatrix.needsUpdate = true;
      if (arrows.instanceColor) arrows.instanceColor.needsUpdate = true;
      if (trails.instanceColor) trails.instanceColor.needsUpdate = true;
      spits.instanceMatrix.needsUpdate = true;
      spitCore.instanceMatrix.needsUpdate = true;

      // Particles.
      let np = 0;
      for (const p of particles) {
        if (!p.alive) continue;
        p.life -= dt;
        if (p.life <= 0) {
          p.alive = false;
          continue;
        }
        p.vy -= 14 * dt;
        p.x += p.vx * dt;
        p.y = Math.max(0.03, p.y + p.vy * dt);
        p.z += p.vz * dt;
        const k = p.life / p.max;
        const sz = p.size * (0.4 + 0.6 * k);
        m4.compose(v.set(p.x, p.y, p.z), camera.quaternion, s.set(sz, sz, sz));
        parts.setMatrixAt(np, m4);
        parts.setColorAt(np, p.color);
        np++;
      }
      parts.count = np;
      parts.instanceMatrix.needsUpdate = true;
      if (parts.instanceColor) parts.instanceColor.needsUpdate = true;

      // Arcs and rings.
      for (const a of arcs) {
        if (!a.alive) continue;
        a.t += dt;
        const k = a.t / a.max;
        if (k >= 1) {
          a.alive = false;
          a.mesh.visible = false;
          continue;
        }
        (a.mesh.material as THREE.MeshBasicMaterial).opacity = 0.85 * (1 - k);
        const sc = 0.85 + 0.25 * k;
        a.mesh.scale.x = sc;
        a.mesh.scale.z = Math.sign(a.mesh.scale.z || 1) * sc;
      }
      for (const r of rings) {
        if (!r.alive) continue;
        r.t += dt;
        const k = r.t / r.max;
        if (k >= 1) {
          r.alive = false;
          r.mesh.visible = false;
          continue;
        }
        const rad = (r.mesh.userData.radius as number) * (0.35 + 0.75 * (1 - (1 - k) * (1 - k)));
        r.mesh.scale.set(rad, 1, rad);
        (r.mesh.material as THREE.MeshBasicMaterial).opacity = 0.9 * (1 - k);
      }

      // The hammer's charge ring at the slam point.
      const a = combat.attack;
      const slam = combat.frame.slam;
      if (slam && a.slamValid && a.charge > 0) {
        const k = Math.min(1, a.charge / slam.charge);
        const pulse = k >= 1 ? 1 + Math.sin(time * 30) * 0.04 : 1;
        chargeRing.visible = chargeFill.visible = true;
        chargeRing.position.set(a.slamX, 0.04, a.slamZ);
        chargeFill.position.set(a.slamX, 0.035, a.slamZ);
        chargeRing.scale.setScalar(slam.radius * pulse);
        chargeFill.scale.setScalar(slam.radius * k);
        (chargeFill.material as THREE.MeshBasicMaterial).opacity = 0.12 + 0.2 * k;
      } else {
        chargeRing.visible = chargeFill.visible = false;
      }

      // Telegraphs.
      let ti = 0;
      for (const tg of combat.telegraphs) {
        if (!tg.alive) continue;
        let tm = tMeshes[ti];
        if (!tm) {
          tm = { bg: new THREE.Mesh(tLineGeo, tBgMat), fill: new THREE.Mesh(tLineGeo, tFillMat), edge: new THREE.Mesh(tLineGeo, tEdgeMat) };
          tm.bg.renderOrder = 10;
          tm.fill.renderOrder = 11;
          tm.edge.renderOrder = 12;
          telegraphs.add(tm.bg, tm.fill, tm.edge);
          tMeshes.push(tm);
        }
        const k = Math.min(1, tg.t / tg.time);
        if (tg.shape === 'line') {
          tm.bg.geometry = tm.fill.geometry = tm.edge.geometry = tLineGeo;
          const yaw = Math.atan2(tg.dx, tg.dz);
          for (const m of [tm.bg, tm.fill, tm.edge]) {
            m.position.set(tg.x, 0.03, tg.z);
            m.rotation.set(0, yaw, 0);
          }
          tm.bg.scale.set(tg.width, 1, tg.length);
          if (tg.lane) {
            // A charge under way: the rest of its path stays marked, without the filling warning.
            tm.bg.visible = true;
            tm.fill.visible = tm.edge.visible = false;
            ti++;
            continue;
          }
          // A live beam (Sparkeel fence) is solid and crackles; a warning fills up over its wind-up.
          tm.fill.material = tg.active ? tEdgeMat : tFillMat;
          tm.fill.scale.set(tg.active ? tg.width * (0.8 + 0.4 * Math.sin(time * 50)) : tg.width, 1, tg.active ? tg.length : tg.length * k);
          // A bright tip line racing to the end: the moment it lands is readable.
          tm.edge.scale.set(tg.width, 1, 0.08);
          tm.edge.position.set(tg.x + tg.dx * tg.length * k, 0.031, tg.z + tg.dz * tg.length * k);
        } else {
          tm.bg.geometry = tm.fill.geometry = tm.edge.geometry = tCircGeo;
          for (const m of [tm.bg, tm.fill, tm.edge]) {
            m.position.set(tg.x, 0.03, tg.z);
            m.rotation.set(0, 0, 0);
          }
          tm.bg.scale.set(tg.length, 1, tg.length);
          tm.fill.scale.set(tg.length * k, 1, tg.length * k);
          tm.edge.scale.set(0, 0, 0);
        }
        tm.bg.visible = tm.fill.visible = tm.edge.visible = true;
        ti++;
      }
      for (let i = ti; i < tMeshes.length; i++) tMeshes[i].bg.visible = tMeshes[i].fill.visible = tMeshes[i].edge.visible = false;

      // Damage numbers rise and fade.
      for (const n of nums) {
        if (!n.alive) continue;
        n.t += dt;
        const life = n.big ? 0.8 : 0.6;
        if (n.t >= life) {
          n.alive = false;
          n.el.style.display = 'none';
          continue;
        }
        v.copy(n.pos);
        v.y += n.t * 1.6;
        const sp = project(v);
        const pop = n.t < 0.08 ? 1 + (0.08 - n.t) * 6 : 1;
        n.el.style.transform = `translate(${sp.x}px, ${sp.y}px) translate(-50%, -50%) scale(${pop})`;
        n.el.style.opacity = String(1 - Math.max(0, (n.t - life * 0.5) / (life * 0.5)));
      }
    },
    dispose() {
      numLayer.remove();
      fx.remove(trails, arrows, parts, chargeFill, chargeRing, ...arcs.map((a) => a.mesh), ...rings.map((r) => r.mesh));
      telegraphs.remove(spits, spitCore);
      for (const tm of tMeshes) telegraphs.remove(tm.bg, tm.fill, tm.edge);
    },
  };
  return view;
}
