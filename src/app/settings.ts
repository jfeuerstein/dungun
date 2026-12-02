/**
 * Player settings, kept in localStorage (a convenience: losing them only resets to defaults).
 * Shake and flash have accessibility sliders, as the doc asks; quality steps the render scale down
 * (and is also stepped down automatically when frames run long).
 */

export interface Settings {
  /** Camera shake, 0..1. */
  shake: number;
  /** Hit flashes, 0..1. */
  flash: number;
  sfx: number;
  music: number;
  haptics: boolean;
  /** Ink lines on (off is cheaper and plainer). */
  ink: boolean;
  /** Render scale cap: 2 (sharp), 1.5, 1.25 (fast). */
  scale: number;
  /** Let the game lower the render scale when frames run long. */
  autoQuality: boolean;
  /** Which thumb plays: the pause button and sheet buttons sit on that side. */
  hand: 'right' | 'left';
}

export const DEFAULT_SETTINGS: Settings = { shake: 1, flash: 1, sfx: 0.9, music: 0.55, haptics: true, ink: true, scale: 2, autoQuality: true, hand: 'right' };

const KEY = 'hd.settings';
const clamp01 = (v: unknown, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : d);

export function cleanSettings(raw: unknown): Settings {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const scale = r.scale === 1.25 || r.scale === 1.5 || r.scale === 2 ? r.scale : DEFAULT_SETTINGS.scale;
  return {
    shake: clamp01(r.shake, DEFAULT_SETTINGS.shake),
    flash: clamp01(r.flash, DEFAULT_SETTINGS.flash),
    sfx: clamp01(r.sfx, DEFAULT_SETTINGS.sfx),
    music: clamp01(r.music, DEFAULT_SETTINGS.music),
    haptics: typeof r.haptics === 'boolean' ? r.haptics : DEFAULT_SETTINGS.haptics,
    ink: typeof r.ink === 'boolean' ? r.ink : DEFAULT_SETTINGS.ink,
    scale,
    autoQuality: typeof r.autoQuality === 'boolean' ? r.autoQuality : DEFAULT_SETTINGS.autoQuality,
    hand: r.hand === 'left' ? 'left' : 'right',
  };
}

export function loadSettings(): Settings {
  try {
    const v = localStorage.getItem(KEY);
    return cleanSettings(v ? JSON.parse(v) : null);
  } catch (_e) {
    return { ...DEFAULT_SETTINGS };
  }
}

export function storeSettings(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch (_e) {
    /* private mode */
  }
}

/** The next lower render scale, or null at the bottom. */
export function lowerScale(scale: number): number | null {
  return scale > 1.5 ? 1.5 : scale > 1.25 ? 1.25 : null;
}

/**
 * Adaptive quality: watches frame times; after a few seconds of long frames, asks for one step down.
 * Pure: feed it frame durations (s), it answers when to step.
 */
export class FrameWatch {
  private sum = 0;
  private n = 0;
  private cooldown = 4;
  constructor(private readonly budgetMs = 24, private readonly windowS = 3) {}
  /** Returns true when the render scale should step down. */
  frame(dt: number): boolean {
    this.cooldown -= dt;
    if (this.cooldown > 0) return false;
    this.sum += dt;
    this.n++;
    if (this.sum < this.windowS) return false;
    const meanMs = (this.sum / this.n) * 1000;
    this.sum = 0;
    this.n = 0;
    if (meanMs > this.budgetMs) {
      this.cooldown = 6;
      return true;
    }
    return false;
  }
}
