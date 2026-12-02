import { beforeEach, describe, expect, it } from 'vitest';
import { FRAMES } from '../../src/content/frames';
import { MONSTERS } from '../../src/content/monsters';
import { DT, feel, resetFeel } from '../../src/sim/constants';
import { Sim } from '../../src/sim/sim';
import { emptyInput, type InputFrame } from '../../src/sim/types';

const ROOM = { id: 'arena', grid: ['.....', '.....', '.....', '.....', '.....', '.....', '..@..', '.....'] };

function sim(frame: string): Sim {
  return new Sim({ seed: 3, room: ROOM, frame });
}

function run(s: Sim, input: Partial<InputFrame>, ticks: number): string[] {
  const out: string[] = [];
  const f = { ...emptyInput(), ...input };
  for (let i = 0; i < ticks; i++) {
    s.step(f);
    for (const e of s.events) out.push(e.type);
    f.dodge = false;
  }
  return out;
}

/** A target that never attacks (huge cooldown) at (x, z). */
function target(s: Sim, x: number, z: number, kind = 'gloop'): number {
  const e = s.combat.spawnEnemy(kind, x, z);
  e.cd = 1e9;
  return e.id;
}

describe('Longbow: fires while you stand still', () => {
  beforeEach(() => resetFeel());

  it('shoots the nearest enemy only while standing still', () => {
    const s = sim('longbow');
    target(s, s.player.x, s.player.z - 6);
    const moving = run(s, { moveX: 1 }, 60);
    expect(moving).not.toContain('shoot');
    run(s, {}, 10);
    const still = run(s, {}, 90);
    expect(still.filter((e) => e === 'shoot').length).toBeGreaterThanOrEqual(2);
  });

  it('arrows hit, hurt and knock the target away from the player', () => {
    const s = sim('longbow');
    target(s, s.player.x, s.player.z - 5);
    const e = s.combat.enemies[0];
    let hit = false;
    for (let i = 0; i < 60 && !hit; i++) {
      s.step(emptyInput());
      hit = s.events.some((x) => x.type === 'hit');
    }
    expect(hit).toBe(true);
    expect(e.hp).toBeLessThan(e.maxHp);
    // Knockback points up the screen, away from the archer below.
    expect(e.kz).toBeLessThan(0);
  });

  it('fires at the frame interval, not faster', () => {
    const s = sim('longbow');
    target(s, s.player.x, s.player.z - 8, 'dummy');
    run(s, {}, 30);
    const ev = run(s, {}, Math.round(3 / DT));
    const shots = ev.filter((e) => e === 'shoot').length;
    expect(shots).toBeLessThanOrEqual(Math.ceil(3 / FRAMES.longbow.interval) + 1);
    expect(shots).toBeGreaterThanOrEqual(Math.floor(3 / FRAMES.longbow.interval) - 1);
  });
});

describe('Twin daggers: strike while moving', () => {
  beforeEach(() => resetFeel());

  it('strikes an enemy in reach while moving, never while still', () => {
    const s = sim('daggers');
    target(s, s.player.x + 1.2, s.player.z, 'dummy');
    expect(run(s, {}, 60)).not.toContain('strike');
    // Circle around the dummy, staying in reach.
    const ev: string[] = [];
    for (let i = 0; i < 90; i++) ev.push(...run(s, { moveX: Math.cos(i * 0.2) * 0.4, moveZ: Math.sin(i * 0.2) * 0.4 }, 1));
    expect(ev.filter((e) => e === 'strike').length).toBeGreaterThan(5);
  });

  it('hits everything in the arc toward the target, nothing behind', () => {
    const s = sim('daggers');
    const front = target(s, s.player.x, s.player.z - 1.2);
    const side = target(s, s.player.x + 0.6, s.player.z - 1.1);
    const behind = target(s, s.player.x, s.player.z + 1.6);
    const hits: number[] = [];
    for (let i = 0; i < 12; i++) {
      s.step({ ...emptyInput(), moveX: 0.3 * (i % 2 ? 1 : -1) });
      for (const e of s.events) if (e.type === 'hit') hits.push(e.enemy);
    }
    expect(hits).toContain(front);
    expect(hits).toContain(side);
    expect(hits).not.toContain(behind);
  });
});

