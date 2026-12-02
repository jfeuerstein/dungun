/** URL parameters. Every one is listed in README.md. */
export interface Params {
  /** Stepped by the test harness (no rAF loop). */
  e2e: boolean;
  /** Register the service worker even under ?e2e. */
  sw: boolean;
  /** No sound. */
  mute: boolean;
  /** The live feel panel. */
  debug: boolean;
  /** Skip the title screen. */
  play: boolean;
  /** Sim seed. */
  seed: number;
  /** Room id to start in. */
  room: string | null;
  /** Force stand-ins even where Blender models exist. */
  standins: boolean;
  /** Draw without the ink pass (comparison, low-end fallback). */
  noink: boolean;
  /** Autopilot thumb (src/app/bot.ts). */
  bot: boolean;
  /** The busiest fight the game can make, for the perf run. */
  perf: boolean;
  /** Weapon frame to start with. */
  frame: string | null;
  /** Hide the frame's name (the blind 10-second test). */
  blind: boolean;
  /** No haptic ticks. */
  nohaptics: boolean;
  /** With ?e2e: start from this save code (HDSAVE1:...) instead of a fresh save (tests of a progressed camp). */
  save: string | null;
  /** Start with a named build (src/content/builds.ts). */
  build: string | null;
  /** Comma-separated monsters the feel lab sends (default: the whole Fungal Hollows roster). */
  roster: string | null;
  /** Start a run straight away (skips the title). */
  run: boolean;
  /** With `bot` in a run: the bot fights, but cards wait for a tap (tests). */
  botcards: boolean;
}

export function parseParams(search: string): Params {
  const q = new URLSearchParams(search);
  const num = (k: string, d: number): number => {
    const v = q.get(k);
    if (v === null || v === '') return d;
    const n = Number(v);
    return Number.isFinite(n) ? n : d;
  };
  return {
    e2e: q.has('e2e'),
    sw: q.has('sw'),
    mute: q.has('mute'),
    debug: q.has('debug'),
    play: q.has('play') || (q.has('e2e') && !q.has('title') && !q.has('run')),
    seed: Math.floor(num('seed', 1)) >>> 0,
    room: q.get('room'),
    standins: q.has('standins'),
    noink: q.has('noink'),
    bot: q.has('bot'),
    perf: q.has('perf'),
    frame: q.get('frame'),
    blind: q.has('blind'),
    nohaptics: q.has('nohaptics'),
    save: q.get('save'),
    build: q.get('build'),
    roster: q.get('roster'),
    run: q.has('run'),
    botcards: q.has('botcards'),
  };
}
