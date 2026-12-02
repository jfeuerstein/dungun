/**
 * Relics: boss-only rule-breakers in their own slot (docs/DESIGN.md, "Loot variance"). v1 ships two;
 * the Spore Queen drops one you do not own yet.
 */

export interface RelicDef {
  id: string;
  name: string;
  text: string;
  /** Beam and card colour (crimson, never the telegraph red-orange). */
  color: number;
}

export const RELICS: Record<string, RelicDef> = {
  crown: {
    id: 'crown',
    name: "Queen's Crown",
    text: 'Every socketed trophy also works in the other two kinds of slot, at Cracked strength',
    color: 0xd43a6a,
  },
  idol: {
    id: 'idol',
    name: 'Glass Idol',
    text: 'Every shot that runs out shatters into shards, but you take double damage',
    color: 0xd43a6a,
  },
};

export const RELIC_ORDER = ['crown', 'idol'] as const;
