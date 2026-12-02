/**
 * Trophy effects, drawn uninked over the world like the other effects (fxView):
 *
 * - floor zones: goo trails (green; crackling yellow when Conduct electrifies them), webs (lilac),
 *   electrified lines (yellow). Enemy webs are hazards, so they draw in the telegraph layer, in the
 *   reserved colour, faint. A zone narrows as it runs out.
 * - decoys: a slime blob, or a pale afterimage.
 * - tethers between webbed enemies, lightning arcs, explosions, blink and web-yank lines.
 * - phased-out Wisps as pale ghosts (the enemy view skips them).
 * - enemy bursts (Boomtoad) as rings and flashes in the reserved colour.
 */
import * as THREE from 'three';
import type { Combat } from '../sim/combat/combat';
import type { SimEvent } from '../sim/types';
import { TELEGRAPH_COLOR } from './fxView';

const ZONE_COLORS = { goo: 0x9be07a, web: 0xd2c4ee, shock: 0xf3ee6a } as const;
const CHARGED = 0xf3ee6a;
const MAX_ZONES = 48;
const MAX_SEGS = 160;
const MAX_FLASH = 10;

interface Timed {
  mesh: THREE.Mesh;
  t: number;
  max: number;
  alive: boolean;
  r: number;
}

export interface TrophyFxView {
  event(e: SimEvent): void;
  update(combat: Combat, alpha: number, dt: number, camera: THREE.Camera): void;
  dispose(): void;
}

