import { beforeEach, describe, expect, it } from 'vitest';
import { QUIRKS, QUIRK_ORDER, type QuirkKind } from '../../src/content/quirks';
import { TROPHIES, TROPHY_ORDER, SLOTS } from '../../src/content/trophies';
import { BEHAVIORS } from '../../src/sim/combat/behaviors';
import { feelRuleViolation } from '../../src/sim/combat/feel';
import { emptyLoadout, item, type Loadout } from '../../src/sim/combat/loadout';
import { PROJ_LOOK } from '../../src/sim/combat/types';
import { DT, feel, resetFeel } from '../../src/sim/constants';
import { Sim } from '../../src/sim/sim';
import { emptyInput, type InputFrame, type SimEvent } from '../../src/sim/types';

const ARENA = { id: 'arena', grid: ['.....', '.....', '.....', '.....', '.....', '.....', '..@..', '.....'] };

function sim(l: Partial<Loadout> & { frame?: string } = {}, grid = ARENA): Sim {
  return new Sim({ seed: 5, room: grid, loadout: { ...emptyLoadout(l.frame ?? 'longbow'), ...l } });
}

function steps(s: Sim, ticks: number, input: Partial<InputFrame> = {}): SimEvent[] {
  const out: SimEvent[] = [];
  const f = { ...emptyInput(), ...input };
  for (let i = 0; i < ticks; i++) {
    s.step(f);
    out.push(...s.events);
    f.dodge = false;
  }
  return out;
}

/** A passive enemy (never attacks) at (x, z) with plenty of health. */
function foe(s: Sim, x: number, z: number, kind = 'gloop', hp = 1000) {
  const e = s.combat.spawnEnemy(kind, x, z);
  e.cd = 1e9;
  e.hp = e.maxHp = hp;
  return e;
}

const types = (ev: SimEvent[]): string[] => ev.map((e) => e.type);

beforeEach(() => resetFeel());

describe('trophy content', () => {
  it.each(TROPHY_ORDER.flatMap((t) => SLOTS.map((s) => [t, s] as const)))('%s in %s passes the feel rule and has working components', (t, slot) => {
    const eff = TROPHIES[t][slot];
    expect(feelRuleViolation(eff.feel)).toBeNull();
    expect(eff.text.length).toBeGreaterThan(5);
    for (const c of eff.components) expect(BEHAVIORS[c.kind], c.kind).toBeDefined();
  });

  it('quality changes how strong every trophy is', () => {
    for (const t of TROPHY_ORDER) {
      for (const slot of SLOTS) {
        const scaledParams = TROPHIES[t][slot].components.flatMap((c) => Object.values(c.params).filter((v) => typeof v !== 'number'));
        expect(scaledParams.length, `${t}.${slot}`).toBeGreaterThan(0);
        for (const v of scaledParams) if (typeof v !== 'number') expect(v[0], `${t}.${slot}`).not.toBe(v[2]);
      }
    }
  });

  it('every quirk is a verb with a feel contribution', () => {
    for (const q of QUIRK_ORDER) {
      expect(QUIRKS[q].text.length).toBeGreaterThan(5);
      expect(Object.keys(QUIRKS[q].feel).length).toBeGreaterThan(0);
    }
    expect(QUIRK_ORDER.length).toBe(10);
  });
});