describe('Warhammer: charge while still, slam the densest cluster', () => {
  beforeEach(() => resetFeel());

  it('slams after the charge time, not before', () => {
    const s = sim('warhammer');
    target(s, s.player.x, s.player.z - 1.5);
    const charge = FRAMES.warhammer.slam?.charge ?? 0.8;
    const early = run(s, {}, Math.floor(charge / DT) - 6);
    expect(early).not.toContain('slam');
    expect(run(s, {}, 20)).toContain('slam');
  });

  it('moving resets the charge', () => {
    const s = sim('warhammer');
    target(s, s.player.x, s.player.z - 1.5);
    for (let k = 0; k < 6; k++) {
      expect(run(s, {}, 30)).not.toContain('slam');
      run(s, { moveX: k % 2 ? 1 : -1 }, 4);
    }
  });

  it('lands on the cluster rather than the nearest lone enemy', () => {
    const s = sim('warhammer');
    const p = s.player;
    // Dummies hold still, so the test measures the targeting, not the walking.
    target(s, p.x - 1.5, p.z - 0.5, 'dummy');
    const c1 = target(s, p.x + 1.8, p.z - 1.2, 'dummy');
    const c2 = target(s, p.x + 2.3, p.z - 1.6, 'dummy');
    const c3 = target(s, p.x + 1.6, p.z - 1.9, 'dummy');
    const hits: number[] = [];
    for (let i = 0; i < 80; i++) {
      s.step(emptyInput());
      for (const e of s.events) if (e.type === 'hit') hits.push(e.enemy);
    }
    expect(hits).toEqual(expect.arrayContaining([c1, c2, c3]));
    expect(hits.length).toBe(3);
  });

  it('a slam staggers an enemy out of its wind-up', () => {
    const s = sim('warhammer');
    // Charge on a dummy, then a gloop starts its wind-up beside it just before the slam lands.
    target(s, s.player.x, s.player.z - 1.8, 'dummy');
    run(s, {}, 20);
    const e = s.combat.spawnEnemy('gloop', s.player.x + 0.5, s.player.z - 1.9);
    e.hp = e.maxHp = 1000;
    e.cd = 0;
    let staggered = false;
    for (let i = 0; i < 60 && !staggered; i++) {
      s.step(emptyInput());
      staggered = s.events.some((x) => x.type === 'stagger');
    }
    expect(staggered).toBe(true);
    expect(e.state).toBe('recover');
  });

  it('slows the player (weight)', () => {
    expect(sim('warhammer').player.speedMul).toBeCloseTo(FRAMES.warhammer.feel.moveMul);
  });
});

describe('hit-stop', () => {
  beforeEach(() => resetFeel());

  it('a heavy hit freezes the world for its hit-stop, then everything resumes', () => {
    const s = sim('warhammer');
    target(s, s.player.x, s.player.z - 1.5);
    s.combat.enemies[0].hp = 1000;
    let ticks = 0;
    while (!s.events.some((e) => e.type === 'slam') && ticks < 200) {
      s.step(emptyInput());
      ticks++;
    }
    const frozen = Math.round((FRAMES.warhammer.feel.hitStopMs / 1000) * 60);
    expect(s.combat.hitStop).toBe(frozen);
    const e = s.combat.enemies[0];
    const x0 = e.x;
    const z0 = e.z;
    run(s, {}, frozen);
    expect(e.x).toBe(x0);
    expect(e.z).toBe(z0);
    run(s, {}, 3);
    expect(e.x !== x0 || e.z !== z0).toBe(true);
  });

  it('a flick during the freeze still dodges when it ends', () => {
    const s = sim('warhammer');
    s.combat.addHitStop(100);
    const ev = run(s, { dodge: true, dodgeX: 1 }, 1);
    expect(ev).not.toContain('dodgeStart');
    expect(run(s, {}, 10)).toContain('dodgeStart');
  });
});

