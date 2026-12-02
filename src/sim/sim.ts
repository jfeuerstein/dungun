/**
 * The deterministic game: one `step(input)` is 1/60 s. Same seed and inputs give the same state on
 * any engine. Rendering reads this state and interpolates between the last two steps.
 *
 * Hit-stop freezes the world (player, enemies, shots) for a few ticks while the clock runs on; a
 * dodge flicked during the freeze is held and happens when it ends.
 */
import { MONSTERS } from '../content/monsters';
import { Combat } from './combat/combat';
import { emptyLoadout, type Loadout } from './combat/loadout';
import { DT, feel } from './constants';
import { makePlayer, stepPlayer, type Player } from './player';
import { Rng } from './rng';
import { Run, type RunOptions } from './run';
import { buildRoom, type Room, type RoomDef } from './room';
import type { InputFrame, SimEvent } from './types';

export interface SimOptions {
  seed: number;
  room: RoomDef;
  /** Weapon frame id (src/content/frames.ts). Ignored when `loadout` is given. */
  frame?: string;
  /** Frame and socketed trophies. */
  loadout?: Loadout;
  /** Feel lab: endless waves at the room's enemy spawns; the player gets back up when knocked out. */
  waves?: boolean;
  /** Monsters the waves draw from, in order. */
  roster?: readonly string[];
  /** Stress test: every wave also scatters EXTRA_PERF_ENEMIES more, and the frame fires much faster. */
  perf?: boolean;
  /** A real run (src/sim/run.ts): floors, drops, the boss. `room` is ignored. */
  run?: boolean;
  /** Run options: locked sockets, owned relics. */
  runOptions?: RunOptions;
}

/** Extra enemies per wave in the perf stress test. */
export const EXTRA_PERF_ENEMIES = 14;

export class Sim {
  tick = 0;
  readonly rng: Rng;
  room: Room;
  player: Player;
  readonly combat = new Combat();
  /** Events raised by the last step (cleared at the start of each step). */
  readonly events: SimEvent[] = [];
  /** Waves sent so far (feel lab). */
  wave = 0;
  private waveTimer = 0;
  private readonly waves: boolean;
  private readonly roster: readonly string[];
  private readonly perf: boolean;
  /** The run, when this is one. */
  readonly run: Run | null;
  private roomsEntered = 0;
  private readonly seed: number;

  constructor(opts: SimOptions) {
    this.rng = new Rng(opts.seed);
    this.seed = opts.seed;
    this.room = buildRoom(opts.room, opts.seed);
    this.player = makePlayer(this.room.spawn.x, this.room.spawn.z);
    this.waves = opts.waves === true;
    this.roster = opts.roster ?? ['gloop', 'stringer'];
    this.perf = opts.perf === true;
    this.setLoadout(opts.loadout ?? emptyLoadout(opts.frame ?? 'longbow'));
    if (this.perf) this.combat.setExtraFeel([{ cadence: 6 }]);
    this.player.speedMul = this.combat.loadoutFeel.moveMul;
    for (const prop of this.room.props) if (prop.kind === 'dummy') this.combat.spawnEnemy('dummy', prop.x, prop.z);
    this.waveTimer = this.waves ? 1.0 : Infinity;
    this.run = opts.run ? new Run(opts.seed, opts.runOptions) : null;
    if (this.run) this.run.start(this);
  }

  /** Move into a new room: the fight is cleared, the loadout stays, you stand at the near door. */
  enterRoom(def: RoomDef): void {
    this.roomsEntered++;
    this.room = buildRoom(def, this.seed + this.roomsEntered * 7919);
    this.combat.clearRoom();
    const p = this.player;
    p.x = p.px = 0;
    p.z = p.pz = this.room.depth / 2 - 0.6;
    p.vx = p.vz = p.kx = p.kz = 0;
    p.facing = p.pfacing = Math.PI;
    p.dodgeT = 0;
    for (const prop of this.room.props) if (prop.kind === 'dummy') this.combat.spawnEnemy('dummy', prop.x, prop.z);
  }

  /** The world holds still: a choice is up (a drop picked up, surface or delve) or the run is over. */
  get frozen(): boolean {
    const r = this.run;
    return r !== null && (r.pending !== null || r.phase === 'over' || r.choiceReady);
  }

  setFrame(id: string): void {
    this.setLoadout({ ...this.combat.loadout, frame: id });
  }

  setLoadout(l: Loadout): void {
    this.combat.setLoadout(l, this.player);
  }

  step(input: InputFrame): void {
    this.events.length = 0;
    const c = this.combat;
    const p = this.player;
    if (this.frozen) {
      c.holdPositions(p);
      this.tick++;
      return;
    }
    if (c.hitStop > 0) {
      c.hitStop--;
      // Hold a flick made during the freeze until it ends.
      if (input.dodge) {
        p.dodgeBuffered = feel.DODGE_BUFFER;
        p.bufDx = input.dodgeX;
        p.bufDz = input.dodgeZ;
      }
      c.holdPositions(p);
      this.tick++;
      return;
    }
    if (p.downT > 0 && this.run) {
      // In a run there is no getting back up: the run ends (Run.step sees it).
      p.px = p.x;
      p.pz = p.z;
    } else if (p.downT > 0) {
      p.px = p.x;
      p.pz = p.z;
      p.pfacing = p.facing;
      p.downT -= DT;
      if (p.downT <= 0) {
        p.downT = 0;
        p.hp = p.maxHp;
        p.iframes = feel.HURT_IFRAMES;
        this.events.push({ type: 'up', x: p.x, z: p.z });
      }
    } else {
      const aim = c.stepFrame(this, input);
      stepPlayer(p, input, this.room, aim, this.events);
      c.stepBehaviors(this);
    }
    c.stepEnemies(this);
    c.stepProjectiles(this);
    if (this.waves) this.stepWaves();
    if (this.run) this.run.step(this);
    this.tick++;
  }

  private stepWaves(): void {
    if (this.combat.hostilesAlive() > 0) return;
    this.waveTimer -= DT;
    if (this.waveTimer > 0) return;
    this.waveTimer = feel.WAVE_DELAY;
    this.wave++;
    const spawns = this.room.enemySpawns;
    for (let i = 0; i < spawns.length; i++) {
      const kind = this.roster[(i + this.wave) % this.roster.length];
      if (!MONSTERS[kind]) continue;
      this.combat.spawnEnemy(kind, spawns[i].x, spawns[i].z);
    }
    if (this.perf) {
      for (let i = 0; i < EXTRA_PERF_ENEMIES; i++) {
        const kind = this.roster[i % this.roster.length];
        const x = this.rng.range(-this.room.width / 2 + 1, this.room.width / 2 - 1);
        const z = this.rng.range(-this.room.depth / 2 + 1, this.room.depth / 2 - 6);
        this.combat.spawnEnemy(kind, x, z);
      }
    }
    this.events.push({ type: 'wave', n: this.wave });
  }
}
