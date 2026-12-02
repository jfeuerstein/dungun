import { describe, expect, it } from 'vitest';
import { RunBot } from '../../src/app/runBot';
import { FEEL_LAB } from '../../src/content/rooms';
import { item } from '../../src/sim/combat/loadout';
import { BOSS_FLOOR, SATCHEL_SIZE } from '../../src/sim/run';
import { Sim } from '../../src/sim/sim';
import { emptyInput, type SimEvent } from '../../src/sim/types';

function runSim(seed: number, frame = 'longbow'): Sim {
  return new Sim({ seed, room: FEEL_LAB, frame, run: true });
}

/** Play with the bot until `until` or the tick limit. Returns every event. */
function play(s: Sim, bot: RunBot, ticks: number, until: (s: Sim) => boolean = () => false, godMode = false): SimEvent[] {
  const out: SimEvent[] = [];
  const f = emptyInput();
  for (let t = 0; t < ticks; t++) {
    bot.decide(s);
    bot.input(s, f);
    if (godMode) {
      s.player.iframes = 1;
      s.player.hp = s.player.maxHp;
    }
    s.step(f);
    out.push(...s.events);
    if (until(s)) break;
  }
  return out;
}

describe('run structure', () => {
  it('plans floors of one to three rooms, campfires before floors 3 and 6, the boss on floor 6', () => {
    const s = runSim(1);
    const r = s.run;
    expect(r).not.toBeNull();
    if (!r) return;
    for (let f = 1; f <= BOSS_FLOOR; f++) {
      r.floor = f;
      r.planFloor();
      const fights = r.plan.filter((x) => x.kind === 'fight').length;
      if (f === 3 || f === BOSS_FLOOR) expect(r.plan[0].kind).toBe('campfire');
      if (f === BOSS_FLOOR) expect(r.plan.some((x) => x.kind === 'boss')).toBe(true);
      else expect(fights).toBeGreaterThanOrEqual(1);
      expect(fights).toBeLessThanOrEqual(3);
    }
  });

  it('seals the doors once you walk in, sends waves, then opens the way on', () => {
    const s = runSim(2);
    const ev = play(s, new RunBot(), 60 * 120, (x) => x.run?.phase === 'clear', true);
    const types = ev.map((e) => e.type);
    expect(types).toContain('doorsSeal');
    expect(types).toContain('wave');
    expect(types).toContain('roomClear');
    expect(types.indexOf('doorsSeal')).toBeLessThan(types.indexOf('roomClear'));
  });

  it('kills drop trophies; picking one up holds the world still until you choose', () => {
    const s = runSim(3);
    play(s, new RunBot(), 60 * 300, (x) => x.run?.pending !== null, true);
    const r = s.run;
    expect(r?.pending).not.toBeNull();
    const tick = s.tick;
    const px = s.player.x;
    s.step({ ...emptyInput(), moveX: 1 });
    expect(s.player.x).toBe(px);
    expect(s.tick).toBe(tick + 1);
    r?.stashPending();
    expect(r?.pending).toBeNull();
    expect(r?.satchelCount).toBe(1);
  });

  it('the satchel holds six; socketing sends the old trophy to the satchel', () => {
    const s = runSim(4);
    const r = s.run;
    if (!r) throw new Error('no run');
    s.setLoadout({ frame: 'longbow', weapon: [item('gloop', 0), null], armor: null, boots: null });
    for (let i = 0; i < SATCHEL_SIZE; i++) r.satchel[i] = i < SATCHEL_SIZE - 1 ? item('wisp') : null;
    const d = { id: 99, x: 0, z: 0, item: item('shellback', 2), relic: null, tier: 'gold' as const, t: 0, ignored: false };
    r.pending = d;
    r.drops.push(d);
    r.socketPending(s, 'w0');
    expect(s.combat.loadout.weapon[0]?.trophy).toBe('shellback');
    expect(r.satchel.filter((x) => x?.trophy === 'gloop').length).toBe(1);
    expect(r.satchelCount).toBe(SATCHEL_SIZE);
  });

  it('fuses two copies into the next quality, keeping quirks', () => {
    const s = runSim(5);
    const r = s.run;
    if (!r) throw new Error('no run');
    const a = item('gloop', 0, ['heavy']);
    const b = item('gloop', 0, ['static']);
    s.setLoadout({ frame: 'longbow', weapon: [a, null], armor: null, boots: null });
    r.satchel[0] = b;
    expect(r.fusable(s).length).toBe(1);
    const made = r.fuse(s, a, b);
    expect(made?.quality).toBe(1);
    expect(made?.quirks.sort()).toEqual(['heavy', 'static']);
    expect(s.combat.loadout.weapon[0]).toBe(made);
    expect(r.satchel[0]).toBeNull();
  });

  it('dying ends the run: socketed trophies come home, the satchel does not', () => {
    const s = runSim(6);
    const r = s.run;
    if (!r) throw new Error('no run');
    s.setLoadout({ frame: 'longbow', weapon: [item('gloop'), null], armor: null, boots: null });
    r.satchel[0] = item('wisp');
    for (let i = 0; i < 10; i++) {
      s.player.iframes = 0;
      s.combat.hurtPlayer(s, 1, s.player.x, s.player.z - 1, 'shellback');
    }
    // The hit-stop of the last hit and the fall play out first.
    for (let i = 0; i < 120; i++) s.step(emptyInput());
    expect(r.phase).toBe('over');
    expect(r.result?.result).toBe('died');
    expect(r.result?.banked.map((x) => x.trophy)).toEqual(['gloop']);
    // The summary can say what did it.
    expect(r.result?.felledBy).toBe('shellback');
  });

  it('every hit a monster lands says which monster it was', () => {
    const s = runSim(3);
    const ev = play(s, new RunBot(), 60 * 240, (x) => x.run?.phase === 'over');
    const hurts = ev.filter((e): e is Extract<SimEvent, { type: 'hurt' }> => e.type === 'hurt');
    expect(hurts.length).toBeGreaterThan(0);
    for (const h of hurts) expect(h.by, 'a hit with no monster named').not.toBe('');
  });
});