describe('enemy attacks', () => {
  beforeEach(() => resetFeel());

  it('every attack is telegraphed for its full wind-up first', () => {
    const s = sim('longbow');
    s.combat.feels[0].cadence = 1e-6;
    const e = s.combat.spawnEnemy('gloop', s.player.x, s.player.z - 2.5);
    e.cd = 0;
    let tTele = -1;
    let tAttack = -1;
    for (let i = 0; i < 120 && tAttack < 0; i++) {
      s.step(emptyInput());
      for (const ev of s.events) {
        if (ev.type === 'telegraph' && tTele < 0) tTele = s.tick;
        if (ev.type === 'enemyAttack') tAttack = s.tick;
      }
    }
    expect(tTele).toBeGreaterThan(0);
    expect((tAttack - tTele) * DT).toBeCloseTo(MONSTERS.gloop.windup, 1);
  });

  it('a lunge hurts, and a dodge through it does not', () => {
    const hurt = (dodge: boolean): number => {
      const s = sim('longbow');
      s.combat.feels[0].cadence = 1e-6;
      const e = s.combat.spawnEnemy('gloop', s.player.x, s.player.z - 2.5);
      e.cd = 0;
      for (let i = 0; i < 90; i++) {
        const f = emptyInput();
        if (dodge && s.combat.telegraphs.some((t) => t.alive && t.t > t.time - 0.05)) {
          f.dodge = true;
          f.dodgeX = 1;
        }
        s.step(f);
      }
      return s.player.maxHp - s.player.hp;
    };
    expect(hurt(false)).toBeGreaterThan(0);
    expect(hurt(true)).toBe(0);
  });

  it('a knocked-out player gets back up with full health after RESPAWN_TIME', () => {
    const s = sim('longbow');
    for (let i = 0; i < s.player.maxHp; i++) {
      s.player.iframes = 0;
      s.combat.hurtPlayer(s, 1, s.player.x, s.player.z - 1);
    }
    expect(s.player.downT).toBeGreaterThan(0);
    const ev = run(s, {}, Math.ceil((feel.RESPAWN_TIME + 0.2) / DT) + 10);
    expect(ev).toContain('up');
    expect(s.player.hp).toBe(s.player.maxHp);
  });
});

describe('feel lab waves', () => {
  it('sends a new wave once the last one is dead', () => {
    const s = new Sim({ seed: 1, room: { id: 'w', grid: ['.e.e.', '.....', '..@..'] }, waves: true });
    expect(run(s, {}, 90)).toContain('wave');
    for (const e of s.combat.enemies) if (!e.dummy) s.combat.damageEnemy(s, e, 1e6, 0, 0, 0);
    expect(run(s, {}, Math.ceil((feel.WAVE_DELAY + 0.5) / DT))).toContain('wave');
    expect(s.wave).toBe(2);
  });
});

describe('determinism with combat', () => {
  it('two fights with the same inputs end bit-identical', () => {
    const play = (): Sim => {
      const s = new Sim({ seed: 9, room: ROOM, frame: 'daggers', waves: true, roster: ['gloop', 'stringer'] });
      for (let t = 0; t < 1200; t++) s.step({ moveX: Math.cos(t * 0.03), moveZ: Math.sin(t * 0.021), dodge: t % 113 === 0, dodgeX: 0, dodgeZ: -1 });
      return s;
    };
    const a = play();
    const b = play();
    expect(a.player).toEqual(b.player);
    expect(a.combat.enemies).toEqual(b.combat.enemies);
    expect(a.tick).toBe(b.tick);
  });
});
