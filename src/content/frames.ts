/**
 * Weapon frames: each sets the rule for when you attack, and that rule sets the rhythm of a fight.
 * v1 ships Longbow, Twin daggers and Warhammer (docs/DESIGN.md, "Weapon frames").
 */
import type { FeelProfile } from '../sim/combat/types';

export type FrameRule = 'still' | 'moving' | 'charge';

export interface FrameDef {
  id: string;
  name: string;
  rule: FrameRule;
  /** Seconds between attacks at cadence 1. */
  interval: number;
  /** Targets beyond this are ignored, m. */
  range: number;
  damage: number;
  /** still: delay after stopping before the first shot, s. */
  firstDelay?: number;
  /** Ranged frames. */
  projectile?: { speed: number; radius: number; range: number };
  /** Melee strike: reach and half-angle of the arc. */
  melee?: { reach: number; halfArc: number };
  /** Charge-and-slam: charge time, slam radius, how far ahead the slam can land. */
  slam?: { charge: number; radius: number; reach: number; recover: number };
  targeting: 'nearest' | 'densest';
  feel: FeelProfile;
  /** Models held in the right and left hands. */
  models: { right: string | null; left: string | null };
}

export const FRAMES: Record<string, FrameDef> = {
  longbow: {
    id: 'longbow',
    name: 'Longbow',
    rule: 'still',
    interval: 0.5,
    range: 14,
    damage: 10,
    firstDelay: 0.08,
    projectile: { speed: 22, radius: 0.16, range: 15 },
    targeting: 'nearest',
    feel: { hitStopMs: 25, shake: 0.03, knockback: 2.5, cadence: 1, moveMul: 1, sound: ['thunk'], soundRate: 1.15 },
    models: { right: null, left: 'longbow' },
  },
  daggers: {
    id: 'daggers',
    name: 'Twin daggers',
    rule: 'moving',
    interval: 0.16,
    range: 1.8,
    damage: 6,
    melee: { reach: 1.8, halfArc: 1.15 },
    targeting: 'nearest',
    feel: { hitStopMs: 15, shake: 0.012, knockback: 1.4, cadence: 1, moveMul: 1.05, sound: ['thunk'], soundRate: 1.45 },
    models: { right: 'dagger', left: 'dagger' },
  },
  warhammer: {
    id: 'warhammer',
    name: 'Warhammer',
    rule: 'charge',
    interval: 0.8,
    range: 3.2,
    damage: 45,
    slam: { charge: 0.8, radius: 2.0, reach: 2.4, recover: 0.35 },
    targeting: 'densest',
    feel: { hitStopMs: 90, shake: 0.32, knockback: 9, cadence: 1, moveMul: 0.85, sound: ['thunk'], soundRate: 0.62 },
    models: { right: 'warhammer', left: null },
  },
};

export const FRAME_ORDER = ['longbow', 'daggers', 'warhammer'] as const;
