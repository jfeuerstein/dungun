/**
 * One playable world: the sim and every view of it. `step()` advances the sim one tick and collects
 * its events; `render()` draws the interpolated state and plays the frame's feedback (sound, shake).
 */
import type { AudioEngine } from '../audio/engine';
import { DT } from '../sim/constants';
import type { RoomDef } from '../sim/room';
import { Sim } from '../sim/sim';
import type { InputFrame, SimEvent } from '../sim/types';
import { createPlayerView, type PlayerView } from '../render/playerView';
import { buildRoomView, type RoomView } from '../render/roomView';
import type { View } from '../render/view';

export interface World {
  sim: Sim;
  /** Events since the last render (all steps of the frame). */
  readonly frameEvents: SimEvent[];
  step(input: InputFrame): void;
  render(alpha: number, dt: number): void;
  dispose(): void;
}

export function createWorld(view: View, audio: AudioEngine, opts: { seed: number; room: RoomDef }): World {
  const sim = new Sim({ seed: opts.seed, room: opts.room });
  const roomView: RoomView = buildRoomView(sim.room);
  view.scene.add(roomView.group);
  const pv: PlayerView = createPlayerView();
  view.scene.add(pv.root);
  view.cam.reset(sim.room, sim.player.x, sim.player.z);
  const frameEvents: SimEvent[] = [];

  const feedback = (e: SimEvent): void => {
    switch (e.type) {
      case 'dodgeStart':
        audio.play('dodge', { gain: 0.8 });
        break;
      case 'bump':
        view.cam.shake(0.05, 0.12);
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
    render(alpha, dt) {
      for (const e of frameEvents) feedback(e);
      frameEvents.length = 0;
      pv.update(sim.player, alpha, dt);
      const p = sim.player;
      view.cam.update(sim.room, p.px + (p.x - p.px) * alpha, p.pz + (p.z - p.pz) * alpha, dt);
      view.render();
    },
    dispose() {
      view.scene.remove(roomView.group, pv.root);
      roomView.dispose();
    },
  };
}

export { DT };
