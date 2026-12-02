/**
 * Combo fuzzer: random loadouts (frame, four sockets, quality, quirks) fight a full roster headless.
 * Whatever combination comes up, the sim must stay finite and inside its caps, and a step must stay
 * cheap. Seeded, so a failure names a reproducible loadout.
 */
import { describe, expect, it } from 'vitest';
import { FRAME_ORDER } from '../../src/content/frames';
import { HOLLOWS_ROSTER } from '../../src/content/monsters';
import { QUIRK_ORDER, type QuirkKind } from '../../src/content/quirks';
import { TROPHY_ORDER, type Quality } from '../../src/content/trophies';
import { MAX_GEN } from '../../src/sim/combat/behaviors';
import { MAX_PROJECTILES } from '../../src/sim/combat/combat';
import { item, type Loadout, type TrophyItem } from '../../src/sim/combat/loadout';
import { FEEL } from '../../src/sim/constants';
import { Rng } from '../../src/sim/rng';
import { Sim } from '../../src/sim/sim';
import { FEEL_LAB } from '../../src/content/rooms';
import { botInput } from '../../src/app/bot';
import { emptyInput } from '../../src/sim/types';

const RUNS = 24;
const TICKS = 60 * 25;

function randomItem(rng: Rng): TrophyItem | null {
  if (rng.chance(0.15)) return null;
  const quirks: QuirkKind[] = [];
  const n = rng.int(3);
  for (let i = 0; i < n; i++) quirks.push(rng.pick(QUIRK_ORDER));
  return item(rng.pick(TROPHY_ORDER), rng.int(3) as Quality, [...new Set(quirks)]);
}

function randomLoadout(rng: Rng): Loadout {
  return { frame: rng.pick(FRAME_ORDER), weapon: [randomItem(rng), randomItem(rng)], armor: randomItem(rng), boots: randomItem(rng) };
}

const describeLoadout = (l: Loadout): string =>
  [l.frame, ...[l.weapon[0], l.weapon[1], l.armor, l.boots].map((x) => (x ? `${x.trophy}:${x.quality}${x.quirks.length ? `[${x.quirks.join(',')}]` : ''}` : '-'))].join(' ');

describe('combo fuzzer', () => {
  it(`${RUNS} random loadouts survive ${TICKS / 60} s of fighting the whole roster`, () => {
    const rng = new Rng(20261202);
    let worstStepMs = 0;
    let totalMs = 0;
    let steps = 0;
    for (let run = 0; run < RUNS; run++) {
      const l = randomLoadout(rng);
      const label = describeLoadout(l);
      const s = new Sim({ seed: run + 1, room: FEEL_LAB, loadout: l, waves: true, roster: [...HOLLOWS_ROSTER] });
      const input = emptyInput();
      for (let t = 0; t < TICKS; t++) {
        botInput(t, input);
        const t0 = performance.now();
        s.step(input);
        const ms = performance.now() - t0;
        totalMs += ms;
        steps++;
        if (t > 60) worstStepMs = Math.max(worstStepMs, ms);
        expect(s.combat.liveProjectiles, label).toBeLessThanOrEqual(MAX_PROJECTILES);
        expect(s.combat.hitStop, label).toBeLessThanOrEqual(Math.round((FEEL.HITSTOP_MAX_MS / 1000) * 60));
      }
      const p = s.player;
      expect(Number.isFinite(p.x) && Number.isFinite(p.z), `${label}: player position`).toBe(true);
      expect(Math.abs(p.x) <= s.room.width / 2 && Math.abs(p.z) <= s.room.depth / 2, `${label}: player in the room`).toBe(true);
      for (const e of s.combat.enemies) {
        expect(Number.isFinite(e.x) && Number.isFinite(e.z) && Number.isFinite(e.hp), `${label}: enemy ${e.kind}`).toBe(true);
      }
      for (const pr of s.combat.projectiles) {
        if (!pr.alive) continue;
        expect(pr.gen, label).toBeLessThanOrEqual(MAX_GEN);
        expect(Number.isFinite(pr.x) && Number.isFinite(pr.damage), label).toBe(true);
      }
      // The live counter agrees with the pool.
      expect(s.combat.projectiles.filter((x) => x.alive).length, label).toBe(s.combat.liveProjectiles);
    }
    // Cheap on average; a single step can spike under a test runner, so the worst gets slack.
    expect(totalMs / steps).toBeLessThan(1.0);
    expect(worstStepMs).toBeLessThan(40);
  }, 120_000);
});
