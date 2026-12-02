/**
 * The sound-effect mix. Every file is levelled to one reference loudness from its measured mean level
 * (assets/audio/levels.json, written by tools/audio/levels.mjs), so the variants of a sound match and a
 * call-site gain of 1 means the same loudness for every sound. Call sites then set the mix per event
 * (world.ts); the few deliberate exceptions live in FAMILY_OFFSET_DB.
 */

const levelFiles = import.meta.glob<Record<string, number>>('../../assets/audio/levels.json', { eager: true, import: 'default' });
const LEVELS: Record<string, number> = Object.values(levelFiles)[0] ?? {};

/** Mean level every sound effect is brought to, dBFS. */
export const REFERENCE_DB = -19;

/** Sounds that sit above or below the reference on purpose, dB. */
export const FAMILY_OFFSET_DB: Record<string, number> = {
  // Being hit and being warned must cut through a busy fight.
  player_hurt: 3,
  telegraph: 2,
  // The warhammer's slam is the frame's whole payoff.
  hammer_slam: 2,
  // The campfire crackle is a bed under the music.
  campfire_loop: -3,
};

/** Levelling never boosts or cuts a file by more than this, dB (a bad measurement stays harmless). */
export const MAX_LEVEL_DB = 9;

/** Measured mean level of a file, dBFS, or null if it was not measured. */
export function measuredDb(file: string): number | null {
  const v = LEVELS[file];
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/** Linear gain that brings `file` (a variant of sound `id`) to its place in the mix. */
export function levelGain(id: string, file: string): number {
  const m = measuredDb(file);
  if (m === null) return 1;
  const want = REFERENCE_DB + (FAMILY_OFFSET_DB[id] ?? 0);
  const db = Math.max(-MAX_LEVEL_DB, Math.min(MAX_LEVEL_DB, want - m));
  return 10 ** (db / 20);
}
