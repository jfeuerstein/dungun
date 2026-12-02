/**
 * Loadouts: a frame plus four sockets (two weapon, one armor, one boots), each holding a trophy item
 * (a trophy at a quality, with 0 to 2 quirks). `compileLoadout` turns one into the flat list of active
 * behaviour components the combat code consults, with every parameter already scaled by quality, and
 * the feel contributions in socket order for the resolver.
 */
import { QUIRKS, type QuirkKind } from '../../content/quirks';
import { TROPHIES, scaled, type ComponentKind, type Quality, type Slot } from '../../content/trophies';
import type { FeelDelta } from './feel';

export interface TrophyItem {
  /** Unique per drop (0 for sandbox items). */
  uid: number;
  /** Trophy id (src/content/trophies.ts). */
  trophy: string;
  quality: Quality;
  quirks: QuirkKind[];
  /** A mutated trophy carries a second trick (M4). */
  mutation?: string;
}

export interface Loadout {
  frame: string;
  weapon: [TrophyItem | null, TrophyItem | null];
  armor: TrophyItem | null;
  boots: TrophyItem | null;
}

export function emptyLoadout(frame = 'longbow'): Loadout {
  return { frame, weapon: [null, null], armor: null, boots: null };
}

export function item(trophy: string, quality: Quality = 1, quirks: QuirkKind[] = [], uid = 0): TrophyItem {
  return { uid, trophy, quality, quirks: [...quirks] };
}

/** One behaviour in play, parameters resolved. */
export interface ActiveComponent {
  kind: ComponentKind;
  slot: Slot;
  trophy: string;
  /** Effect colour for visuals. */
  color: number;
  p: Record<string, number>;
}

export interface CompiledLoadout {
  components: ActiveComponent[];
  /** Count of each quirk across socketed trophies (two of the same stack). */
  quirks: Map<QuirkKind, number>;
  feel: FeelDelta[];
  /** Fast lookups. */
  has: Set<ComponentKind>;
  /** The colour shots take (the first weapon trophy's), or null for the frame's own. */
  shotColor: number | null;
}

/** Every socketed item with its slot, in socket order. */
export function socketed(l: Loadout): { slot: Slot; item: TrophyItem }[] {
  const out: { slot: Slot; item: TrophyItem }[] = [];
  for (const w of l.weapon) if (w) out.push({ slot: 'weapon', item: w });
  if (l.armor) out.push({ slot: 'armor', item: l.armor });
  if (l.boots) out.push({ slot: 'boots', item: l.boots });
  return out;
}

export function compileLoadout(l: Loadout): CompiledLoadout {
  const components: ActiveComponent[] = [];
  const quirks = new Map<QuirkKind, number>();
  const feel: FeelDelta[] = [];
  let shotColor: number | null = null;
  for (const { slot, item: it } of socketed(l)) {
    const tricks = [it.trophy, ...(it.mutation ? [it.mutation] : [])];
    for (const id of tricks) {
      const def = TROPHIES[id];
      if (!def) continue;
      const eff = def[slot];
      for (const c of eff.components) {
        const p: Record<string, number> = {};
        for (const [k, v] of Object.entries(c.params)) p[k] = scaled(v, it.quality);
        components.push({ kind: c.kind, slot, trophy: id, color: def.color, p });
      }
      feel.push(eff.feel);
      if (slot === 'weapon' && shotColor === null) shotColor = def.color;
    }
    for (const q of it.quirks) {
      quirks.set(q, (quirks.get(q) ?? 0) + 1);
      feel.push(QUIRKS[q].feel);
    }
  }
  return { components, quirks, feel, has: new Set(components.map((c) => c.kind)), shotColor };
}

/** Sum of a parameter over every active component of a kind (two of the same trophy stack). */
export function sumParam(c: CompiledLoadout, kind: ComponentKind, param: string): number {
  let s = 0;
  for (const x of c.components) if (x.kind === kind) s += x.p[param] ?? 0;
  return s;
}

/** The first active component of a kind, or null. */
export function first(c: CompiledLoadout, kind: ComponentKind): ActiveComponent | null {
  for (const x of c.components) if (x.kind === kind) return x;
  return null;
}
