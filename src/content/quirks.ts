/**
 * Quirks: small behaviour twists a trophy can roll (0 to 2 each). Every quirk is a verb, never a
 * number on its own (pillar 1). A quirk works in whatever slot its trophy sits in.
 */
import type { FeelDelta } from '../sim/combat/feel';

export type QuirkKind =
  | 'homing'
  | 'burningZones'
  | 'accelerating'
  | 'taunting'
  | 'heavy'
  | 'featherweight'
  | 'vampiric'
  | 'splintering'
  | 'static'
  | 'echoing';

export interface QuirkDef {
  id: QuirkKind;
  name: string;
  text: string;
  feel: FeelDelta;
  /** Effect accent colour (never the telegraph red-orange). */
  accent: number;
}

export const QUIRKS: Record<QuirkKind, QuirkDef> = {
  homing: { id: 'homing', name: 'Magnetic', text: 'Your shots curve toward the nearest enemy', feel: { soundRate: 1.05 }, accent: 0xb48ae8 },
  burningZones: { id: 'burningZones', name: 'Kindled', text: 'Trails and webs you leave burn enemies in them', feel: { sound: ['crackle'] }, accent: 0xf2c94c },
  accelerating: { id: 'accelerating', name: 'Gathering', text: 'Each ricochet speeds the shot up and hits harder', feel: { soundRate: 1.1 }, accent: 0x8fc4dd },
  taunting: { id: 'taunting', name: 'Mocking', text: 'Dodging leaves a taunting afterimage', feel: { moveMul: 1.02 }, accent: 0xefe6d2 },
  heavy: { id: 'heavy', name: 'Heavy', text: 'Hits land harder: more knockback and a longer freeze', feel: { hitStopMs: 60, knockback: 4, soundRate: 0.85 }, accent: 0x9a9284 },
  featherweight: { id: 'featherweight', name: 'Featherweight', text: 'You move faster; your hits barely push', feel: { moveMul: 1.12, knockback: -1.5 }, accent: 0xd8f0e8 },
  vampiric: { id: 'vampiric', name: 'Hungry', text: 'Kills sometimes heal a heart', feel: { sound: ['chime'] }, accent: 0x9be07a },
  splintering: { id: 'splintering', name: 'Splintering', text: 'Kills burst into shards', feel: { sound: ['ping'] }, accent: 0xe4dccb },
  static: { id: 'static', name: 'Static', text: 'Every fifth hit arcs lightning to another enemy', feel: { sound: ['crackle'] }, accent: 0xf3ee6a },
  echoing: { id: 'echoing', name: 'Echoing', text: 'Every attack repeats once, softer, a beat later', feel: { cadence: 1.1 }, accent: 0x7fc8b0 },
};

export const QUIRK_ORDER = Object.keys(QUIRKS) as QuirkKind[];
