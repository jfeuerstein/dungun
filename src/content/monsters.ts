/**
 * Monsters: body stats and an attack archetype that acts out the monster's signature trick
 * (docs/DESIGN.md). The trick is also what the monster drops as a trophy (src/content/trophies.ts).
 *
 * Archetypes (src/sim/combat/ai.ts):
 * - lunger: walks in, telegraphs a line, lunges along it (Gloop; splits in two when it dies).
 * - spitter: keeps its distance, telegraphs, spits a glob that leaves a web (Stringer).
 * - charger: telegraphs a path that bounces off walls, then charges along it (Shellback).
 * - phaser: drifts phased-out through props (untouchable), surfaces, fires an orb that passes walls (Wisp).
 * - bomber: hops in, swells inside a circle telegraph and bursts; also bursts when killed (Boomtoad).
 * - zapper: telegraphs a line and zaps along it; two zappers string a lightning fence (Sparkeel).
 * - boss: the Spore Queen's attack cycle (spore volleys, sac shots, cap slam, summoning Glooplings).
 */

export type Archetype = 'lunger' | 'spitter' | 'charger' | 'phaser' | 'bomber' | 'zapper' | 'boss' | 'dummy';

export interface MonsterDef {
  id: string;
  name: string;
  model: string;
  /** Drawn at this scale (smaller split-offs share a model). */
  scale?: number;
  archetype: Archetype;
  hp: number;
  radius: number;
  /** Walking speed, m/s. */
  speed: number;
  /** Attack timings, s. */
  windup: number;
  attackTime: number;
  recover: number;
  cooldown: number;
  /** lunger/charger: dash speed; spitter/phaser: projectile speed. */
  attackSpeed: number;
  /** Starts an attack inside this distance, m. bomber: burst radius. zapper: zap length. */
  reach: number;
  keepAway?: [number, number];
  damage: number;
  /** Trophy it can drop (src/content/trophies.ts), or null. */
  trophy: string | null;
  /** On death, spawns these (Gloop splitting). */
  splitsInto?: { kind: string; count: number };
  /** Bursts when it dies (Boomtoad), after this fuse, s. */
  deathBurst?: number;
}

export const MONSTERS: Record<string, MonsterDef> = {
  gloop: {
    id: 'gloop',
    name: 'Gloop',
    model: 'gloop',
    archetype: 'lunger',
    hp: 40,
    radius: 0.42,
    speed: 1.7,
    windup: 0.55,
    attackTime: 0.26,
    recover: 0.7,
    cooldown: 1.4,
    attackSpeed: 13,
    reach: 3.2,
    damage: 1,
    trophy: 'gloop',
    splitsInto: { kind: 'gloopling', count: 2 },
  },
  gloopling: {
    id: 'gloopling',
    name: 'Gloopling',
    model: 'gloop',
    scale: 0.62,
    archetype: 'lunger',
    hp: 14,
    radius: 0.28,
    speed: 2.3,
    windup: 0.45,
    attackTime: 0.2,
    recover: 0.6,
    cooldown: 1.2,
    attackSpeed: 12,
    reach: 2.4,
    damage: 1,
    trophy: 'gloop',
  },
  stringer: {
    id: 'stringer',
    name: 'Stringer',
    model: 'stringer',
    archetype: 'spitter',
    hp: 30,
    radius: 0.5,
    speed: 2.1,
    windup: 0.6,
    attackTime: 0.1,
    recover: 0.5,
    cooldown: 2.2,
    attackSpeed: 7,
    reach: 9,
    keepAway: [4.5, 7.5],
    damage: 1,
    trophy: 'stringer',
  },
  shellback: {
    id: 'shellback',
    name: 'Shellback',
    model: 'shellback',
    archetype: 'charger',
    hp: 70,
    radius: 0.5,
    speed: 1.2,
    windup: 0.75,
    attackTime: 1.0,
    recover: 0.9,
    cooldown: 2.4,
    attackSpeed: 10,
    reach: 7,
    damage: 1,
    trophy: 'shellback',
  },
  wisp: {
    id: 'wisp',
    name: 'Wisp',
    model: 'wisp',
    archetype: 'phaser',
    hp: 35,
    radius: 0.38,
    speed: 2.8,
    windup: 0.7,
    attackTime: 0.1,
    recover: 1.3,
    cooldown: 1.6,
    attackSpeed: 6,
    reach: 10,
    keepAway: [3.5, 5.5],
    damage: 1,
    trophy: 'wisp',
  },
  boomtoad: {
    id: 'boomtoad',
    name: 'Boomtoad',
    model: 'boomtoad',
    archetype: 'bomber',
    hp: 30,
    radius: 0.45,
    speed: 2.4,
    windup: 0.9,
    attackTime: 0.05,
    recover: 0,
    cooldown: 0.5,
    attackSpeed: 0,
    reach: 2.1,
    damage: 1,
    trophy: 'boomtoad',
    deathBurst: 0.65,
  },
  sparkeel: {
    id: 'sparkeel',
    name: 'Sparkeel',
    model: 'sparkeel',
    archetype: 'zapper',
    hp: 32,
    radius: 0.4,
    speed: 2.0,
    windup: 0.75,
    attackTime: 1.0,
    recover: 0.8,
    cooldown: 2.6,
    attackSpeed: 0,
    reach: 8,
    keepAway: [4, 6.5],
    damage: 1,
    trophy: 'sparkeel',
  },
  sporequeen: {
    id: 'sporequeen',
    name: 'Spore Queen',
    model: 'sporequeen',
    archetype: 'boss',
    hp: 900,
    radius: 1.25,
    speed: 0.6,
    windup: 0.9,
    attackTime: 0.3,
    recover: 0.9,
    cooldown: 0.4,
    attackSpeed: 5.5,
    reach: 3.6,
    damage: 1,
    trophy: null,
  },
  dummy: {
    id: 'dummy',
    name: 'Training dummy',
    model: 'dummy',
    archetype: 'dummy',
    hp: 1e9,
    radius: 0.35,
    speed: 0,
    windup: 0,
    attackTime: 0,
    recover: 0,
    cooldown: 0,
    attackSpeed: 0,
    reach: 0,
    damage: 0,
    trophy: null,
  },
};

/** The Fungal Hollows roster, in order of introduction. */
export const HOLLOWS_ROSTER = ['gloop', 'stringer', 'shellback', 'boomtoad', 'sparkeel', 'wisp'] as const;
