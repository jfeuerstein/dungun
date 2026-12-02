/**
 * One playable world: the sim and every view of it. `step()` advances the sim one tick and collects
 * its events; `render()` draws the interpolated state and plays the frame's feedback: sound, camera
 * shake, sparks, damage numbers, attack poses.
 */
import * as THREE from 'three';
import type { AudioEngine } from '../audio/engine';
import type { Haptics } from './haptics';
import { FRAMES } from '../content/frames';
import { feel } from '../sim/constants';
import type { RoomDef } from '../sim/room';
import { Sim } from '../sim/sim';
import type { InputFrame, SimEvent } from '../sim/types';
import { createEnemyView, type EnemyView } from '../render/enemyView';
import { createFxView, FX, type FxView } from '../render/fxView';
import { createPlayerView, type PlayerView } from '../render/playerView';
import { buildRoomView, type RoomView } from '../render/roomView';
import type { View } from '../render/view';

export interface World {
  sim: Sim;
  /** Events since the last render (all steps of the frame). */
  readonly frameEvents: SimEvent[];
  step(input: InputFrame): void;
  render(alpha: number, dt: number): void;
  setFrame(id: string): void;
  dispose(): void;
}

export interface WorldOptions {
  seed: number;
  room: RoomDef;
  frame?: string;
  waves?: boolean;
  roster?: readonly string[];
  perf?: boolean;
}

/** Sound ids for each frame's attack. */
const ATTACK_SOUND: Record<string, string> = { longbow: 'bow_release', daggers: 'dagger_swish', warhammer: 'hammer_slam' };

