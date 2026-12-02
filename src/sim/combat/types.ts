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
  /** For enemy shots: the monster kind that fired it (what the death summary names). */
  by: string;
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
  /** Flies through walls and props (Wisp). */
  passWalls: boolean;
  /** Turns toward the nearest enemy at this rate, rad/s (0 = straight). */
  homing: number;
  /** Each bounce speeds it up and adds damage (quirk). */
  accelerate: boolean;
  /** Effect colour for the renderer (frame/element/trophy). */
  color: number;
  /** Enemy shots: leaves a web where it lands (Stringer). */
  webs: boolean;
}

export const PROJ_LOOK = { arrow: 0, spit: 1, shard: 2, orb: 3 } as const;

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
  /** Slow factor (0 = none, 0.5 = half speed) and how long it lasts, s. */
  slow: number;
  slowT: number;
  /** Tethered into a web (Stringer weapon): time left, and the web's id. */
  tetherT: number;
  web: number;
  /** Phased out (Wisp): untargetable, unhittable, passes through props. */
  phased: boolean;
  /** Spawns that come from this one (Gloop splitting) are smaller: 0 = full size. */
  generation: number;
  /** Attack path waypoints (Shellback charges bounce off walls). */
  bounces: number;
  /** Paired partner for a Sparkeel fence, or -1. */
  partner: number;
  /** Still emerging from the floor: untouchable and harmless for this long, s. */
  spawnT: number;
  /** Boss: which attack of its cycle comes next. */
  pattern: number;
  /** A second trick (another monster's trophy id), deeper down, or null. */
  mutation: string | null;
  /** Mutation timer (phasing, webbing, pulsing), s. */
  mutT: number;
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
  /** A live beam rather than a warning: hurts while it lasts (Sparkeel fence). */
  active: boolean;
  /**
   * A lane: the rest of a charge's path, shown while the charge runs (Shellback). It does not hurt;
   * the charger does. Each lane goes when the charger leaves it.
   */
  lane: boolean;
  /** Order along its owner's path (lanes leave in this order). */
  seq: number;
}

export type ZoneKind = 'goo' | 'web' | 'shock' | 'enemyWeb';

/** A strip or patch on the floor: trails, webs, electrified lines. */
export interface Zone {
  alive: boolean;
  kind: ZoneKind;
  /** A segment from (x0, z0) to (x1, z1), `width` wide (a patch is a zero-length segment). */
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  width: number;
  time: number;
  t: number;
  /** Enemies (or, for enemyWeb, the player) inside are slowed by this factor. */
  slow: number;
  /** Damage per second to enemies inside. */
  dps: number;
  /** Conduct: a goo zone touched by shock is electrified for this long, s. */
  charged: number;
}

/** Something enemies go after instead of you (slime decoys, afterimages). */
export interface Decoy {
  alive: boolean;
  x: number;
  z: number;
  time: number;
  t: number;
  hp: number;
  /** 0 slime decoy, 1 afterimage. */
  look: number;
}
