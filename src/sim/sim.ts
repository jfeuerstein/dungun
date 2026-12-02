/**
 * The deterministic game: one `step(input)` is 1/60 s. Same seed and inputs give the same state on
 * any engine. Rendering reads this state and interpolates between the last two steps.
 */
import { makePlayer, stepPlayer, type Player } from './player';
import { Rng } from './rng';
import { buildRoom, type Room, type RoomDef } from './room';
import type { InputFrame, SimEvent } from './types';

export interface SimOptions {
  seed: number;
  room: RoomDef;
}

export class Sim {
  tick = 0;
  readonly rng: Rng;
  room: Room;
  player: Player;
  /** Events raised by the last step (cleared at the start of each step). */
  readonly events: SimEvent[] = [];

  constructor(opts: SimOptions) {
    this.rng = new Rng(opts.seed);
    this.room = buildRoom(opts.room, opts.seed);
    this.player = makePlayer(this.room.spawn.x, this.room.spawn.z);
  }

  step(input: InputFrame): void {
    this.events.length = 0;
    stepPlayer(this.player, input, this.room, null, this.events);
    this.tick++;
  }
}
