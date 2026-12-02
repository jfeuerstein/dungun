/**
 * docs/CONTENT.md, followed to the letter: a throwaway monster ("Mosslurk"), its trophy and a room are
 * added as data only, and a fight with them runs clean. If this needs engine code to pass, the guide or
 * the engine has broken the "loot is data" rule.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { MONSTERS } from '../../src/content/monsters';
import { TROPHIES, TROPHY_ORDER, SLOTS } from '../../src/content/trophies';
import { BEHAVIORS } from '../../src/sim/combat/behaviors';
import { feelRuleViolation } from '../../src/sim/combat/feel';
import { compileLoadout, item } from '../../src/sim/combat/loadout';
import { validateRoomDef } from '../../src/sim/room';
import { Sim } from '../../src/sim/sim';
import { emptyInput } from '../../src/sim/types';

// 1. The body.
MONSTERS.mosslurk = {
  id: 'mosslurk',
  name: 'Mosslurk',
  model: 'gloop',
  scale: 1.2,
  archetype: 'lunger',
  hp: 50,
  radius: 0.5,
  speed: 1.5,
  windup: 0.6,
  attackTime: 0.3,
  recover: 0.8,
  cooldown: 1.6,
  attackSpeed: 11,
  reach: 3,
  damage: 1,
  trophy: 'mosslurk',
  deathBurst: 0.6,
};
// 2. The trophy, from existing components.
TROPHIES.mosslurk = {
  id: 'mosslurk',
  monster: 'mosslurk',
  name: 'Mosslurk',
  trick: 'Bursts into spores',
  element: 'spore',
  color: 0x88c070,
  weapon: { components: [{ kind: 'explode', params: { radius: [0.9, 1.1, 1.4], damage: 0.4 } }, { kind: 'split', params: { count: [1, 2, 2], damage: 0.3, spread: 0.9 } }], feel: { sound: ['squish'], hitStopMs: 30 }, text: 'Hits burst and scatter spores' },
  armor: { components: [{ kind: 'decoyOnHurt', params: { time: [2, 3, 4], hp: 20 } }], feel: { moveMul: 0.98 }, text: 'When hit, you shed a mossy decoy' },
  boots: { components: [{ kind: 'gooTrail', params: { time: [1.5, 2, 3], slow: 0.35, width: 1.4 } }], feel: { sound: ['squish'] }, text: 'Dodge leaves a mossy patch' },
};
(TROPHY_ORDER as unknown as string[]).push('mosslurk');

afterAll(() => {
  delete MONSTERS.mosslurk;
  delete TROPHIES.mosslurk;
  (TROPHY_ORDER as unknown as string[]).pop();
});

// A room for it.
const ROOM = { id: 'moss_cave', doorFar: true, doorNear: true, grid: ['M.e.M', '.....', 'e.P.e', '.....', '..e..', '.....', 'm.@.m'] };

describe('content added as data only (docs/CONTENT.md)', () => {
  it('passes the content rules', () => {
    for (const slot of SLOTS) {
      expect(feelRuleViolation(TROPHIES.mosslurk[slot].feel), slot).toBeNull();
      for (const c of TROPHIES.mosslurk[slot].components) expect(BEHAVIORS[c.kind], c.kind).toBeDefined();
    }
    expect(validateRoomDef(ROOM)).toEqual([]);
  });

  it('fights, drops and works as a trophy without engine changes', () => {
    const s = new Sim({ seed: 4, room: ROOM, waves: true, roster: ['mosslurk'], loadout: { frame: 'longbow', weapon: [item('mosslurk', 2), null], armor: item('mosslurk'), boots: item('mosslurk'), relic: null } });
    const kinds = compileLoadout(s.combat.loadout).components.map((c) => c.kind);
    expect(kinds).toEqual(expect.arrayContaining(['explode', 'split', 'decoyOnHurt', 'gooTrail']));
    const seen = new Set<string>();
    for (let t = 0; t < 60 * 30; t++) {
      s.player.iframes = 1;
      s.step({ ...emptyInput(), moveX: t % 300 < 60 ? 0.5 : 0, dodge: t % 200 === 0, dodgeX: 1 });
      for (const e of s.events) seen.add(e.type);
    }
    expect(seen).toContain('kill');
    expect(seen).toContain('explode');
    expect(seen).toContain('split');
    expect(Number.isFinite(s.player.x)).toBe(true);
  });
});
