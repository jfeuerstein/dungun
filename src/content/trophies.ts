/**
 * Trophies: every monster's signature trick, taken as loot. The same trophy does something different
 * in each slot (docs/DESIGN.md, "Trophies: monsters are the loot"):
 *
 * - weapon (two sockets): changes your attacks;
 * - armor: changes what happens when you are hit;
 * - boots: changes your dodge and movement.
 *
 * A trophy is pure data: per slot, a list of behaviour components (src/sim/combat/behaviors.ts) with
 * parameters, and a feel contribution. Parameters given as [cracked, whole, pristine] scale with
 * quality. Adding a monster's trophy is a new entry here, not new engine code.
 */
import type { FeelDelta } from '../sim/combat/feel';

export type Slot = 'weapon' | 'armor' | 'boots';
export const SLOTS: readonly Slot[] = ['weapon', 'armor', 'boots'];

/** Quality tiers: scale the trick's strength. */
export const QUALITIES = ['Cracked', 'Whole', 'Pristine'] as const;
export type Quality = 0 | 1 | 2;

/** A parameter that scales with quality: [cracked, whole, pristine]. */
export type Scaled = readonly [number, number, number];

export type ComponentKind =
  // weapon
  | 'split'
  | 'ricochet'
  | 'pierce'
  | 'explode'
  | 'tether'
  | 'chain'
  // armor
  | 'decoyOnHurt'
  | 'reflectStill'
  | 'phaseOut'
  | 'hurtShockwave'
  | 'webAttackers'
  | 'chargeRelease'
  // boots
  | 'gooTrail'
  | 'rollDodge'
  | 'blinkDodge'
  | 'hopMovement'
  | 'webYank'
  | 'shockLine';

export interface ComponentSpec {
  kind: ComponentKind;
  /** Numeric parameters; a Scaled value picks by quality. */
  params: Record<string, number | Scaled>;
}

export interface SlotEffect {
  components: readonly ComponentSpec[];
  feel: FeelDelta;
  /** One line for the socket card. */
  text: string;
}

export type Element = 'spore' | 'goo' | 'shock' | 'frost' | 'fire';

export interface TrophyDef {
  id: string;
  /** Monster it comes from (src/content/monsters.ts). */
  monster: string;
  name: string;
  trick: string;
  /** Element the trick carries regardless of biome (goo, shock), if any. */
  element: Element | null;
  /** Effect colour of this trophy's behaviour (shots, zones). Never the telegraph red-orange. */
  color: number;
  weapon: SlotEffect;
  armor: SlotEffect;
  boots: SlotEffect;
}

