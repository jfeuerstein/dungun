import { describe, expect, it } from 'vitest';
import { FAMILY_OFFSET_DB, MAX_LEVEL_DB, REFERENCE_DB, levelGain, measuredDb } from '../../src/audio/mix';

const manifests = import.meta.glob<{ sfx: Record<string, string[]> }>('../../assets/audio/manifest.json', { eager: true, import: 'default' });
const SFX = Object.values(manifests)[0]?.sfx ?? {};
const db = (g: number): number => 20 * Math.log10(g);

describe('sound mix', () => {
  it('measures every sound effect file', () => {
    for (const files of Object.values(SFX)) for (const f of files) expect(measuredDb(f), f).not.toBeNull();
  });

  it('levels the variants of a sound to the same loudness', () => {
    for (const [id, files] of Object.entries(SFX)) {
      const after = files.map((f) => (measuredDb(f) ?? 0) + db(levelGain(id, f)));
      const spread = Math.max(...after) - Math.min(...after);
      expect(spread, `${id}: ${after.map((x) => x.toFixed(1)).join(', ')}`).toBeLessThan(0.5);
    }
  });

  it('puts warnings and getting hurt above the reference, the campfire bed below', () => {
    const at = (id: string): number => {
      const f = SFX[id]?.[0];
      return f ? (measuredDb(f) ?? 0) + db(levelGain(id, f)) : NaN;
    };
    expect(at('player_hurt')).toBeGreaterThan(REFERENCE_DB + 1);
    expect(at('telegraph')).toBeGreaterThan(REFERENCE_DB + 1);
    expect(at('campfire_loop')).toBeLessThan(REFERENCE_DB - 1);
    expect(at('impact_thunk')).toBeCloseTo(REFERENCE_DB + (FAMILY_OFFSET_DB.impact_thunk ?? 0), 1);
  });

  it('never boosts or cuts a file by more than the limit', () => {
    for (const [id, files] of Object.entries(SFX)) for (const f of files) expect(Math.abs(db(levelGain(id, f)))).toBeLessThanOrEqual(MAX_LEVEL_DB + 1e-9);
    expect(levelGain('impact_thunk', 'sfx/not_measured.mp3')).toBe(1);
  });
});