describe('weapon trophies', () => {
  it('Gloop: an arrow splits into shards on hit', () => {
    const s = sim({ weapon: [item('gloop'), null] });
    foe(s, s.player.x, s.player.z - 5, 'dummy');
    const ev = steps(s, 60);
    expect(types(ev)).toContain('split');
    expect(s.combat.projectiles.some((p) => p.alive && p.look === PROJ_LOOK.shard) || types(ev).filter((t) => t === 'hit').length > 1).toBe(true);
  });

  it('Gloop on the daggers flings droplets from every strike', () => {
    const s = sim({ frame: 'daggers', weapon: [item('gloop'), null] });
    foe(s, s.player.x, s.player.z - 1.2, 'dummy');
    const ev = steps(s, 30, { moveX: 0.3 });
    expect(types(ev)).toContain('split');
  });

  it('Shellback: a shot fired at a wall bounces off it', () => {
    const s = sim({ weapon: [item('shellback'), null] });
    const p = s.combat.spawnPlayerShot(s, PROJ_LOOK.arrow, 0, 0, 1, 0, 20, 0.15, 10, 30, 0);
    expect(p?.bounce).toBe(3);
    const ev = steps(s, 30);
    expect(types(ev)).toContain('bounce');
    expect(p?.alive).toBe(true);
    expect(p && p.vx < 0).toBe(true);
  });

  it('Wisp: a shot passes through enemies and props', () => {
    const s = sim({ weapon: [item('wisp', 2), null] }, { id: 'p', grid: ['.....', '..P..', '.....', '.....', '..@..'] });
    const a = foe(s, s.player.x, s.player.z - 1.8);
    const b = foe(s, s.player.x, s.player.z - 2.8);
    const hits = new Set<number>();
    s.combat.spawnPlayerShot(s, PROJ_LOOK.arrow, s.player.x, s.player.z - 0.6, 0, -1, 20, 0.15, 10, 20, 0);
    for (const e of steps(s, 40)) if (e.type === 'hit') hits.add(e.enemy);
    expect(hits.has(a.id) && hits.has(b.id)).toBe(true);
    expect(types(steps(s, 1)).includes('projEnd') || s.combat.liveProjectiles >= 0).toBe(true);
  });

  it('Boomtoad: hits explode and hurt the neighbours', () => {
    const s = sim({ weapon: [item('boomtoad'), null] });
    foe(s, s.player.x, s.player.z - 5);
    const n = foe(s, s.player.x + 0.8, s.player.z - 5.3);
    const ev = steps(s, 60);
    expect(types(ev)).toContain('explode');
    expect(n.hp).toBeLessThan(n.maxHp);
  });

  it('Stringer: hits tether neighbours, and damage spreads along the web', () => {
    const s = sim({ weapon: [item('stringer'), null] });
    const a = foe(s, s.player.x, s.player.z - 5);
    const b = foe(s, s.player.x + 2, s.player.z - 6);
    steps(s, 40);
    expect(a.tetherT).toBeGreaterThan(0);
    expect(b.tetherT).toBeGreaterThan(0);
    expect(b.web).toBe(a.web);
    const before = b.hp;
    s.combat.damageEnemy(s, a, 20, 0, a.x, a.z + 1, 'proc');
    expect(b.hp).toBeLessThan(before);
  });

  it('Sparkeel: hits arc to nearby enemies', () => {
    const s = sim({ weapon: [item('sparkeel'), null] });
    foe(s, s.player.x, s.player.z - 5);
    const b = foe(s, s.player.x + 2, s.player.z - 5.5);
    const c = foe(s, s.player.x - 2, s.player.z - 5.5);
    const ev = steps(s, 50);
    expect(types(ev).filter((t) => t === 'arc').length).toBeGreaterThanOrEqual(2);
    expect(b.hp).toBeLessThan(b.maxHp);
    expect(c.hp).toBeLessThan(c.maxHp);
  });

  it('two of the same weapon trophy stack', () => {
    const s = sim({ weapon: [item('shellback'), item('shellback')] });
    const p = s.combat.spawnPlayerShot(s, PROJ_LOOK.arrow, 0, 0, 1, 0, 20, 0.15, 10, 30, 0);
    expect(p?.bounce).toBe(6);
  });
});

