/**
 * The feel resolver: combines the frame's, the trophies' and the quirks' feel profiles into the one
 * runtime profile that drives hit-stop, shake, knockback, cadence, movement weight and impact sound
 * (docs/DESIGN.md, "How profiles combine"):
 *
 * - hit-stop takes the highest value (one heavy trophy makes the whole build feel heavy);
 * - shake adds up, capped;
 * - knockback adds up (a pull and a push cancel);
 * - cadence and movement multipliers multiply;
 * - up to three sound families layer, the frame's first, then in socket order, without repeats;
 * - sound rate multiplies (a heavy trophy lowers the pitch of every hit).
 */
import { feel } from '../constants';
import type { FeelProfile, SoundFamily } from './types';

/** A trophy or quirk's contribution: only the fields it changes. Multipliers default to 1. */
export type FeelDelta = Partial<FeelProfile>;

export const MAX_SOUND_LAYERS = 3;

export function resolveFeel(base: FeelProfile, deltas: readonly FeelDelta[]): FeelProfile {
  let hitStopMs = base.hitStopMs;
  let shake = base.shake;
  let knockback = base.knockback;
  let cadence = base.cadence;
  let moveMul = base.moveMul;
  let soundRate = base.soundRate;
  const sound: SoundFamily[] = [];
  for (const s of base.sound) if (!sound.includes(s) && sound.length < MAX_SOUND_LAYERS) sound.push(s);
  for (const d of deltas) {
    if (d.hitStopMs !== undefined && d.hitStopMs > hitStopMs) hitStopMs = d.hitStopMs;
    if (d.shake !== undefined) shake += d.shake;
    if (d.knockback !== undefined) knockback += d.knockback;
    if (d.cadence !== undefined) cadence *= d.cadence;
    if (d.moveMul !== undefined) moveMul *= d.moveMul;
    if (d.soundRate !== undefined) soundRate *= d.soundRate;
    if (d.sound) for (const s of d.sound) if (!sound.includes(s) && sound.length < MAX_SOUND_LAYERS) sound.push(s);
  }
  return {
    hitStopMs: Math.min(hitStopMs, feel.HITSTOP_MAX_MS),
    shake: Math.min(shake, feel.SHAKE_CAP),
    knockback,
    cadence: Math.max(0.1, cadence),
    moveMul: Math.max(0.3, moveMul),
    sound,
    soundRate,
  };
}

/**
 * The feel rule: a contribution must change at least one non-visual parameter (cadence, weight,
 * knockback, hit-stop or sound). Returns why it fails, or null.
 */
export function feelRuleViolation(d: FeelDelta): string | null {
  const changes =
    (d.hitStopMs !== undefined && d.hitStopMs > 0) ||
    (d.knockback !== undefined && d.knockback !== 0) ||
    (d.cadence !== undefined && d.cadence !== 1) ||
    (d.moveMul !== undefined && d.moveMul !== 1) ||
    (d.sound !== undefined && d.sound.length > 0) ||
    (d.soundRate !== undefined && d.soundRate !== 1);
  return changes ? null : 'changes no non-visual feel parameter (cadence, weight, knockback, hit-stop or sound)';
}
