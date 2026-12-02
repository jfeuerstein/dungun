/**
 * Trophy drops on the floor: the bone token, bobbing and turning, in a light beam whose colour says
 * the tier (white, gold for Pristine, violet for mutated, crimson for relics; never the telegraph
 * red-orange). A new drop pops up out of the floor.
 */
import * as THREE from 'three';
import type { Drop, DropTier } from '../sim/run';
import { makeModel } from './models';

export const TIER_HEX: Record<DropTier, number> = { white: 0xefe6d2, gold: 0xe3b54a, violet: 0xb48ae8, red: 0xd43a6a };

interface Slot {
  root: THREE.Group;
  token: THREE.Object3D;
  beam: THREE.Mesh;
  glow: THREE.Mesh;
  id: number;
}

export interface DropView {
  update(drops: readonly Drop[], dt: number): void;
  dispose(): void;
}

export function createDropView(scene: THREE.Scene, fx: THREE.Scene): DropView {
  const beamGeo = new THREE.CylinderGeometry(0.1, 0.32, 4, 10, 1, true).translate(0, 2, 0);
  const glowGeo = new THREE.CircleGeometry(0.6, 20).rotateX(-Math.PI / 2);
  const slots: Slot[] = [];
  let time = 0;

  const make = (): Slot => {
    const root = new THREE.Group();
    const token = makeModel('trophy_drop');
    root.add(token);
    scene.add(root);
    const beam = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.32, depthWrite: false, depthTest: false, side: THREE.DoubleSide }));
    beam.renderOrder = 2;
    const glow = new THREE.Mesh(glowGeo, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.35, depthWrite: false, depthTest: false }));
    glow.renderOrder = 1;
    fx.add(beam, glow);
    return { root, token, beam, glow, id: -1 };
  };

  return {
    update(drops, dt) {
      time += dt;
      while (slots.length < drops.length) slots.push(make());
      slots.forEach((s, i) => {
        const d = drops[i];
        const on = d !== undefined;
        s.root.visible = s.beam.visible = s.glow.visible = on;
        if (!d) return;
        s.id = d.id;
        const pop = Math.min(1, d.t / 0.35);
        const ease = 1 - (1 - pop) * (1 - pop);
        s.root.position.set(d.x, 0.15 + Math.sin(time * 2.4 + d.id) * 0.08 + (1 - ease) * -0.4, d.z);
        s.token.rotation.y = time * 1.6 + d.id;
        s.root.scale.setScalar(0.4 + 0.8 * ease);
        const color = TIER_HEX[d.tier];
        (s.beam.material as THREE.MeshBasicMaterial).color.setHex(color);
        (s.glow.material as THREE.MeshBasicMaterial).color.setHex(color);
        (s.beam.material as THREE.MeshBasicMaterial).opacity = (d.tier === 'white' ? 0.22 : 0.38) * ease * (0.85 + 0.15 * Math.sin(time * 5 + d.id));
        s.beam.position.set(d.x, 0, d.z);
        s.glow.position.set(d.x, 0.03, d.z);
        s.glow.scale.setScalar(0.8 + 0.2 * Math.sin(time * 3 + d.id));
      });
    },
    dispose() {
      for (const s of slots) {
        scene.remove(s.root);
        fx.remove(s.beam, s.glow);
      }
    },
  };
}