export const TROPHIES: Record<string, TrophyDef> = {
  gloop: {
    id: 'gloop',
    monster: 'gloop',
    name: 'Gloop',
    trick: 'Splits when hit',
    element: 'goo',
    color: 0x9be07a,
    weapon: {
      components: [{ kind: 'split', params: { count: [2, 2, 3], damage: 0.5, spread: 0.55 } }],
      feel: { sound: ['squish'], hitStopMs: 20, knockback: -0.5 },
      text: 'Shots split in two on hit',
    },
    armor: {
      components: [{ kind: 'decoyOnHurt', params: { time: [2.5, 3.5, 5], hp: 30 } }],
      feel: { sound: ['squish'] },
      text: 'When hit, you shed a slime decoy that draws enemies',
    },
    boots: {
      components: [{ kind: 'gooTrail', params: { time: [2, 2.6, 3.4], slow: 0.5, width: 1.1 } }],
      feel: { sound: ['squish'], moveMul: 0.97 },
      text: 'Dodge leaves a goo trail that slows enemies',
    },
  },
  shellback: {
    id: 'shellback',
    monster: 'shellback',
    name: 'Shellback',
    trick: 'Bounces off walls',
    element: null,
    color: 0x8fc4dd,
    weapon: {
      components: [{ kind: 'ricochet', params: { bounces: [2, 3, 5] } }],
      feel: { sound: ['ping'], soundRate: 1.1, hitStopMs: 10 },
      text: 'Shots ricochet up to 3 times',
    },
    armor: {
      components: [{ kind: 'reflectStill', params: { after: [0.35, 0.25, 0.15] } }],
      feel: { sound: ['ping'], moveMul: 0.96 },
      text: 'Standing still reflects projectiles',
    },
    boots: {
      components: [{ kind: 'rollDodge', params: { distance: 1.35, damage: [12, 16, 22], launch: 10, bounces: [1, 2, 3] } }],
      feel: { sound: ['ping'], knockback: 1.5 },
      text: 'Dodge becomes a roll that bounces off walls and enemies',
    },
  },
  wisp: {
    id: 'wisp',
    monster: 'wisp',
    name: 'Wisp',
    trick: 'Phases through matter',
    element: null,
    color: 0xbfe8f2,
    weapon: {
      components: [{ kind: 'pierce', params: { through: [1, 2, 4], reachMul: [1.25, 1.35, 1.5] } }],
      feel: { sound: ['chime'], soundRate: 1.2, knockback: -1 },
      text: 'Attacks pierce walls and enemies',
    },
    armor: {
      components: [{ kind: 'phaseOut', params: { below: 0.34, time: [1.5, 2, 2.5], cooldown: [70, 60, 45] } }],
      feel: { sound: ['chime'] },
      text: 'Below 30% health, you phase out for 2 s (60 s cooldown)',
    },
    boots: {
      components: [{ kind: 'blinkDodge', params: { distance: [3.2, 3.6, 4.2] } }],
      feel: { sound: ['chime'], moveMul: 1.04 },
      text: 'Dodge becomes a blink teleport',
    },
  },
  boomtoad: {
    id: 'boomtoad',
    monster: 'boomtoad',
    name: 'Boomtoad',
    trick: 'Bursts',
    element: null,
    color: 0xf2dc6b,
    weapon: {
      components: [{ kind: 'explode', params: { radius: [1.1, 1.3, 1.7], damage: 0.6 } }],
      feel: { sound: ['thunk'], soundRate: 0.85, hitStopMs: 45, shake: 0.08, knockback: 2 },
      text: 'Hits explode in a small radius',
    },
    armor: {
      components: [{ kind: 'hurtShockwave', params: { radius: [2.2, 2.6, 3.2], damage: [15, 22, 30], knockback: 9 } }],
      feel: { sound: ['thunk'], shake: 0.05 },
      text: 'Taking a hit sends out a shockwave',
    },
    boots: {
      components: [{ kind: 'hopMovement', params: { period: 0.42, radius: [1.2, 1.4, 1.7], damage: [6, 9, 13] } }],
      feel: { sound: ['thunk'], moveMul: 0.95, shake: 0.03 },
      text: 'Movement becomes hops, each landing a shockwave',
    },
  },
  stringer: {
    id: 'stringer',
    monster: 'stringer',
    name: 'Stringer',
    trick: 'Webs',
    element: null,
    color: 0xd2c4ee,
    weapon: {
      components: [{ kind: 'tether', params: { links: [2, 2, 3], range: 3.2, spread: [0.3, 0.4, 0.55], time: 3 } }],
      feel: { sound: ['squish'], soundRate: 1.35, knockback: -2.5 },
      text: 'Hits tether enemies; damage to one spreads along the web',
    },
    armor: {
      components: [{ kind: 'webAttackers', params: { radius: [2.2, 2.6, 3.2], slow: 0.5, time: [2.5, 3, 4] } }],
      feel: { sound: ['squish'], soundRate: 1.35 },
      text: 'Attackers get webbed and slowed',
    },
    boots: {
      components: [{ kind: 'webYank', params: { reach: [6, 7, 9], speed: 26 } }],
      feel: { sound: ['squish'], soundRate: 1.35, moveMul: 1.02 },
      text: 'Dodge fires a web line that yanks you to a wall',
    },
  },
  sparkeel: {
    id: 'sparkeel',
    monster: 'sparkeel',
    name: 'Sparkeel',
    trick: 'Chains lightning',
    element: 'shock',
    color: 0xf3ee6a,
    weapon: {
      components: [{ kind: 'chain', params: { arcs: [2, 2, 3], range: 3.6, damage: [0.45, 0.6, 0.75] } }],
      feel: { sound: ['crackle'], cadence: 1.08 },
      text: 'Hits arc to 2 nearby enemies',
    },
    armor: {
      components: [{ kind: 'chargeRelease', params: { full: [5, 4, 3], damage: [30, 45, 65], targets: 3, range: 4.5 } }],
      feel: { sound: ['crackle'], moveMul: 1.03 },
      text: "Moving builds charge, released when you're hit",
    },
    boots: {
      components: [{ kind: 'shockLine', params: { time: [2, 2.5, 3.2], dps: [14, 20, 28], width: 0.9 } }],
      feel: { sound: ['crackle'], moveMul: 1.03 },
      text: 'Dodge leaves an electrified line',
    },
  },
};

export const TROPHY_ORDER = ['gloop', 'shellback', 'wisp', 'boomtoad', 'stringer', 'sparkeel'] as const;

/** A parameter's value at a quality. */
export function scaled(v: number | Scaled, q: Quality): number {
  return typeof v === 'number' ? v : v[q];
}
