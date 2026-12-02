/**
 * The player on screen: the model, its weapon in hand, a grounding shadow, and procedural animation
 * of the named parts (walk cycle from speed, idle breath, dodge lean and squash, attack poses set
 * by the combat view). Reads sim state, never writes it.
 */
import * as THREE from 'three';
import type { Player } from '../sim/player';
import { blobShadowMaterial } from './look';
import { makeModel, part } from './models';

export interface PlayerView {
  root: THREE.Group;
  /** The model, for attack poses. */
  model: THREE.Object3D;
  /** Interpolated, animated update. `alpha` blends the last two sim steps. */
  update(p: Player, alpha: number, dt: number): void;
  /** Swap the weapon(s) in hand. */
  setWeapon(right: string | null, left: string | null): void;
  /** Pose overrides for the current attack, 0..1 each (set by the combat view every frame). */
  pose: { swingR: number; swingL: number; raise: number; draw: number; squash: number };
}

const lerpAngle = (a: number, b: number, t: number): number => {
  let d = b - a;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return a + d * t;
};

export function createPlayerView(): PlayerView {
  const root = new THREE.Group();
  root.name = 'player';
  const model = makeModel('player', true);
  root.add(model);
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.7), blobShadowMaterial());
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.01;
  root.add(shadow);

  const body = part(model, 'body');
  const head = part(model, 'head');
  const cape = part(model, 'cape');
  const armL = part(model, 'arm_L');
  const armR = part(model, 'arm_R');
  const legL = part(model, 'leg_L');
  const legR = part(model, 'leg_R');
  const sockR = part(model, 'socket_hand_R');
  const sockL = part(model, 'socket_hand_L');
  const bodyY = body?.position.y ?? 0.45;

  let weaponR: THREE.Object3D | null = null;
  let weaponL: THREE.Object3D | null = null;
  let phase = 0;
  let breath = 0;
  let lean = 0;

  const view: PlayerView = {
    root,
    model,
    pose: { swingR: 0, swingL: 0, raise: 0, draw: 0, squash: 0 },
    setWeapon(right, left) {
      if (weaponR) weaponR.removeFromParent();
      if (weaponL) weaponL.removeFromParent();
      weaponR = right ? makeModel(right) : null;
      weaponL = left ? makeModel(left) : null;
      // Weapons are authored upright with the grip at the origin; a hanging hand points them forward.
      if (weaponR && sockR) {
        weaponR.rotation.x = Math.PI / 2;
        sockR.add(weaponR);
      }
      if (weaponL && sockL) {
        weaponL.rotation.x = Math.PI / 2;
        weaponL.scale.x = -1;
        sockL.add(weaponL);
      }
    },
    update(p, alpha, dt) {
      const x = p.px + (p.x - p.px) * alpha;
      const z = p.pz + (p.z - p.pz) * alpha;
      root.position.set(x, 0, z);
      model.rotation.y = lerpAngle(p.pfacing, p.facing, alpha);

      const speed = Math.sqrt(p.vx * p.vx + p.vz * p.vz);
      const dodging = p.dodgeT > 0;
      const run = Math.min(1, speed / 5);
      phase += dt * (4 + 7 * run);
      breath += dt * 2.2;
      const swing = Math.sin(phase) * 0.75 * run;
      if (legL) legL.rotation.x = swing;
      if (legR) legR.rotation.x = -swing;
      const pose = view.pose;
      if (armL) {
        armL.rotation.x = -swing * 0.8 - pose.swingL * 1.6 - pose.raise * 2.2 - pose.draw * 1.4;
        armL.rotation.z = -pose.swingL * 0.5;
      }
      if (armR) {
        armR.rotation.x = swing * 0.8 - pose.swingR * 1.6 - pose.raise * 2.6 - pose.draw * 1.5;
        armR.rotation.z = pose.swingR * 0.5 + pose.draw * 0.3;
      }
      const bob = Math.abs(Math.sin(phase)) * 0.05 * run + Math.sin(breath) * 0.012 * (1 - run);
      lean += ((dodging ? 0.55 : run * 0.12) - lean) * Math.min(1, dt * 18);
      if (body) {
        body.position.y = bodyY + bob - pose.squash * 0.08;
        body.rotation.x = lean;
        body.scale.set(1 + pose.squash * 0.12, 1 - pose.squash * 0.15, 1 + pose.squash * 0.12);
      }
      if (head) head.rotation.x = -lean * 0.4;
      if (cape) cape.rotation.x = -(run * 0.5 + (dodging ? 0.6 : 0)) - Math.sin(phase * 2) * 0.05 * run;
      model.scale.setScalar(1);
      if (dodging) model.scale.set(0.92, 1.0, 1.12);
      shadow.scale.setScalar(dodging ? 1.15 : 1);
    },
  };
  return view;
}