export function createWorld(view: View, audio: AudioEngine, haptics: Haptics, uiRoot: HTMLElement, opts: WorldOptions): World {
  const sim = new Sim({ seed: opts.seed, room: opts.room, frame: opts.frame, waves: opts.waves, roster: opts.roster, perf: opts.perf });
  const roomView: RoomView = buildRoomView(sim.room);
  view.scene.add(roomView.group);
  const pv: PlayerView = createPlayerView();
  view.scene.add(pv.root);
  const ev: EnemyView = createEnemyView(view.fx);
  view.scene.add(ev.group);
  const tmp = new THREE.Vector3();
  const project = (v: THREE.Vector3): { x: number; y: number } => {
    tmp.copy(v).project(view.cam.camera);
    return { x: (tmp.x * 0.5 + 0.5) * view.width, y: (-tmp.y * 0.5 + 0.5) * view.height };
  };
  const fx: FxView = createFxView(view.fx, view.telegraphs, uiRoot, project);
  view.cam.reset(sim.room, sim.player.x, sim.player.z);
  const frameEvents: SimEvent[] = [];
  const playerPos = new THREE.Vector3();

  const applyFrameModels = (): void => {
    const f = sim.combat.frame;
    pv.setWeapon(f.models.right, f.models.left);
  };
  applyFrameModels();

  // Attack pose impulses, decaying each frame.
  const pose = { swingR: 0, swingL: 0, draw: 0, squash: 0 };
  let charging = false;
  let frameShake = 0;

  const feedback = (e: SimEvent): void => {
    const c = sim.combat;
    switch (e.type) {
      case 'dodgeStart':
        audio.play('dodge', { gain: 0.8 });
        haptics.tick();
        fx.burst(e.x, 0.1, e.z, 6, FX.dust, 2.5, 0.16, 0.35);
        break;
      case 'dodgeDenied':
        break;
      case 'bump':
        frameShake = Math.max(frameShake, 0.05);
        break;
      case 'shoot':
        audio.play(ATTACK_SOUND[e.frame] ?? 'bow_release', { gain: 0.7 });
        pose.draw = 1;
        break;
      case 'strike':
        audio.play('dagger_swish', { gain: 0.6, rate: e.side ? 1.06 : 0.96 });
        fx.strike(e.x, e.z, e.dx, e.dz, e.reach, e.halfArc, e.side);
        if (e.side) pose.swingR = 1;
        else pose.swingL = 1;
        break;
      case 'slam':
        audio.play('hammer_slam', { gain: 1 });
        fx.shockwave(e.x, e.z, e.radius * 1.15, FX.bone);
        fx.burst(e.x, 0.1, e.z, 22, FX.dust, 5, 0.2, 0.55);
        pose.swingR = 1.2;
        pose.squash = 1;
        frameShake += c.loadoutFeel.shake;
        haptics.tick(true);
        break;
      case 'hit': {
        const fp = c.feels[e.feel] ?? c.feels[0];
        for (const fam of fp.sound.slice(0, 3)) audio.play(`impact_${fam}`, { gain: e.dummy ? 0.6 : 0.85, rate: fp.soundRate });
        if (sim.combat.frame.rule !== 'charge') frameShake += fp.shake;
        fx.burst(e.x, 0.6, e.z, e.killed ? 4 : 5, FX.bone, 3.2, 0.1, 0.25);
        fx.number(e.x, 1.2, e.z, e.amount, e.amount >= 30);
        ev.kick(e.enemy, e.dummy ? 6 : 3);
        break;
      }
      case 'kill':
        audio.play('enemy_die', { gain: 0.8 });
        haptics.tick();
        fx.burst(e.x, 0.4, e.z, 14, e.kind === 'gloop' ? 0x7cc47a : 0xc8b8e0, 4, 0.16, 0.5);
        break;
      case 'projEnd':
        if (e.wall && e.team === 'player') fx.burst(e.x, 0.7, e.z, 3, FX.dust, 2, 0.08, 0.2);
        break;
      case 'telegraph':
        audio.play('telegraph', { gain: 0.5 });
        break;
      case 'stagger':
        audio.play('impact_thunk', { gain: 0.5, rate: 0.8 });
        break;
      case 'hurt':
        audio.play('player_hurt', { gain: 1 });
        haptics.tick(true);
        frameShake += 0.22;
        fx.burst(e.x, 0.7, e.z, 10, FX.bone, 3.5, 0.14, 0.35);
        break;
      case 'down':
        frameShake += 0.3;
        break;
      default:
        break;
    }
  };

  return {
    sim,
    frameEvents,
    step(input) {
      sim.step(input);
      for (const e of sim.events) frameEvents.push(e);
    },
    setFrame(id) {
      if (!FRAMES[id]) return;
      sim.setFrame(id);
      applyFrameModels();
    },
    render(alpha, dt) {
      frameShake = 0;
      for (const e of frameEvents) feedback(e);
      frameEvents.length = 0;
      if (frameShake > 0) view.cam.shake(Math.min(feel.SHAKE_CAP, frameShake), feel.SHAKE_TIME);

      // Hammer charge sound once per charge.
      const a = sim.combat.attack;
      const chargingNow = sim.combat.frame.rule === 'charge' && a.charge > 0.05 && a.slamValid;
      if (chargingNow && !charging) audio.play('hammer_charge', { gain: 0.5 });
      charging = chargingNow;

      // Poses: impulses decay; the hammer rises with its charge.
      const decay = Math.exp(-dt * 14);
      pose.swingR *= decay;
      pose.swingL *= decay;
      pose.draw *= Math.exp(-dt * 6);
      pose.squash *= Math.exp(-dt * 10);
      const slam = sim.combat.frame.slam;
      const raise = slam && a.slamValid ? Math.min(1, a.charge / slam.charge) : 0;
      const p = sim.player;
      const aimingBow = sim.combat.frame.rule === 'still' && a.target >= 0 && p.stillTime > 0;
      pv.pose.swingR = pose.swingR;
      pv.pose.swingL = pose.swingL;
      pv.pose.draw = aimingBow ? Math.max(0.6, pose.draw) : pose.draw * 0.5;
      pv.pose.raise = raise;
      pv.pose.squash = pose.squash;
      pv.update(p, alpha, dt);
      // Blink while invulnerable after a hit; lie down when knocked out.
      pv.root.visible = !(p.iframes > 0 && p.dodgeT <= 0 && p.downT <= 0 && Math.floor(p.iframes * 16) % 2 === 1);
      pv.model.rotation.x = p.downT > 0 ? -Math.PI / 2 + 0.2 : 0;
      pv.model.position.y = p.downT > 0 ? 0.25 : 0;

      const px = p.px + (p.x - p.px) * alpha;
      const pz = p.pz + (p.z - p.pz) * alpha;
      playerPos.set(px, 0, pz);
      view.cam.update(sim.room, px, pz, dt);
      ev.update(sim.combat, alpha, dt, view.cam.camera);
      fx.update(sim.combat, alpha, dt, view.cam.camera, playerPos);
      view.render();
    },
    dispose() {
      view.scene.remove(roomView.group, pv.root, ev.group);
      ev.dispose();
      fx.dispose();
      roomView.dispose();
    },
  };
}
