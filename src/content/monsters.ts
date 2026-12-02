/**
 * Monsters: body stats and an attack archetype. Each monster's signature trick (and the trophy it
 * drops) is layered on in the trophy pipeline (M2); M1 uses the bodies and archetypes only.
 */

export type Archetype = 'lunger' | 'spitter' | 'dummy';

export interface MonsterDef {
  id: string;
  name: string;
  model: string;
  archetype: Archetype;
  hp: number;
  radius: number;
  /** Walking speed, m/s. */
  speed: number;
  /** Attack timings, s, and reach, m. */
  windup: number;
  attackTime: number;
  recover: number;
  cooldown: number;
  /** lunger: dash speed; spitter: projectile speed. */
  attackSpeed: number;
  /** lunger: starts a lunge inside this distance. spitter: preferred distance band. */
  reach: number;
  keepAway?: [number, number];
  damage: number;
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
  },
};
