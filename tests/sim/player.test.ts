import { beforeEach, describe, expect, it } from 'vitest';
import { FEEL_LAB } from '../../src/content/rooms';
import { DT, feel, resetFeel } from '../../src/sim/constants';
import { Sim } from '../../src/sim/sim';
import { emptyInput, type InputFrame } from '../../src/sim/types';

const OPEN_ROOM = { id: 'open', grid: ['.....', '.....', '.....', '..@..', '.....', '.....'] };

function run(sim: Sim, input: Partial<InputFrame>, ticks: number): string[] {
  const events: string[] = [];
  const f = { ...emptyInput(), ...input };
  for (let i = 0; i < ticks; i++) {
    sim.step(f);
    for (const e of sim.events) events.push(e.type);
    f.dodge = false;
  }
  return events;
}

describe('movement', () => {
  beforeEach(() => resetFeel());

  it('reaches top speed quickly and stops quickly', () => {
    const sim = new Sim({ seed: 1, room: OPEN_ROOM });
    run(sim, { moveX: 1 }, Math.ceil(feel.MOVE_ACCEL_TIME / DT) + 1);
    expect(sim.player.vx).toBeCloseTo(feel.MOVE_SPEED, 3);
    run(sim, {}, Math.ceil(feel.MOVE_DECEL_TIME / DT) + 1);
    expect(sim.player.vx).toBeCloseTo(0, 6);
  });

  it('ignores stick deflection inside the dead zone', () => {
    const sim = new Sim({ seed: 1, room: OPEN_ROOM });
    const x0 = sim.player.x;
    run(sim, { moveX: feel.STICK_DEADZONE * 0.5 }, 30);
    expect(sim.player.x).toBe(x0);
  });

  it('turns to face its travel', () => {
    const sim = new Sim({ seed: 1, room: OPEN_ROOM });
    run(sim, { moveX: 1 }, 30);
    expect(sim.player.facing).toBeCloseTo(Math.PI / 2, 2);
  });

  it('never leaves the room, and slides along walls', () => {
    const sim = new Sim({ seed: 1, room: OPEN_ROOM });
    run(sim, { moveX: 1, moveZ: -0.3 }, 300);
    const p = sim.player;
    expect(p.x).toBeLessThanOrEqual(sim.room.width / 2 - feel.PLAYER_RADIUS + 1e-9);
    expect(p.z).toBeLessThan(sim.room.spawn.z - 1);
  });

  it('is pushed out of solid props', () => {
    const sim = new Sim({ seed: 1, room: { id: 'p', grid: ['.....', '..P..', '..@..'] } });
    run(sim, { moveZ: -1 }, 120);
    const pillar = sim.room.solids[0];
    expect(sim.player.z).toBeGreaterThanOrEqual(pillar.z1 + feel.PLAYER_RADIUS - 1e-6);
  });
});

describe('dodge', () => {
  beforeEach(() => resetFeel());

  it('dashes DODGE_DISTANCE the way it was flicked, with invulnerability', () => {
    const sim = new Sim({ seed: 1, room: OPEN_ROOM });
    const x0 = sim.player.x;
    const ev = run(sim, { dodge: true, dodgeX: 1, dodgeZ: 0 }, 1);
    expect(ev).toContain('dodgeStart');
    expect(sim.player.iframes).toBeGreaterThan(0);
    run(sim, {}, Math.ceil(feel.DODGE_TIME / DT) + 2);
    expect(sim.player.x - x0).toBeGreaterThan(feel.DODGE_DISTANCE * 0.9);
    expect(sim.player.x - x0).toBeLessThan(feel.DODGE_DISTANCE * 1.1);
  });

  it('cannot dodge again until the cooldown ends', () => {
    const sim = new Sim({ seed: 1, room: OPEN_ROOM });
    run(sim, { dodge: true, dodgeX: 1 }, 1);
    run(sim, {}, 20);
    const ev = run(sim, { dodge: true, dodgeX: -1 }, 1);
    expect(ev).not.toContain('dodgeStart');
    expect(ev).toContain('dodgeDenied');
    run(sim, {}, Math.ceil(feel.DODGE_COOLDOWN / DT));
    expect(run(sim, { dodge: true, dodgeX: -1 }, 1)).toContain('dodgeStart');
  });

  it('buffers a flick made just before the cooldown ends', () => {
    const sim = new Sim({ seed: 1, room: OPEN_ROOM });
    run(sim, { dodge: true, dodgeX: 1 }, 1);
    const early = Math.floor(feel.DODGE_BUFFER / DT) - 2;
    run(sim, {}, Math.ceil(feel.DODGE_COOLDOWN / DT) - early - 1);
    const ev = run(sim, { dodge: true, dodgeX: -1 }, 1);
    expect(ev).not.toContain('dodgeStart');
    expect(run(sim, {}, early + 2)).toContain('dodgeStart');
  });

  it('without a flick direction, dashes along the stick', () => {
    const sim = new Sim({ seed: 1, room: OPEN_ROOM });
    run(sim, { dodge: true, moveZ: -1 }, 1);
    expect(sim.player.dodgeDz).toBeCloseTo(-1, 6);
  });
});

describe('determinism', () => {
  it('the same inputs give bit-identical state', () => {
    const a = new Sim({ seed: 7, room: FEEL_LAB });
    const b = new Sim({ seed: 7, room: FEEL_LAB });
    for (let t = 0; t < 600; t++) {
      const f: InputFrame = { moveX: Math.cos(t * 0.05), moveZ: Math.sin(t * 0.031), dodge: t % 97 === 0, dodgeX: 0.6, dodgeZ: -0.8 };
      a.step(f);
      b.step(f);
    }
    expect(a.player).toEqual(b.player);
  });
});