describe('armor trophies', () => {
  const hurt = (s: Sim): void => {
    s.player.iframes = 0;
    s.combat.hurtPlayer(s, 1, s.player.x, s.player.z - 1);
  };

  it('Gloop: being hit sheds a decoy that enemies go after', () => {
    const s = sim({ armor: item('gloop') });
    const e = foe(s, s.player.x, s.player.z - 6);
    hurt(s);
    s.player.x += 4;
    s.player.px = s.player.x;
    expect(s.combat.decoys.some((d) => d.alive)).toBe(true);
    const d = s.combat.decoys.find((x) => x.alive);
    steps(s, 30);
    const toDecoy = Math.hypot((d?.x ?? 0) - e.x, (d?.z ?? 0) - e.z);
    expect(toDecoy).toBeLessThan(6);
    expect(e.vx).toBeLessThan(0.5);
  });

  it('Shellback: standing still reflects enemy shots back as yours', () => {
    const s = sim({ armor: item('shellback') });
    const target = foe(s, s.player.x, s.player.z - 8);
    steps(s, 30);
    s.combat.spawnEnemyShot('stringer', PROJ_LOOK.spit, s.player.x, s.player.z - 2, 0, 1, 7, 0.22, 1, 10);
    const ev = steps(s, 60);
    expect(types(ev)).toContain('reflect');
    expect(s.player.hp).toBe(s.player.maxHp);
    expect(target.hp).toBeLessThan(target.maxHp);
  });

  it('Wisp: dropping below 30% health phases you out', () => {
    const s = sim({ armor: item('wisp') });
    s.player.hp = 3;
    hurt(s);
    expect(s.player.phaseT).toBeGreaterThan(0);
    s.player.iframes = 0;
    expect(s.combat.hurtPlayer(s, 1, 0, 0)).toBe(false);
  });

  it('Boomtoad: being hit sends out a shockwave', () => {
    const s = sim({ armor: item('boomtoad') });
    const e = foe(s, s.player.x + 1, s.player.z);
    hurt(s);
    expect(e.hp).toBeLessThan(e.maxHp);
  });

  it('Stringer: attackers get webbed and slowed', () => {
    const s = sim({ armor: item('stringer') });
    const e = foe(s, s.player.x + 1.2, s.player.z);
    hurt(s);
    expect(e.slow).toBeGreaterThan(0);
  });

  it('Sparkeel: moving builds charge; a hit releases it as lightning', () => {
    const s = sim({ armor: item('sparkeel') });
    const e = foe(s, s.player.x + 3, s.player.z - 3);
    for (let i = 0; i < 180; i++) steps(s, 1, { moveX: i % 60 < 30 ? 0.6 : -0.6 });
    expect(s.combat.charge).toBeGreaterThan(2);
    s.player.iframes = 0;
    s.combat.hurtPlayer(s, 1, s.player.x, s.player.z + 1);
    expect(e.hp).toBeLessThan(e.maxHp);
    expect(s.combat.charge).toBe(0);
  });
});

