import { describe, expect, it } from 'vitest';
import { FRAMES } from '../../src/content/frames';
import { FEEL } from '../../src/sim/constants';
import { feelRuleViolation, resolveFeel } from '../../src/sim/combat/feel';

const bow = FRAMES.longbow.feel;

describe('feel resolver', () => {
  it('with no trophies, is the frame profile', () => {
    expect(resolveFeel(bow, [])).toEqual({ ...bow, sound: [...bow.sound] });
  });

  it('hit-stop takes the highest value, capped', () => {
    expect(resolveFeel(bow, [{ hitStopMs: 10 }, { hitStopMs: 80 }]).hitStopMs).toBe(80);
    expect(resolveFeel(bow, [{ hitStopMs: 500 }]).hitStopMs).toBe(FEEL.HITSTOP_MAX_MS);
  });

  it('shake adds up but is capped', () => {
    expect(resolveFeel(bow, [{ shake: 0.1 }]).shake).toBeCloseTo(bow.shake + 0.1);
    expect(resolveFeel(bow, [{ shake: 1 }, { shake: 1 }]).shake).toBe(FEEL.SHAKE_CAP);
  });

  it('cadence and movement multipliers stack by multiplying', () => {
    const r = resolveFeel(bow, [{ cadence: 1.5 }, { cadence: 2 }, { moveMul: 0.9 }, { moveMul: 0.9 }]);
    expect(r.cadence).toBeCloseTo(3);
    expect(r.moveMul).toBeCloseTo(0.81);
  });

  it('knockback adds up, so a pull can cancel a push', () => {
    expect(resolveFeel(bow, [{ knockback: -bow.knockback }]).knockback).toBeCloseTo(0);
  });

  it('layers at most three sound families, frame first, without repeats', () => {
    const r = resolveFeel(bow, [{ sound: ['ping'] }, { sound: ['squish', 'thunk'] }, { sound: ['crackle'] }]);
    expect(r.sound).toEqual(['thunk', 'ping', 'squish']);
  });
});

describe('the feel rule', () => {
  it('rejects a contribution that only changes shake', () => {
    expect(feelRuleViolation({ shake: 0.2 })).not.toBeNull();
    expect(feelRuleViolation({})).not.toBeNull();
  });
  it('accepts any non-visual change', () => {
    expect(feelRuleViolation({ cadence: 1.2 })).toBeNull();
    expect(feelRuleViolation({ sound: ['ping'] })).toBeNull();
    expect(feelRuleViolation({ hitStopMs: 30 })).toBeNull();
    expect(feelRuleViolation({ knockback: -3 })).toBeNull();
    expect(feelRuleViolation({ moveMul: 0.85 })).toBeNull();
  });
  it('every frame passes it', () => {
    for (const f of Object.values(FRAMES)) expect(feelRuleViolation(f.feel), f.id).toBeNull();
  });
});

describe('frames feel different (pillar 2, in numbers)', () => {
  it('each pair of frames differs in attack rule and in at least two non-visual feel parameters', () => {
    const list = Object.values(FRAMES);
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i];
        const b = list[j];
        expect(a.rule, `${a.id} vs ${b.id}`).not.toBe(b.rule);
        let diffs = 0;
        if (Math.abs(a.feel.hitStopMs - b.feel.hitStopMs) >= 20) diffs++;
        if (Math.abs(a.feel.knockback - b.feel.knockback) >= 2) diffs++;
        if (Math.abs(a.feel.moveMul - b.feel.moveMul) >= 0.1) diffs++;
        if (Math.abs(a.feel.soundRate - b.feel.soundRate) >= 0.2) diffs++;
        if (Math.abs(a.interval - b.interval) >= 0.2) diffs++;
        expect(diffs, `${a.id} vs ${b.id}`).toBeGreaterThanOrEqual(2);
      }
    }
  });
});
