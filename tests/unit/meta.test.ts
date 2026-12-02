import { describe, expect, it } from 'vitest';
import { FEEL_LAB } from '../../src/content/rooms';
import { compileLoadout, item, type Loadout } from '../../src/sim/combat/loadout';
import { PROJ_LOOK } from '../../src/sim/combat/types';
import {
  beginRun,
  campLoadout,
  codexCompletion,
  decodeBuild,
  encodeBuild,
  endRun,
  forgeFuse,
  forgeReroll,
  forgeTransfer,
  freshSave,
  migrate,
  setCampSocket,
  unlocks,
  type RunOutcome,
} from '../../src/sim/meta';
import { mutationRate } from '../../src/sim/run';
import { Sim } from '../../src/sim/sim';
import { emptyInput } from '../../src/sim/types';

const noFinds = { kills: {}, slots: [], quirks: [], mutations: [], bossKills: 0 };

describe('saves', () => {
  it('a fresh save survives a JSON round trip unchanged', () => {
    const s = freshSave();
    expect(migrate(JSON.parse(JSON.stringify(s)))).toEqual(s);
  });

  it('repairs garbage instead of throwing it away', () => {
    expect(migrate(null)).toEqual(freshSave());
    expect(migrate('nope')).toEqual(freshSave());
    const s = migrate({
      wall: [{ uid: 5, trophy: 'gloop', quality: 9, quirks: ['heavy', 'bogus', 'static', 'echoing'] }, { trophy: 'not-a-monster' }, { uid: 5, trophy: 'wisp', quality: 2 }],
      camp: { frame: 'bazooka', w0: 5, boots: 999, relic: 'crown' },
      relics: ['crown', 'fake'],
      deepest: { stratum: -3 },
      presets: [{ name: 'a', code: 'HD1.x' }, 7],
    });
    expect(s.wall.map((x) => x.trophy)).toEqual(['gloop', 'wisp']);
    expect(s.wall[0].quality).toBe(1);
    expect(s.wall[0].quirks).toEqual(['heavy', 'static']);
    expect(new Set(s.wall.map((x) => x.uid)).size).toBe(2);
    expect(s.camp.frame).toBe('longbow');
    expect(s.camp.boots).toBeNull();
    expect(s.relics).toEqual(['crown']);
    expect(s.deepest.stratum).toBe(1);
    expect(s.presets).toHaveLength(1);
  });
});

describe('unlocks', () => {
  it('sockets arrive gradually: weapon I and boots, then armor at floor 3, then weapon II after the Queen', () => {
    const s = freshSave();
    expect(unlocks(s).sockets.sort()).toEqual(['boots', 'w0']);
    s.deepest.floor = 3;
    expect(unlocks(s).sockets).toContain('armor');
    expect(unlocks(s).forge).toBe(true);
    s.bossKills = 1;
    expect(unlocks(s).sockets).toContain('w1');
    expect(unlocks(s).riftGate).toBe(true);
  });

  it('the camp loadout leaves locked sockets empty', () => {
    const s = freshSave();
    s.wall.push(item('gloop', 1, [], 1), item('wisp', 1, [], 2));
    s.nextUid = 3;
    setCampSocket(s, 'w0', 1);
    setCampSocket(s, 'armor', 2);
    const l = campLoadout(s);
    expect(l.weapon[0]?.trophy).toBe('gloop');
    expect(l.armor).toBeNull();
  });
});

describe('a run and the wall', () => {
  it('the loadout travels; what comes home goes back on the wall and stays socketed', () => {
    const s = freshSave();
    s.wall.push(item('gloop', 1, [], 1));
    s.nextUid = 2;
    setCampSocket(s, 'w0', 1);
    const l = beginRun(s);
    expect(s.wall).toHaveLength(0);
    expect(s.runs).toBe(1);
    const w0 = l.weapon[0];
    if (!w0) throw new Error('no weapon');
    const found = item('wisp', 2);
    const o: RunOutcome = { result: 'surfaced', stratum: 1, floor: 6, banked: [w0, found], socketed: [{ key: 'w0', item: w0 }], relicsFound: ['idol'], discoveries: { ...noFinds, kills: { gloop: 4, gloopling: 2 }, slots: [{ trophy: 'gloop', slot: 'weapon' }], bossKills: 1 } };
    endRun(s, o);
    expect(s.wall.map((x) => x.trophy).sort()).toEqual(['gloop', 'wisp']);
    expect(campLoadout(s).weapon[0]?.trophy).toBe('gloop');
    expect(s.relics).toEqual(['idol']);
    expect(s.bossKills).toBe(1);
    expect(s.codex.gloop.kills).toBe(6);
    expect(s.codex.gloop.slots).toEqual(['weapon']);
    expect(s.deepest.floor).toBe(6);
    expect(codexCompletion(s)).toBeGreaterThan(0);
  });
});