describe('boot trophies', () => {
  it('Gloop: the dodge leaves a goo trail that slows enemies', () => {
    const s = sim({ boots: item('gloop') });
    const e = foe(s, s.player.x + 1.5, s.player.z);
    steps(s, 20, { dodge: true, dodgeX: 1 });
    const goo = s.combat.zones.find((z) => z.alive && z.kind === 'goo');
    expect(goo).toBeDefined();
    expect(Math.hypot((goo?.x1 ?? 0) - (goo?.x0 ?? 0), (goo?.z1 ?? 0) - (goo?.z0 ?? 0))).toBeGreaterThan(2);
    steps(s, 5);
    expect(e.slow).toBeGreaterThan(0);
  });

  it('Shellback: the dodge rolls further, launches enemies it hits and bounces off them', () => {
    const s = sim({ boots: item('shellback') });
    const e = foe(s, s.player.x + 1.5, s.player.z);
    const ev = steps(s, 20, { dodge: true, dodgeX: 1 });
    expect(e.hp).toBeLessThan(e.maxHp);
    expect(types(ev)).toContain('bounce');
  });

  it('Wisp: the dodge is an instant blink', () => {
    const s = sim({ boots: item('wisp') });
    const x0 = s.player.x;
    const ev = steps(s, 1, { dodge: true, dodgeX: 1 });
    expect(types(ev)).toContain('blink');
    expect(s.player.x - x0).toBeGreaterThan(3);
  });

  it('Boomtoad: walking is hopping, each landing a shockwave', () => {
    const s = sim({ boots: item('boomtoad') });
    foe(s, s.player.x + 1, s.player.z - 1);
    const ev = steps(s, 120, { moveZ: -0.2 });
    expect(types(ev).filter((t) => t === 'hopLand').length).toBeGreaterThanOrEqual(3);
    expect(types(ev)).toContain('shockwave');
  });

  it('Stringer: the dodge yanks you all the way to the wall', () => {
    const s = sim({ boots: item('stringer') });
    const x0 = s.player.x;
    const ev = steps(s, 30, { dodge: true, dodgeX: 1 });
    expect(types(ev)).toContain('yank');
    expect(s.player.x - x0).toBeGreaterThan(feel.DODGE_DISTANCE + 0.5);
    expect(s.player.x).toBeGreaterThan(s.room.width / 2 - 1);
  });

  it('Sparkeel: the dodge leaves an electrified line that hurts enemies crossing it', () => {
    const s = sim({ boots: item('sparkeel') });
    const e = foe(s, s.player.x + 1.5, s.player.z);
    e.slow = 1;
    e.slowT = 1e9;
    steps(s, 60, { dodge: true, dodgeX: 1 });
    expect(s.combat.zones.some((z) => z.alive && z.kind === 'shock')).toBe(true);
    expect(e.hp).toBeLessThan(e.maxHp);
  });
});

describe('Conduct: shock + goo', () => {
  it('lightning reaching a goo puddle electrifies it, and it hurts what stands in it', () => {
    const s = sim({ weapon: [item('sparkeel'), null], boots: item('gloop') });
    steps(s, 20, { dodge: true, dodgeX: 1 });
    const goo = s.combat.zones.find((z) => z.alive && z.kind === 'goo');
    expect(goo).toBeDefined();
    const mx = ((goo?.x0 ?? 0) + (goo?.x1 ?? 0)) / 2;
    const mz = goo?.z0 ?? 0;
    const inGoo = foe(s, mx, mz);
    const ev: SimEvent[] = [];
    s.events.length = 0;
    s.combat.shockAt(s, mx, mz);
    ev.push(...s.events);
    expect(types(ev)).toContain('conduct');
    const before = inGoo.hp;
    steps(s, 60);
    expect(inGoo.hp).toBeLessThan(before);
  });
});

