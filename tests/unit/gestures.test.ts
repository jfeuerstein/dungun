import { beforeEach, describe, expect, it } from 'vitest';
import { Gestures } from '../../src/input/gestures';
import { feel, resetFeel } from '../../src/sim/constants';

const H = 844;

function make(): Gestures {
  const g = new Gestures();
  g.setViewport(390, H);
  return g;
}

describe('floating stick', () => {
  beforeEach(() => resetFeel());

  it('anchors where the thumb lands and reports deflection in screen axes', () => {
    const g = make();
    g.down(1, 200, 600);
    expect(g.sample().moveX).toBe(0);
    g.move(1, 200 + feel.STICK_RADIUS_PX / 2, 600);
    const f = g.sample();
    expect(f.moveX).toBeCloseTo(0.5, 5);
    expect(f.moveZ).toBeCloseTo(0, 5);
    g.move(1, 200, 600 + feel.STICK_RADIUS_PX);
    expect(g.sample().moveZ).toBeCloseTo(1, 5);
  });

  it('pulls the anchor along past the rim, so reversing responds at once', () => {
    const g = make();
    g.down(1, 100, 600);
    g.sample();
    // A slow drag (no flick) to three radii right...
    const R = feel.STICK_RADIUS_PX;
    for (let i = 1; i <= 60; i++) {
      g.move(1, 100 + (3 * R * i) / 60, 600);
      g.sample();
    }
    // ...then slowly back by one radius: the stick now reads centred, not still full right.
    for (let i = 1; i <= 30; i++) {
      g.move(1, 100 + 3 * R - (R * i) / 30, 600);
      g.sample();
    }
    expect(Math.abs(g.sample().moveX)).toBeLessThan(0.01);
  });

  it('ignores touches that start in the top of the screen (HUD)', () => {
    const g = make();
    g.down(1, 200, 50);
    g.move(1, 260, 50);
    const f = g.sample();
    expect(f.moveX).toBe(0);
    expect(g.touching).toBe(false);
  });

  it('stops when the thumb lifts', () => {
    const g = make();
    g.down(1, 200, 600);
    g.move(1, 260, 600);
    for (let i = 0; i < 20; i++) g.sample();
    g.up(1, 260, 600);
    expect(g.sample().moveX).toBe(0);
  });
});

describe('flick dodge', () => {
  beforeEach(() => resetFeel());

  it('a quick swipe that lifts is a dodge the way the thumb went', () => {
    const g = make();
    g.down(1, 200, 600);
    g.sample();
    g.move(1, 160, 600);
    g.sample();
    g.up(1, 150, 600);
    const f = g.sample();
    expect(f.dodge).toBe(true);
    expect(f.dodgeX).toBeCloseTo(-1, 5);
    expect(f.dodgeZ).toBeCloseTo(0, 5);
  });

  it('a slow drag that lifts is not a dodge', () => {
    const g = make();
    g.down(1, 200, 600);
    let fired = false;
    for (let i = 1; i <= 60; i++) {
      g.move(1, 200 + i, 600);
      fired ||= g.sample().dodge;
    }
    g.up(1, 260, 600);
    fired ||= g.sample().dodge;
    expect(fired).toBe(false);
  });

  it('a short tap that barely moves is not a dodge', () => {
    const g = make();
    g.down(1, 200, 600);
    g.sample();
    g.up(1, 205, 603);
    expect(g.sample().dodge).toBe(false);
  });

  it('a sudden fast stroke mid-drag dodges and re-anchors the stick under the thumb', () => {
    const g = make();
    g.down(1, 200, 600);
    for (let i = 0; i < 30; i++) {
      g.move(1, 200, 600 + i);
      g.sample();
    }
    // 120 px up in 3 ticks: 2400 px/s.
    let f = g.sample();
    for (let k = 1; k <= 3 && !f.dodge; k++) {
      g.move(1, 200, 629 - k * 40);
      f = g.sample();
    }
    expect(f.dodge).toBe(true);
    expect(f.dodgeZ).toBeLessThan(-0.9);
    // Re-anchored: the stick reads near centre straight after.
    expect(Math.abs(g.sample().moveZ)).toBeLessThan(0.05);
  });

  it('one stroke never fires two dodges', () => {
    const g = make();
    g.down(1, 200, 600);
    g.sample();
    let count = 0;
    for (let k = 1; k <= 4; k++) {
      g.move(1, 200 - k * 50, 600);
      if (g.sample().dodge) count++;
    }
    g.up(1, 0, 600);
    if (g.sample().dodge) count++;
    expect(count).toBe(1);
  });
});