export function createTrophyFxView(fx: THREE.Scene, telegraphs: THREE.Scene): TrophyFxView {
  const added: THREE.Object3D[] = [];
  const addedT: THREE.Object3D[] = [];
  const add = (o: THREE.Object3D, toTelegraphs = false): void => {
    (toTelegraphs ? telegraphs : fx).add(o);
    (toTelegraphs ? addedT : added).push(o);
  };
  const flat = (mat: THREE.Material, order: number): THREE.Material => {
    mat.depthTest = false;
    mat.depthWrite = false;
    mat.transparent = true;
    mat.userData.order = order;
    return mat;
  };

  // Strip: a unit quad on the floor from z = 0 to z = 1, scaled to (width, 1, length) and yawed.
  const stripGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0, 0.5);
  const capGeo = new THREE.CircleGeometry(0.5, 16).rotateX(-Math.PI / 2);

  const zoneBody = new Map<string, THREE.InstancedMesh>();
  const zoneCap = new Map<string, THREE.InstancedMesh>();
  const zoneMat = (color: number, opacity: number): THREE.MeshBasicMaterial => flat(new THREE.MeshBasicMaterial({ color, opacity }), 2) as THREE.MeshBasicMaterial;
  for (const [kind, color, opacity] of [
    ['goo', ZONE_COLORS.goo, 0.38],
    ['gooCharged', CHARGED, 0.55],
    ['web', ZONE_COLORS.web, 0.3],
    ['shock', ZONE_COLORS.shock, 0.5],
    ['enemyWeb', TELEGRAPH_COLOR, 0.2],
  ] as const) {
    const mat = zoneMat(color, opacity);
    const body = new THREE.InstancedMesh(stripGeo, mat, MAX_ZONES);
    const cap = new THREE.InstancedMesh(capGeo, mat, MAX_ZONES * 2);
    for (const m of [body, cap]) {
      m.frustumCulled = false;
      m.count = 0;
      m.renderOrder = kind === 'enemyWeb' ? 9 : 1;
      add(m, kind === 'enemyWeb');
    }
    zoneBody.set(kind, body);
    zoneCap.set(kind, cap);
  }

  // Line segments (tethers, arcs, blink and yank lines): instanced strips with colours.
  const segs = new THREE.InstancedMesh(stripGeo, flat(new THREE.MeshBasicMaterial({ color: 0xffffff, opacity: 0.9 }), 8), MAX_SEGS);
  segs.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_SEGS * 3), 3);
  segs.frustumCulled = false;
  segs.renderOrder = 8;
  add(segs);
  interface Line {
    x0: number;
    z0: number;
    x1: number;
    z1: number;
    t: number;
    max: number;
    color: number;
    width: number;
    jag: number;
    seed: number;
  }
  const lines: Line[] = [];

  // Flashes and rings for explosions and shockwaves (player colours in fx, enemy in telegraphs).
  const discGeo = new THREE.CircleGeometry(1, 28).rotateX(-Math.PI / 2);
  const ringGeo = new THREE.RingGeometry(0.88, 1, 36).rotateX(-Math.PI / 2);
  const makeFlashes = (toTelegraphs: boolean): Timed[] => {
    const list: Timed[] = [];
    for (let i = 0; i < MAX_FLASH; i++) {
      const m = new THREE.Mesh(i % 2 === 0 ? discGeo : ringGeo, flat(new THREE.MeshBasicMaterial({ color: 0xffffff }), 7));
      m.visible = false;
      m.renderOrder = toTelegraphs ? 15 : 7;
      add(m, toTelegraphs);
      list.push({ mesh: m, t: 0, max: 0.3, alive: false, r: 1 });
    }
    return list;
  };
  const flashes = makeFlashes(false);
  const enemyFlashes = makeFlashes(true);
  const flash = (list: Timed[], disc: boolean, x: number, z: number, r: number, color: number, max: number): void => {
    for (let i = disc ? 0 : 1; i < list.length; i += 2) {
      const f = list[i];
      if (f.alive) continue;
      f.alive = true;
      f.t = 0;
      f.max = max;
      f.r = r;
      (f.mesh.material as THREE.MeshBasicMaterial).color.setHex(color);
      f.mesh.position.set(x, 0.06, z);
      f.mesh.visible = true;
      return;
    }
  };

  // Decoys and ghosts.
  const slimeGeo = new THREE.SphereGeometry(0.42, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2);
  const ghostGeo = new THREE.ConeGeometry(0.32, 1.1, 8).translate(0, 0.75, 0);
  const decoyMeshes: THREE.Mesh[] = [];
  for (let i = 0; i < 6; i++) {
    const m = new THREE.Mesh(slimeGeo, flat(new THREE.MeshBasicMaterial({ color: ZONE_COLORS.goo, opacity: 0.6 }), 3));
    m.visible = false;
    m.renderOrder = 3;
    add(m);
    decoyMeshes.push(m);
  }
  const ghosts = new THREE.InstancedMesh(ghostGeo, flat(new THREE.MeshBasicMaterial({ color: 0xbfe8f2, opacity: 0.28 }), 3), 32);
  ghosts.frustumCulled = false;
  ghosts.count = 0;
  ghosts.renderOrder = 3;
  add(ghosts);

  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const v = new THREE.Vector3();
  const sc = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const col = new THREE.Color();
  let time = 0;
  let nSeg = 0;
  const counts = new Map<string, number>();
  const anchors = new Map<number, { x: number; z: number }>();

  const strip = (mesh: THREE.InstancedMesh, i: number, x0: number, z0: number, x1: number, z1: number, width: number, y: number): void => {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.sqrt(dx * dx + dz * dz);
    q.setFromAxisAngle(up, Math.atan2(dx, dz));
    m4.compose(v.set(x0, y, z0), q, sc.set(width, 1, Math.max(0.001, len)));
    mesh.setMatrixAt(i, m4);
  };
  const seg = (x0: number, z0: number, x1: number, z1: number, width: number, color: number, y = 0.7): void => {
    if (nSeg >= MAX_SEGS) return;
    strip(segs, nSeg, x0, z0, x1, z1, width, y);
    segs.setColorAt(nSeg, col.setHex(color));
    nSeg++;
  };

  return {
    event(e) {
      switch (e.type) {
        case 'arc':
          lines.push({ x0: e.x0, z0: e.z0, x1: e.x1, z1: e.z1, t: 0, max: 0.14, color: e.color, width: 0.07, jag: 0.28, seed: Math.random() * 100 });
          break;
        case 'zap':
          lines.push({ x0: e.x0, z0: e.z0, x1: e.x1, z1: e.z1, t: 0, max: 0.16, color: TELEGRAPH_COLOR, width: 0.12, jag: 0.35, seed: Math.random() * 100 });
          break;
        case 'blink':
          lines.push({ x0: e.x0, z0: e.z0, x1: e.x1, z1: e.z1, t: 0, max: 0.25, color: 0xbfe8f2, width: 0.3, jag: 0, seed: 0 });
          break;
        case 'yank':
          lines.push({ x0: e.x0, z0: e.z0, x1: e.x1, z1: e.z1, t: 0, max: 0.3, color: ZONE_COLORS.web, width: 0.05, jag: 0, seed: 0 });
          break;
        case 'explode':
          flash(flashes, true, e.x, e.z, e.radius, e.color, 0.22);
          flash(flashes, false, e.x, e.z, e.radius, e.color, 0.3);
          break;
        case 'shockwave':
          if (e.enemy) {
            flash(enemyFlashes, true, e.x, e.z, e.radius, TELEGRAPH_COLOR, 0.25);
            flash(enemyFlashes, false, e.x, e.z, e.radius, TELEGRAPH_COLOR, 0.35);
          } else {
            flash(flashes, false, e.x, e.z, e.radius, e.color, 0.3);
          }
          break;
        default:
          break;
      }
    },
    update(combat, _alpha, dt, camera) {
      time += dt;
      // Zones.
      counts.clear();
      for (const z of combat.zones) {
        if (!z.alive) continue;
        const kind = z.kind === 'goo' && z.charged > 0 ? 'gooCharged' : z.kind;
        const body = zoneBody.get(kind);
        const cap = zoneCap.get(kind);
        if (!body || !cap) continue;
        const n = counts.get(kind) ?? 0;
        if (n >= MAX_ZONES) continue;
        counts.set(kind, n + 1);
        const left = 1 - z.t / z.time;
        const flicker = z.kind === 'shock' || kind === 'gooCharged' ? 0.8 + 0.4 * Math.sin(time * 40 + n) : 1;
        const w = z.width * (0.35 + 0.65 * Math.min(1, left * 2.5)) * flicker;
        strip(body, n, z.x0, z.z0, z.x1, z.z1, w, 0.02 + n * 0.0005);
        m4.compose(v.set(z.x0, 0.02, z.z0), q.identity(), sc.set(w, 1, w));
        cap.setMatrixAt(n * 2, m4);
        m4.compose(v.set(z.x1, 0.02, z.z1), q.identity(), sc.set(w, 1, w));
        cap.setMatrixAt(n * 2 + 1, m4);
      }
      for (const [kind, body] of zoneBody) {
        const n = counts.get(kind) ?? 0;
        body.count = n;
        body.instanceMatrix.needsUpdate = true;
        const cap = zoneCap.get(kind);
        if (cap) {
          cap.count = n * 2;
          cap.instanceMatrix.needsUpdate = true;
        }
      }

      // Tethers between webbed enemies (each to the first of its web).
      nSeg = 0;
      anchors.clear();
      for (const e of combat.enemies) {
        if (!e.alive || e.tetherT <= 0) continue;
        const a = anchors.get(e.web);
        if (!a) anchors.set(e.web, e);
        else seg(a.x, a.z, e.x, e.z, 0.04 + 0.03 * Math.min(1, e.tetherT), ZONE_COLORS.web, 0.6);
      }
      // Lightning and lines.
      for (let i = lines.length - 1; i >= 0; i--) {
        const l = lines[i];
        l.t += dt;
        if (l.t >= l.max) {
          lines.splice(i, 1);
          continue;
        }
        const k = 1 - l.t / l.max;
        if (l.jag <= 0) {
          seg(l.x0, l.z0, l.x1, l.z1, l.width * k, l.color, 0.5);
          continue;
        }
        // A jagged bolt, re-drawn every frame so it crackles.
        const n = 5;
        const dx = l.x1 - l.x0;
        const dz = l.z1 - l.z0;
        const len = Math.sqrt(dx * dx + dz * dz) || 1;
        const px = -dz / len;
        const pz = dx / len;
        let ax = l.x0;
        let az = l.z0;
        for (let j = 1; j <= n; j++) {
          const f = j / n;
          const off = j === n ? 0 : (Math.sin(l.seed + j * 12.9 + time * 70) * l.jag);
          const bx = l.x0 + dx * f + px * off;
          const bz = l.z0 + dz * f + pz * off;
          seg(ax, az, bx, bz, l.width * (0.6 + 0.4 * k), l.color, 0.8);
          ax = bx;
          az = bz;
        }
      }
      segs.count = nSeg;
      segs.instanceMatrix.needsUpdate = true;
      if (segs.instanceColor) segs.instanceColor.needsUpdate = true;

      // Flashes.
      for (const list of [flashes, enemyFlashes]) {
        for (const f of list) {
          if (!f.alive) continue;
          f.t += dt;
          const k = f.t / f.max;
          if (k >= 1) {
            f.alive = false;
            f.mesh.visible = false;
            continue;
          }
          const grow = f.mesh.geometry === discGeo ? 0.6 + 0.4 * k : 0.4 + 0.75 * (1 - (1 - k) * (1 - k));
          f.mesh.scale.set(f.r * grow, 1, f.r * grow);
          (f.mesh.material as THREE.MeshBasicMaterial).opacity = (f.mesh.geometry === discGeo ? 0.45 : 0.9) * (1 - k);
        }
      }

      // Decoys.
      let di = 0;
      for (const d of combat.decoys) {
        if (!d.alive || di >= decoyMeshes.length) continue;
        const m = decoyMeshes[di++];
        const k = 1 - d.t / d.time;
        const wob = 1 + Math.sin(time * 8 + di) * 0.06;
        m.visible = true;
        m.position.set(d.x, 0, d.z);
        if (d.look === 0) {
          m.geometry = slimeGeo;
          m.scale.set(wob, (0.8 + 0.2 * k) / wob, wob);
          (m.material as THREE.MeshBasicMaterial).color.setHex(ZONE_COLORS.goo);
        } else {
          m.geometry = ghostGeo;
          m.scale.setScalar(1);
          (m.material as THREE.MeshBasicMaterial).color.setHex(0xefe6d2);
        }
        (m.material as THREE.MeshBasicMaterial).opacity = 0.55 * Math.min(1, k * 3);
      }
      for (let i = di; i < decoyMeshes.length; i++) decoyMeshes[i].visible = false;

      // Phased Wisps.
      let ng = 0;
      for (const e of combat.enemies) {
        if (!e.alive || !e.phased || ng >= 32) continue;
        m4.compose(v.set(e.x, 0.15 + Math.sin(time * 3 + e.seed) * 0.08, e.z), q.identity(), sc.set(1, 1, 1));
        ghosts.setMatrixAt(ng++, m4);
      }
      ghosts.count = ng;
      ghosts.instanceMatrix.needsUpdate = true;
      void camera;
    },
    dispose() {
      for (const o of added) fx.remove(o);
      for (const o of addedT) telegraphs.remove(o);
    },
  };
}