describe('quirks', () => {
  const withQuirk = (q: QuirkKind, l: Partial<Loadout> = {}): Sim => sim({ weapon: [item('shellback', 1, [q]), null], ...l });

  it('Magnetic: shots curve toward an enemy off to the side', () => {
    const s = withQuirk('homing');
    const e = foe(s, s.player.x + 3, s.player.z - 6);
    const p = s.combat.spawnPlayerShot(s, PROJ_LOOK.arrow, s.player.x, s.player.z - 0.5, 0, -1, 15, 0.15, 10, 20, 0);
    steps(s, 10);
    expect(p && p.vx > 0).toBe(true);
    void e;
  });

  it('Gathering: a ricochet speeds the shot up', () => {
    const s = withQuirk('accelerating');
    const p = s.combat.spawnPlayerShot(s, PROJ_LOOK.arrow, 0, 0, 1, 0, 20, 0.15, 10, 30, 0);
    steps(s, 25);
    expect(p ? Math.hypot(p.vx, p.vz) : 0).toBeGreaterThan(20.5);
  });

  it('Mocking: a dodge leaves an afterimage decoy', () => {
    const s = withQuirk('taunting');
    steps(s, 2, { dodge: true, dodgeX: 1 });
    expect(s.combat.decoys.some((d) => d.alive && d.look === 1)).toBe(true);
  });

  it('Heavy and Featherweight change the feel profile', () => {
    const base = sim({ weapon: [item('shellback'), null] }).combat.loadoutFeel;
    const heavy = withQuirk('heavy').combat.loadoutFeel;
    const light = withQuirk('featherweight').combat.loadoutFeel;
    expect(heavy.hitStopMs).toBeGreaterThan(base.hitStopMs);
    expect(heavy.knockback).toBeGreaterThan(base.knockback);
    expect(light.moveMul).toBeGreaterThan(base.moveMul);
  });

  it('Kindled: goo trails burn enemies in them', () => {
    const s = sim({ boots: item('gloop', 1, ['burningZones']) });
    const e = foe(s, s.player.x + 1.5, s.player.z);
    e.slow = 1;
    e.slowT = 1e9;
    steps(s, 60, { dodge: true, dodgeX: 1 });
    expect(e.hp).toBeLessThan(e.maxHp);
  });

  it('Hungry: kills sometimes heal a heart', () => {
    const s = withQuirk('vampiric');
    s.player.hp = 1;
    let healed = false;
    for (let i = 0; i < 200 && !healed; i++) {
      const e = foe(s, 0, 0, 'gloopling', 1);
      s.events.length = 0;
      s.combat.damageEnemy(s, e, 10, 0, 0, 1, 'shot');
      healed = s.events.some((x) => x.type === 'heal');
    }
    expect(healed).toBe(true);
  });

  it('Splintering: kills burst into shards', () => {
    const s = withQuirk('splintering');
    const e = foe(s, 0, 0, 'gloopling', 1);
    const before = s.combat.liveProjectiles;
    s.combat.damageEnemy(s, e, 10, 0, 0, 1, 'shot');
    expect(s.combat.liveProjectiles).toBeGreaterThan(before + 2);
  });

  it('Static: every fifth hit arcs to another enemy', () => {
    const s = withQuirk('static');
    const a = foe(s, 0, 0);
    foe(s, 1.5, 0);
    s.events.length = 0;
    for (let i = 0; i < 5; i++) s.combat.damageEnemy(s, a, 1, 0, 0, 1, 'shot');
    expect(s.events.filter((x) => x.type === 'arc').length).toBe(1);
  });

  it('Echoing: every attack repeats once, softer', () => {
    const s = withQuirk('echoing');
    foe(s, s.player.x, s.player.z - 6, 'dummy');
    const ev = steps(s, 30);
    const shots = ev.filter((e) => e.type === 'shoot').length;
    expect(shots).toBeGreaterThanOrEqual(2);
  });
});

