/**
 * Campfire flames: a few flickering tongues and a warm pool of light on each campfire, drawn in the
 * uninked effects layer. Gold and cream only: red-orange belongs to enemy telegraphs.
 */
import * as THREE from 'three';
import type { Room } from '../sim/room';

const OUTER = 0xf2cf5e;
const INNER = 0xfff1c4;
const POOL = 0xe3b54a;

/** Tongues per fire: [x, z, height, radius, phase]. */
const TONGUES: readonly (readonly [number, number, number, number, number])[] = [
  [0, 0, 0.95, 0.26, 0],
  [0.16, 0.08, 0.62, 0.17, 1.7],
  [-0.15, 0.06, 0.7, 0.18, 3.1],
  [0.02, -0.15, 0.55, 0.15, 4.4],
];

export interface FlameView {
  readonly group: THREE.Group;
  update(dt: number): void;
  dispose(): void;
}

export function createFlameView(fx: THREE.Scene, room: Room): FlameView {
  const group = new THREE.Group();
  group.name = 'flames';
  const cone = new THREE.ConeGeometry(1, 1, 6, 1).translate(0, 0.5, 0);
  const disc = new THREE.CircleGeometry(1, 24).rotateX(-Math.PI / 2);
  const outer = new THREE.MeshBasicMaterial({ color: OUTER, transparent: true, opacity: 0.9, depthWrite: false });
  const inner = new THREE.MeshBasicMaterial({ color: INNER, transparent: true, opacity: 0.95, depthWrite: false });
  const pool = new THREE.MeshBasicMaterial({ color: POOL, transparent: true, opacity: 0.09, depthWrite: false, blending: THREE.AdditiveBlending });
  const tongues: { mesh: THREE.Mesh; h: number; r: number; phase: number }[] = [];
  for (const p of room.props) {
    if (p.kind !== 'campfire') continue;
    const glow = new THREE.Mesh(disc, pool);
    glow.position.set(p.x, 0.02, p.z);
    glow.scale.setScalar(1.5);
    glow.renderOrder = 1;
    group.add(glow);
    for (const [dx, dz, h, r, phase] of TONGUES) {
      const o = new THREE.Mesh(cone, outer);
      o.position.set(p.x + dx, 0.12, p.z + dz);
      o.renderOrder = 2;
      const i = new THREE.Mesh(cone, inner);
      i.position.set(0, 0.02, 0.02);
      i.scale.set(0.5, 0.6, 0.5);
      i.renderOrder = 3;
      o.add(i);
      group.add(o);
      tongues.push({ mesh: o, h, r, phase });
    }
  }
  fx.add(group);
  let t = 0;
  return {
    group,
    update(dt) {
      t += dt;
      for (const tg of tongues) {
        // Two incommensurate wobbles read as a flicker rather than a pulse.
        const k = 1 + 0.16 * Math.sin(t * 9.1 + tg.phase) + 0.08 * Math.sin(t * 23.7 + tg.phase * 2.3);
        tg.mesh.scale.set(tg.r * (1.05 - 0.1 * (k - 1)), tg.h * k, tg.r * (1.05 - 0.1 * (k - 1)));
        tg.mesh.rotation.y = t * 0.6 + tg.phase;
      }
    },
    dispose() {
      fx.remove(group);
      cone.dispose();
      disc.dispose();
      outer.dispose();
      inner.dispose();
      pool.dispose();
    },
  };
}
