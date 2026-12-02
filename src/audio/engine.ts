/**
 * Audio: CC0 samples (assets/audio, listed by its manifest) played through Web Audio.
 *
 * iOS rules this follows: the context starts only from a user gesture (`unlock()` on the first
 * touch); `navigator.audioSession.type = 'playback'` where it exists, so the ring/silent switch does
 * not mute the game; everything is suspended while the page is hidden. Samples decode on unlock.
 *
 * `play(id)` picks a variant (never the same one twice in a row), adds a little pitch jitter, and
 * limits voices per id so a storm of hits never piles up. Music tracks loop and cross-fade; a combat
 * layer can be faded over the explore loop.
 */

interface MusicEntry {
  file: string;
  bpm: number | null;
  loop: boolean;
  loopStartSec?: number;
  loopEndSec?: number;
}

interface AudioManifest {
  sfx: Record<string, string[]>;
  music: Record<string, MusicEntry>;
}

const manifests = import.meta.glob<AudioManifest>('../../assets/audio/manifest.json', { eager: true, import: 'default' });
const fileUrls = import.meta.glob<string>('../../assets/audio/**/*.mp3', { eager: true, query: '?url', import: 'default' });
const MANIFEST: AudioManifest = Object.values(manifests)[0] ?? { sfx: {}, music: {} };

function urlOf(file: string): string | null {
  for (const [path, url] of Object.entries(fileUrls)) if (path.endsWith('/assets/audio/' + file)) return url;
  return null;
}

export interface PlayOpts {
  /** Linear gain, default 1. */
  gain?: number;
  /** Playback rate multiplier, default 1 (jitter is added on top). */
  rate?: number;
  /** Pitch jitter, fraction (default 0.06). */
  jitter?: number;
  /** Stereo position -1..1. */
  pan?: number;
}

/** Simultaneous voices allowed per sound id. */
const VOICES_PER_ID = 4;

/**
 * Per-id level trims, linear (the files are loudness-normalised but spiky sounds land quieter: the
 * crackles sit about 3 dB under the other impact families).
 */
const TRIM: Record<string, number> = { impact_crackle: 1.4, ui_tap: 1.3, ui_back: 1.3, pickup: 1.3, socket: 1.3 };

export interface AudioEngine {
  /** Call from a user gesture. Creates/resumes the context and starts decoding. */
  unlock(): void;
  readonly running: boolean;
  /** Decoded sound ids so far. */
  readonly loaded: number;
  has(id: string): boolean;
  play(id: string, opts?: PlayOpts): void;
  /** Start (or cross-fade to) a music track. */
  music(id: string | null, fadeSec?: number): void;
  /** Play a one-shot music cue (a sting) over whatever is playing. */
  cue(id: string, gain?: number): void;
  /** Fade the combat layer in (1) or out (0). */
  combat(level: number, fadeSec?: number): void;
  setVolumes(sfx: number, music: number): void;
  setHidden(hidden: boolean): void;
}