describe('a whole stratum (bot, invulnerable)', () => {
  it('walks five floors, beats the Spore Queen, surfaces with the haul', () => {
    const s = runSim(7, 'longbow');
    const floorStart: number[] = [];
    let lastFloor = 0;
    const ev: SimEvent[] = [];
    const bot = new RunBot({ afterBoss: 'surface' });
    const f = emptyInput();
    for (let t = 0; t < 60 * 60 * 30; t++) {
      bot.decide(s);
      bot.input(s, f);
      s.player.iframes = 1;
      s.player.hp = s.player.maxHp;
      s.step(f);
      ev.push(...s.events);
      const fl = s.run?.floor ?? 0;
      if (fl !== lastFloor) {
        floorStart.push(s.tick);
        lastFloor = fl;
      }
      if (s.run?.phase === 'over') break;
    }
    const r = s.run;
    expect(ev.some((e) => e.type === 'bossDown')).toBe(true);
    expect(r?.result?.result).toBe('surfaced');
    expect(r?.kills ?? 0).toBeGreaterThan(30);
    expect(ev.filter((e) => e.type === 'drop').length).toBeGreaterThan(4);
    // Pacing report (the playtest is the judge; this keeps the numbers visible).
    const secs = floorStart.map((t, i) => ((floorStart[i + 1] ?? s.tick) - t) / 60);
    console.log(`[pacing] floors (s): ${secs.map((x) => x.toFixed(0)).join(', ')}; total ${(s.tick / 60).toFixed(0)} s; kills ${r?.kills}; drops ${ev.filter((e) => e.type === 'drop').length}`);
  }, 120_000);
});