describe('the forge', () => {
  const save = () => {
    const s = freshSave();
    s.wall.push(item('gloop', 0, ['heavy'], 1), item('gloop', 0, ['static'], 2), item('gloop', 1, [], 3), item('wisp', 1, ['echoing'], 4));
    s.nextUid = 5;
    return s;
  };

  it('fuses two of a kind into the next quality, keeping their quirks and the socket', () => {
    const s = save();
    setCampSocket(s, 'w0', 1);
    const made = forgeFuse(s, 1, 2);
    expect(made?.quality).toBe(1);
    expect(made?.quirks.sort()).toEqual(['heavy', 'static']);
    expect(s.camp.w0).toBe(made?.uid);
    expect(s.wall.some((x) => x.uid === 1 || x.uid === 2)).toBe(false);
    expect(forgeFuse(s, 3, 4)).toBeNull();
  });

  it('moves a quirk to another trophy, consuming the donor', () => {
    const s = save();
    expect(forgeTransfer(s, 4, 3, 'echoing')).toBe(true);
    expect(s.wall.find((x) => x.uid === 3)?.quirks).toEqual(['echoing']);
    expect(s.wall.some((x) => x.uid === 4)).toBe(false);
  });

  it('rerolls a quirk into a different one, feeding it another trophy of the same kind', () => {
    const s = save();
    const q = forgeReroll(s, 1, 0, 3, 42);
    expect(q).not.toBeNull();
    expect(q).not.toBe('heavy');
    expect(s.wall.some((x) => x.uid === 3)).toBe(false);
    expect(forgeReroll(s, 1, 0, 4, 42)).toBeNull();
  });
});

describe('share codes', () => {
  it('a build survives encode and decode', () => {
    const l: Loadout = { frame: 'daggers', weapon: [item('sparkeel', 2, ['static', 'echoing']), null], armor: item('gloop', 0), boots: { ...item('wisp', 1), mutation: 'boomtoad' }, relic: 'crown' };
    const code = encodeBuild(l);
    expect(code.startsWith('HD1.')).toBe(true);
    expect(code.length).toBeLessThan(40);
    const back = decodeBuild(code);
    expect(back).toEqual({ ...l, weapon: [{ ...item('sparkeel', 2, ['static', 'echoing']) }, null] });
  });

  it('rejects malformed codes', () => {
    expect(decodeBuild('')).toBeNull();
    expect(decodeBuild('HD1.0.-.-')).toBeNull();
    expect(decodeBuild('HD1.9.-.-.-.-.-')).toBeNull();
    expect(decodeBuild('HD1.0.z1.-.-.-.-')).toBeNull();
  });
});

describe('relics', () => {
  it("Queen's Crown: every socketed trophy also works in the other two kinds of slot", () => {
    const l: Loadout = { frame: 'longbow', weapon: [item('gloop'), null], armor: null, boots: null, relic: 'crown' };
    const kinds = compileLoadout(l).components.map((c) => c.kind);
    expect(kinds).toEqual(expect.arrayContaining(['split', 'decoyOnHurt', 'gooTrail']));
    expect(compileLoadout({ ...l, relic: null }).components.map((c) => c.kind)).toEqual(['split']);
  });

  it('Glass Idol: you take double damage, and spent shots shatter into shards', () => {
    const s = new Sim({ seed: 1, room: FEEL_LAB, loadout: { frame: 'longbow', weapon: [null, null], armor: null, boots: null, relic: 'idol' } });
    s.player.iframes = 0;
    const hp = s.player.hp;
    s.combat.hurtPlayer(s, 1, 0, 0);
    expect(hp - s.player.hp).toBe(2);
    s.combat.spawnPlayerShot(s, PROJ_LOOK.arrow, 0, 0, 1, 0, 20, 0.15, 10, 1, 0);
    let shards = 0;
    for (let i = 0; i < 10; i++) {
      s.step(emptyInput());
      shards = Math.max(shards, s.combat.projectiles.filter((p) => p.alive && p.look === PROJ_LOOK.shard).length);
    }
    expect(shards).toBe(3);
  });
});

describe('mutations', () => {
  it('start from stratum 2 and grow with depth', () => {
    expect(mutationRate(1)).toBe(0);
    expect(mutationRate(2)).toBeGreaterThan(0);
    expect(mutationRate(3)).toBeGreaterThan(mutationRate(2));
  });

  it('a Shellback trick shields a monster; a Gloop trick splits it in two on death', () => {
    const s = new Sim({ seed: 1, room: FEEL_LAB });
    const a = s.combat.spawnEnemy('stringer', 0, -3);
    a.mutation = 'shellback';
    a.hp = a.maxHp = 100;
    s.combat.damageEnemy(s, a, 10, 0, 0, 0, 'proc');
    expect(a.hp).toBeCloseTo(94);
    const b = s.combat.spawnEnemy('stringer', 2, -3);
    b.mutation = 'gloop';
    s.combat.damageEnemy(s, b, 1000, 0, 0, 0, 'proc');
    expect(s.combat.enemies.filter((e) => e.alive && e.kind === 'stringer' && e.generation === 1).length).toBe(2);
  });

  it('a mutated monster drops a mutated (violet) trophy carrying both tricks', () => {
    const s = new Sim({ seed: 3, room: FEEL_LAB, run: true });
    const r = s.run;
    if (!r) throw new Error('no run');
    // The bow kills one-hit mutated Stringers in front of you until one drops (the pity timer makes sure).
    for (let i = 0; i < 20 && !r.drops.length; i++) {
      const e = s.combat.spawnEnemy('stringer', s.player.x, s.player.z - 3);
      e.mutation = 'sparkeel';
      e.hp = 1;
      e.cd = 1e9;
      for (let t = 0; t < 90 && e.alive; t++) s.step(emptyInput());
      s.step(emptyInput());
    }
    const d = r.drops[0];
    expect(d?.tier).toBe('violet');
    expect(d?.item.mutation).toBe('sparkeel');
    const kinds = compileLoadout({ frame: 'longbow', weapon: [d.item, null], armor: null, boots: null }).components.map((c) => c.kind);
    expect(kinds).toEqual(['tether', 'chain']);
  });
});
