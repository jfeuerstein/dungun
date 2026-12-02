/**
 * Combat state: enemies, projectiles, telegraphs, and the feel profile every hit carries.
 * Everything here is plain data owned by the Sim; render and audio read it, never write it.
 */

/** How a hit lands under the thumb (docs/DESIGN.md, "Combat feel as loot"). */
export interface FeelProfile {
  /** Freeze-frame on impact, ms (0..120). Combined: the highest wins. */
  hitStopMs: number;
  /** Camera kick per hit, m. Combined: adds up, capped. */
  shake: number;
  /** Enemy knockback impulse, m/s (negative pulls toward the source). */
  knockback: number;
  /** Attack rate multiplier. Combined: multiplies. */
  cadence: number;
  /** Movement speed multiplier. Combined: multiplies. */
  moveMul: number;
  /** Impact sound families, most important first (up to three layer). */
  sound: readonly SoundFamily[];
  /** Playback rate for the impact sound (heavier = lower). */
  soundRate: number;
}

export type SoundFamily = 'thunk' | 'squish' | 'crackle' | 'ping' | 'chime';

export const NEUTRAL_FEEL: FeelProfile = {
  hitStopMs: 0,
  shake: 0,
  knockback: 0,
  cadence: 1,
  moveMul: 1,
  sound: [],
  soundRate: 1,
};

export type Team = 'player' | 'enemy';

export interface Projectile {
  alive: boolean;
  team: Team;
  /** Visual kind, for the renderer (arrow, spit, shard...). */
  look: number;
  x: number;
  z: number;
  px: number;
  pz: number;
  vx: number;
  vz: number;
  radius: number;
  damage: number;
  /** Metres it may still travel. */
  range: number;
  /** Generation: 0 for a fired shot, +1 for each split or spawn from another projectile (capped). */
  gen: number;
  pierce: number;
  bounce: number;
  /** Ids of enemies already hit (so a piercing shot hits each once); ring buffer. */
  hit: number[];
  hitCount: number;
  /** Index into the sim's feel table for hits from this projectile. */
  feel: number;
}

export const PROJ_LOOK = { arrow: 0, spit: 1, shard: 2 } as const;

export type EnemyState = 'idle' | 'move' | 'windup' | 'attack' | 'recover' | 'dead';

export interface Enemy {
  id: number;
  /** Monster id (src/content/monsters.ts). */
  kind: string;
  alive: boolean;
  x: number;
  z: number;
  px: number;
  pz: number;
  vx: number;
  vz: number;
  /** Knockback velocity, decays. */
  kx: number;
  kz: number;
  facing: number;
  pfacing: number;
  radius: number;
  hp: number;
  maxHp: number;
  state: EnemyState;
  /** Time left in the current state, s. */
  t: number;
  /** Time until it may attack again, s. */
  cd: number;
  /** Locked attack direction (unit) and origin, set at windup. */
  ax: number;
  az: number;
  ox: number;
  oz: number;
  /** Seconds of white flash left after a hit. */
  flash: number;
  /** Seconds since death (for the death animation), or 0. */
  deadT: number;
  /** Immovable, never attacks, heals (training dummy). */
  dummy: boolean;
  /** Per-enemy phase for idle animation variety. */
  seed: number;
}

export type TelegraphShape = 'line' | 'circle';

/** An enemy attack warning: always drawn in the reserved colour, above everything. */
export interface Telegraph {
  alive: boolean;
  shape: TelegraphShape;
  x: number;
  z: number;
  /** Direction (line) */
  dx: number;
  dz: number;
  /** Line length or circle radius, m. */
  length: number;
  width: number;
  /** Total and elapsed time, s. */
  time: number;
  t: number;
  /** Enemy that owns it (removed when that enemy dies). */
  owner: number;
}