export function createAudio(opts: { muted: boolean }): AudioEngine {
  let ctx: AudioContext | null = null;
  let sfxBus: GainNode | null = null;
  let musicBus: GainNode | null = null;
  const buffers = new Map<string, AudioBuffer[]>();
  const musicBuffers = new Map<string, AudioBuffer>();
  const lastVariant = new Map<string, number>();
  const voices = new Map<string, AudioBufferSourceNode[]>();
  let sfxVol = 0.9;
  let musicVol = 0.55;
  let decoding = false;
  let currentMusic: { id: string; src: AudioBufferSourceNode; gain: GainNode; startedAt: number } | null = null;
  let combatLayer: { src: AudioBufferSourceNode; gain: GainNode } | null = null;
  let wantMusic: string | null = null;
  let seed = 12345;
  const rand = (): number => {
    seed = (seed * 1103515245 + 12345) >>> 0;
    return (seed >>> 8) / 16777216;
  };

  const fetchDecode = async (file: string): Promise<AudioBuffer | null> => {
    const url = urlOf(file);
    if (!url || !ctx) return null;
    try {
      const res = await fetch(url);
      const data = await res.arrayBuffer();
      return await ctx.decodeAudioData(data);
    } catch (_e) {
      return null;
    }
  };

  const decodeAll = async (): Promise<void> => {
    if (decoding) return;
    decoding = true;
    for (const [id, entry] of Object.entries(MANIFEST.music)) {
      const b = await fetchDecode(entry.file);
      if (b) musicBuffers.set(id, b);
      if (id === wantMusic) startMusic(id, 1.5);
    }
    await Promise.all(
      Object.entries(MANIFEST.sfx).map(async ([id, files]) => {
        const list: AudioBuffer[] = [];
        for (const f of files) {
          const b = await fetchDecode(f);
          if (b) list.push(b);
        }
        if (list.length) buffers.set(id, list);
      }),
    );
  };

  const startMusic = (id: string, fade: number): void => {
    if (!ctx || !musicBus) return;
    const buf = musicBuffers.get(id);
    if (!buf) return;
    if (currentMusic?.id === id) return;
    const now = ctx.currentTime;
    if (currentMusic) {
      const old = currentMusic;
      old.gain.gain.setTargetAtTime(0, now, fade / 4);
      old.src.stop(now + fade + 0.1);
    }
    const entry = MANIFEST.music[id];
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = entry?.loop !== false;
    if (entry?.loopStartSec !== undefined) src.loopStart = entry.loopStartSec;
    if (entry?.loopEndSec !== undefined) src.loopEnd = entry.loopEndSec;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.gain.setTargetAtTime(1, now, fade / 4);
    src.connect(gain).connect(musicBus);
    // Files carry half a second of run-up before the loop point; start there.
    src.start(now, entry?.loopStartSec ?? 0);
    currentMusic = { id, src, gain, startedAt: now };
  };

  const engine: AudioEngine = {
    unlock() {
      if (opts.muted) return;
      try {
        const nav = navigator as Navigator & { audioSession?: { type: string } };
        if (nav.audioSession) nav.audioSession.type = 'playback';
      } catch (_e) {
        /* older Safari: the silent switch may mute us */
      }
      if (!ctx) {
        const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Ctor) return;
        ctx = new Ctor({ latencyHint: 'interactive' });
        sfxBus = ctx.createGain();
        musicBus = ctx.createGain();
        sfxBus.gain.value = sfxVol;
        musicBus.gain.value = musicVol;
        // A gentle limiter keeps a stack of impacts from clipping.
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -10;
        comp.knee.value = 8;
        comp.ratio.value = 6;
        comp.attack.value = 0.003;
        comp.release.value = 0.15;
        sfxBus.connect(comp);
        musicBus.connect(comp);
        comp.connect(ctx.destination);
        // iOS needs a sound started inside the gesture to fully unlock.
        const blip = ctx.createBufferSource();
        blip.buffer = ctx.createBuffer(1, 1, 22050);
        blip.connect(ctx.destination);
        blip.start(0);
        void decodeAll();
      }
      if (ctx.state !== 'running') void ctx.resume().catch(() => undefined);
    },
    get running() {
      return ctx?.state === 'running';
    },
    get loaded() {
      return buffers.size + musicBuffers.size;
    },
    has(id) {
      return buffers.has(id);
    },
    play(id, o = {}) {
      if (!ctx || !sfxBus || ctx.state !== 'running') return;
      const list = buffers.get(id);
      if (!list) return;
      let i = Math.floor(rand() * list.length);
      if (list.length > 1 && i === lastVariant.get(id)) i = (i + 1) % list.length;
      lastVariant.set(id, i);
      const live = voices.get(id) ?? [];
      if (live.length >= VOICES_PER_ID) {
        const oldest = live.shift();
        try {
          oldest?.stop();
        } catch (_e) {
          /* already ended */
        }
      }
      const src = ctx.createBufferSource();
      src.buffer = list[i];
      const jitter = o.jitter ?? 0.06;
      src.playbackRate.value = (o.rate ?? 1) * (1 + (rand() * 2 - 1) * jitter);
      const gain = ctx.createGain();
      gain.gain.value = (o.gain ?? 1) * (TRIM[id] ?? 1);
      let node: AudioNode = src.connect(gain);
      if (o.pan !== undefined && typeof ctx.createStereoPanner === 'function') {
        const p = ctx.createStereoPanner();
        p.pan.value = Math.max(-1, Math.min(1, o.pan));
        node = node.connect(p);
      }
      node.connect(sfxBus);
      src.start();
      live.push(src);
      voices.set(id, live);
      src.onended = () => {
        const arr = voices.get(id);
        if (!arr) return;
        const k = arr.indexOf(src);
        if (k >= 0) arr.splice(k, 1);
      };
    },
    music(id, fadeSec = 1.5) {
      wantMusic = id;
      if (!ctx) return;
      if (id === null) {
        if (currentMusic) {
          currentMusic.gain.gain.setTargetAtTime(0, ctx.currentTime, fadeSec / 4);
          currentMusic.src.stop(ctx.currentTime + fadeSec + 0.1);
          currentMusic = null;
        }
        return;
      }
      startMusic(id, fadeSec);
    },
    cue(id, g = 1) {
      if (!ctx || !musicBus || ctx.state !== 'running') return;
      const buf = musicBuffers.get(id);
      if (!buf) return;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const gain = ctx.createGain();
      gain.gain.value = g;
      src.connect(gain).connect(musicBus);
      src.start();
    },
    combat(level, fadeSec = 0.8) {
      if (!ctx || !musicBus) return;
      const buf = musicBuffers.get('hollows_combat');
      if (!buf) return;
      if (!combatLayer && level > 0) {
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.loop = true;
        const gain = ctx.createGain();
        gain.gain.value = 0;
        src.connect(gain).connect(musicBus);
        // Start in phase with the explore loop when they share a length.
        // In phase with the explore loop: same loop length, same point in it.
        const cur = currentMusic;
        const ce = cur ? MANIFEST.music[cur.id] : undefined;
        const me = MANIFEST.music.hollows_combat;
        const loopLen = (me?.loopEndSec ?? buf.duration) - (me?.loopStartSec ?? 0);
        const curLen = ce ? (ce.loopEndSec ?? 0) - (ce.loopStartSec ?? 0) : -1;
        const offset = (me?.loopStartSec ?? 0) + (cur && Math.abs(curLen - loopLen) < 0.05 ? (ctx.currentTime - cur.startedAt) % loopLen : 0);
        if (me?.loopStartSec !== undefined) src.loopStart = me.loopStartSec;
        if (me?.loopEndSec !== undefined) src.loopEnd = me.loopEndSec;
        src.start(ctx.currentTime, offset);
        combatLayer = { src, gain };
      }
      combatLayer?.gain.gain.setTargetAtTime(Math.max(0, Math.min(1, level)), ctx.currentTime, fadeSec / 4);
    },
    setVolumes(sfx, music) {
      sfxVol = sfx;
      musicVol = music;
      if (sfxBus) sfxBus.gain.value = sfx;
      if (musicBus) musicBus.gain.value = music;
    },
    setHidden(hidden) {
      if (!ctx) return;
      if (hidden) void ctx.suspend().catch(() => undefined);
      else void ctx.resume().catch(() => undefined);
    },
  };
  return engine;
}