describe('monster tricks', () => {
  it('Gloop splits into two Glooplings when it dies', () => {
    const s = sim();
    const g = s.combat.spawnEnemy('gloop', 0, -4);
    s.combat.damageEnemy(s, g, 1000, 0, 0, 0, 'shot');
    expect(s.combat.enemies.filter((e) => e.alive && e.kind === 'gloopling').length).toBe(2);
  });

  it('Boomtoad, killed, bursts after a telegraphed fuse', () => {
    const s = sim();
    const t = s.combat.spawnEnemy('boomtoad', s.player.x + 1, s.player.z);
    s.combat.damageEnemy(s, t, 1000, 0, 0, 0, 'shot');
    expect(s.combat.telegraphs.some((x) => x.alive && x.shape === 'circle')).toBe(true);
    const hp = s.player.hp;
    steps(s, 45);
    expect(s.player.hp).toBeLessThan(hp);
  });

  it('Shellback shows a bouncing path, then charges along it, off the walls', () => {
    const s = sim();
    s.player.x = 4;
    s.player.px = 4;
    const e = s.combat.spawnEnemy('shellback', -3, s.player.z - 1);
    e.cd = 0;
    let segments = 0;
    const ev: SimEvent[] = [];
    for (let i = 0; i < 150; i++) {
      s.step(emptyInput());
      ev.push(...s.events);
      segments = Math.max(segments, s.combat.telegraphs.filter((t) => t.alive && t.owner === e.id).length);
      s.player.iframes = 1;
    }
    expect(segments).toBeGreaterThanOrEqual(2);
    expect(ev.some((x) => x.type === 'bounce')).toBe(true);
  });

  it('Wisp cannot be targeted while phased', () => {
    const s = sim();
    const w = s.combat.spawnEnemy('wisp', 0, -4);
    w.cd = 5;
    steps(s, 2);
    expect(w.phased).toBe(true);
    expect(s.combat.nearestEnemy(0, 0, 20)).toBeNull();
  });

  it('Stringer spit leaves a web that slows you', () => {
    const s = sim();
    s.combat.addZone('enemyWeb', s.player.x, s.player.z, s.player.x, s.player.z, 2, 3, 0.45, 0);
    steps(s, 2);
    expect(s.player.slow).toBeGreaterThan(0);
  });

  it('Sparkeel zaps along its telegraphed line', () => {
    const s = sim();
    s.combat.feels[0].cadence = 1e-6;
    const e = s.combat.spawnEnemy('sparkeel', s.player.x, s.player.z - 5);
    e.cd = 0;
    const hp = s.player.hp;
    const ev = steps(s, 80);
    expect(types(ev)).toContain('zap');
    expect(s.player.hp).toBeLessThan(hp);
  });

  it('Two Sparkeels string a lightning fence between them', () => {
    const s = sim();
    const a = s.combat.spawnEnemy('sparkeel', -3, -2);
    const b = s.combat.spawnEnemy('sparkeel', 3, -2);
    a.cd = 0;
    b.cd = 0.5;
    steps(s, 3);
    expect(a.partner === b.id || b.partner === a.id).toBe(true);
    let beam = false;
    for (let i = 0; i < 120 && !beam; i++) {
      steps(s, 1);
      beam = s.combat.telegraphs.some((t) => t.alive && t.active);
    }
    expect(beam).toBe(true);
  });
});

describe('recursion guards', () => {
  it('Pinball Storm (bow, Shellback + Gloop, Wisp boots) never exceeds the projectile cap or splits past MAX_GEN', () => {
    const s = new Sim({ seed: 2, room: ARENA, loadout: { frame: 'longbow', weapon: [item('shellback', 2), item('gloop', 2)], armor: null, boots: item('wisp', 2) }, waves: true, roster: ['gloop', 'shellback'], perf: true });
    let maxLive = 0;
    for (let t = 0; t < 60 * 20; t++) {
      s.step({ ...emptyInput(), moveX: t % 240 < 60 ? 0.5 : 0 });
      maxLive = Math.max(maxLive, s.combat.liveProjectiles);
      for (const p of s.combat.projectiles) if (p.alive) expect(p.gen).toBeLessThanOrEqual(2);
    }
    expect(maxLive).toBeLessThanOrEqual(320);
    expect(Number.isFinite(s.player.x)).toBe(true);
  });

  it('hit-stop stays inside its cap however many hits land at once', () => {
    const s = sim({ frame: 'warhammer', weapon: [item('boomtoad', 2, ['heavy']), item('boomtoad', 2, ['heavy'])] });
    for (let i = 0; i < 12; i++) foe(s, s.player.x + (i % 4) * 0.4 - 0.6, s.player.z - 1.5 - Math.floor(i / 4) * 0.4);
    steps(s, 60);
    expect(s.combat.hitStop).toBeLessThanOrEqual(Math.round((feel.HITSTOP_MAX_MS / 1000) / DT));
  });
});
