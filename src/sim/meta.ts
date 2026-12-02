/**
 * Meta-progression, pure (persisted by src/app/save.ts): the trophy wall (every banked trophy), the
 * camp loadout, the bestiary codex, the forge, socket unlocks, relics, presets and share codes.
 *
 * Progression is collection and discovery, not stat grinding (docs/DESIGN.md): depth reached opens
 * sockets and camp stations; the codex fills in as you find each trophy's effect in each slot.
 */
import { FRAME_ORDER } from '../content/frames';
import { HOLLOWS_ROSTER } from '../content/monsters';
import { QUIRK_ORDER, type QuirkKind } from '../content/quirks';
import { RELIC_ORDER } from '../content/relics';
import { TROPHY_ORDER, type Quality, type Slot } from '../content/trophies';
import type { Loadout, TrophyItem } from './combat/loadout';
import { Rng } from './rng';
import type { SocketKey } from './run';

export const SAVE_VERSION = 1;

export interface CodexEntry {
  kills: number;
  /** Slots this monster's trophy has been socketed in (its effect there is known). */
  slots: Slot[];
  /** Quirks seen on its trophies. */
  quirks: QuirkKind[];
  /** Second tricks seen on mutated ones. */
  mutations: string[];
}

export interface SaveData {
  version: number;
  wall: TrophyItem[];
  nextUid: number;
  /** The camp loadout: a frame, wall trophies by uid, a relic. */
  camp: { frame: string; w0: number | null; w1: number | null; armor: number | null; boots: number | null; relic: string | null };
  relics: string[];
  codex: Record<string, CodexEntry>;
  deepest: { stratum: number; floor: number };
  runs: number;
  surfaced: number;
  bossKills: number;
  presets: { name: string; code: string }[];
}

export function freshSave(): SaveData {
  return {
    version: SAVE_VERSION,
    wall: [],
    nextUid: 1,
    camp: { frame: 'longbow', w0: null, w1: null, armor: null, boots: null, relic: null },
    relics: [],
    codex: {},
    deepest: { stratum: 1, floor: 1 },
    runs: 0,
    surfaced: 0,
    bossKills: 0,
    presets: [],
  };
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function cleanItem(v: unknown): TrophyItem | null {
  if (!isObj(v) || typeof v.trophy !== 'string' || !TROPHY_ORDER.includes(v.trophy as (typeof TROPHY_ORDER)[number])) return null;
  const q = Number(v.quality);
  const quirks = Array.isArray(v.quirks) ? (v.quirks.filter((x) => QUIRK_ORDER.includes(x as QuirkKind)) as QuirkKind[]).slice(0, 2) : [];
  const out: TrophyItem = { uid: Number(v.uid) || 0, trophy: v.trophy, quality: (q === 0 || q === 1 || q === 2 ? q : 1) as Quality, quirks };
  if (typeof v.mutation === 'string' && TROPHY_ORDER.includes(v.mutation as (typeof TROPHY_ORDER)[number])) out.mutation = v.mutation;
  return out;
}

/**
 * Any stored value to a valid current save: unknown versions and broken fields are repaired rather
 * than thrown away (a save is the player's collection).
 */
export function migrate(raw: unknown): SaveData {
  const s = freshSave();
  if (!isObj(raw)) return s;
  // v1 is the first version; later versions add their steps here, oldest first.
  if (Array.isArray(raw.wall)) for (const it of raw.wall) {
    const c = cleanItem(it);
    if (c) s.wall.push(c);
  }
  // Every item needs a unique uid.
  const used = new Set<number>();
  let next = Math.max(1, Number(raw.nextUid) || 1);
  for (const it of s.wall) {
    if (!it.uid || used.has(it.uid)) it.uid = next++;
    used.add(it.uid);
    next = Math.max(next, it.uid + 1);
  }
  s.nextUid = next;
  if (isObj(raw.camp)) {
    const c = raw.camp;
    s.camp.frame = typeof c.frame === 'string' && FRAME_ORDER.includes(c.frame as (typeof FRAME_ORDER)[number]) ? c.frame : 'longbow';
    for (const k of ['w0', 'w1', 'armor', 'boots'] as const) {
      const uid = Number(c[k]);
      s.camp[k] = used.has(uid) ? uid : null;
    }
    s.camp.relic = typeof c.relic === 'string' && RELIC_ORDER.includes(c.relic as (typeof RELIC_ORDER)[number]) ? c.relic : null;
  }
  if (Array.isArray(raw.relics)) s.relics = raw.relics.filter((r) => RELIC_ORDER.includes(r as (typeof RELIC_ORDER)[number])) as string[];
  if (s.camp.relic && !s.relics.includes(s.camp.relic)) s.camp.relic = null;
  if (isObj(raw.codex)) {
    for (const [k, v] of Object.entries(raw.codex)) {
      if (!isObj(v)) continue;
      s.codex[k] = {
        kills: Math.max(0, Number(v.kills) || 0),
        slots: Array.isArray(v.slots) ? (v.slots.filter((x) => x === 'weapon' || x === 'armor' || x === 'boots') as Slot[]) : [],
        quirks: Array.isArray(v.quirks) ? (v.quirks.filter((x) => QUIRK_ORDER.includes(x as QuirkKind)) as QuirkKind[]) : [],
        mutations: Array.isArray(v.mutations) ? (v.mutations.filter((x) => typeof x === 'string') as string[]) : [],
      };
    }
  }
  if (isObj(raw.deepest)) s.deepest = { stratum: Math.max(1, Number(raw.deepest.stratum) || 1), floor: Math.max(1, Number(raw.deepest.floor) || 1) };
  s.runs = Math.max(0, Number(raw.runs) || 0);
  s.surfaced = Math.max(0, Number(raw.surfaced) || 0);
  s.bossKills = Math.max(0, Number(raw.bossKills) || 0);
  if (Array.isArray(raw.presets)) s.presets = raw.presets.filter((p): p is { name: string; code: string } => isObj(p) && typeof p.name === 'string' && typeof p.code === 'string').slice(0, 6);
  return s;
}

// -------------------------------------------------------------------------------------------------
// Unlocks

export interface Unlocks {
  sockets: SocketKey[];
  forge: boolean;
  codex: boolean;
  riftGate: boolean;
}

/**
 * Sockets arrive gradually: one weapon socket and boots at first; armor once you have reached floor 3;
 * the second weapon socket once you have beaten the Queen. Stations: the codex after a first run, the
 * forge after floor 3, the Rift Gate (sealed, for now) after the Queen.
 */
export function unlocks(s: SaveData): Unlocks {
  const deep = s.deepest.stratum > 1 || s.deepest.floor >= 3;
  const sockets: SocketKey[] = ['w0', 'boots'];
  if (deep) sockets.push('armor');
  if (s.bossKills > 0) sockets.push('w1');
  return { sockets, forge: deep, codex: s.runs > 0, riftGate: s.bossKills > 0 };
}

// -------------------------------------------------------------------------------------------------
// The camp loadout and the wall

export function wallItem(s: SaveData, uid: number | null): TrophyItem | null {
  if (uid === null) return null;
  return s.wall.find((x) => x.uid === uid) ?? null;
}

/** The camp loadout as a Loadout (locked sockets left empty). */
export function campLoadout(s: SaveData): Loadout {
  const open = new Set(unlocks(s).sockets);
  const get = (k: SocketKey): TrophyItem | null => (open.has(k) ? wallItem(s, s.camp[k]) : null);
  return { frame: s.camp.frame, weapon: [get('w0'), get('w1')], armor: get('armor'), boots: get('boots'), relic: s.camp.relic };
}

/** Put a wall trophy (or nothing) in a camp socket; a trophy can only be in one socket. */
export function setCampSocket(s: SaveData, key: SocketKey, uid: number | null): void {
  if (uid !== null && !wallItem(s, uid)) return;
  for (const k of ['w0', 'w1', 'armor', 'boots'] as const) if (uid !== null && s.camp[k] === uid) s.camp[k] = null;
  s.camp[key] = uid;
}

/** New uids for items coming home that were made during the run. */
function adopt(s: SaveData, it: TrophyItem): TrophyItem {
  const copy: TrophyItem = { ...it, quirks: [...it.quirks], uid: s.nextUid++ };
  return copy;
}

export interface RunDiscoveries {
  kills: Record<string, number>;
  slots: { trophy: string; slot: Slot }[];
  quirks: { trophy: string; quirk: QuirkKind }[];
  mutations: { trophy: string; mutation: string }[];
  bossKills: number;
}

export interface RunOutcome {
  result: 'died' | 'surfaced';
  stratum: number;
  floor: number;
  /** What came home, socketed first (in socket order w0, w1, armor, boots as `socketed`). */
  banked: TrophyItem[];
  /** The run's final sockets (they stay the camp loadout). */
  socketed: { key: SocketKey; item: TrophyItem }[];
  relicsFound: string[];
  discoveries: RunDiscoveries;
}

/**
 * Starting a run takes the camp loadout's trophies off the wall (they travel with you); ending it puts
 * everything that came home back, and the final sockets become the camp loadout.
 */
export function beginRun(s: SaveData): Loadout {
  const l = campLoadout(s);
  const taken = new Set([l.weapon[0], l.weapon[1], l.armor, l.boots].filter((x): x is TrophyItem => x !== null).map((x) => x.uid));
  s.wall = s.wall.filter((x) => !taken.has(x.uid));
  s.runs++;
  return l;
}

export function endRun(s: SaveData, o: RunOutcome): void {
  const home = new Map<TrophyItem, TrophyItem>();
  for (const it of o.banked) {
    const kept = adopt(s, it);
    home.set(it, kept);
    s.wall.push(kept);
  }
  s.camp.w0 = s.camp.w1 = s.camp.armor = s.camp.boots = null;
  for (const { key, item } of o.socketed) {
    const kept = home.get(item);
    if (kept) s.camp[key] = kept.uid;
  }
  for (const r of o.relicsFound) if (!s.relics.includes(r)) s.relics.push(r);
  if (o.result === 'surfaced') s.surfaced++;
  if (o.stratum > s.deepest.stratum || (o.stratum === s.deepest.stratum && o.floor > s.deepest.floor)) s.deepest = { stratum: o.stratum, floor: o.floor };
  s.bossKills += o.discoveries.bossKills;
  recordDiscoveries(s, o.discoveries);
}

function entry(s: SaveData, monster: string): CodexEntry {
  let e = s.codex[monster];
  if (!e) {
    e = { kills: 0, slots: [], quirks: [], mutations: [] };
    s.codex[monster] = e;
  }
  return e;
}

export function recordDiscoveries(s: SaveData, d: RunDiscoveries): void {
  for (const [k, n] of Object.entries(d.kills)) {
    const key = k === 'gloopling' ? 'gloop' : k;
    if (!HOLLOWS_ROSTER.includes(key as (typeof HOLLOWS_ROSTER)[number]) && key !== 'sporequeen') continue;
    entry(s, key).kills += n;
  }
  for (const { trophy, slot } of d.slots) {
    const e = entry(s, trophy);
    if (!e.slots.includes(slot)) e.slots.push(slot);
  }
  for (const { trophy, quirk } of d.quirks) {
    const e = entry(s, trophy);
    if (!e.quirks.includes(quirk)) e.quirks.push(quirk);
  }
  for (const { trophy, mutation } of d.mutations) {
    const e = entry(s, trophy);
    if (!e.mutations.includes(mutation)) e.mutations.push(mutation);
  }
}

/** Codex completion, 0..1: per monster, killed + three slots + quirks seen (out of all) + mutations. */
export function codexCompletion(s: SaveData): number {
  let got = 0;
  let total = 0;
  for (const m of HOLLOWS_ROSTER) {
    const e = s.codex[m];
    total += 1 + 3 + 3 + 2;
    if (!e) continue;
    got += e.kills > 0 ? 1 : 0;
    got += Math.min(3, e.slots.length);
    got += Math.min(3, e.quirks.length);
    got += Math.min(2, e.mutations.length);
  }
  return total ? got / total : 0;
}

// -------------------------------------------------------------------------------------------------
// The forge

function removeUid(s: SaveData, uid: number): void {
  s.wall = s.wall.filter((x) => x.uid !== uid);
  for (const k of ['w0', 'w1', 'armor', 'boots'] as const) if (s.camp[k] === uid) s.camp[k] = null;
}

/** Fuse two copies (same trophy, same quality below Pristine) into one of the next quality. */
export function forgeFuse(s: SaveData, a: number, b: number): TrophyItem | null {
  const A = wallItem(s, a);
  const B = wallItem(s, b);
  if (!A || !B || a === b || A.trophy !== B.trophy || A.quality !== B.quality || A.quality >= 2) return null;
  const made: TrophyItem = { uid: s.nextUid++, trophy: A.trophy, quality: (A.quality + 1) as Quality, quirks: [...new Set([...A.quirks, ...B.quirks])].slice(0, 2) };
  if (A.mutation) made.mutation = A.mutation;
  const sockets = (['w0', 'w1', 'armor', 'boots'] as const).filter((k) => s.camp[k] === a);
  removeUid(s, a);
  removeUid(s, b);
  s.wall.push(made);
  for (const k of sockets) s.camp[k] = made.uid;
  return made;
}

/** Move a quirk from one trophy to another (with room for it); the donor is consumed. */
export function forgeTransfer(s: SaveData, donor: number, target: number, quirk: QuirkKind): boolean {
  const D = wallItem(s, donor);
  const T = wallItem(s, target);
  if (!D || !T || donor === target || !D.quirks.includes(quirk) || T.quirks.includes(quirk) || T.quirks.length >= 2) return false;
  T.quirks.push(quirk);
  removeUid(s, donor);
  return true;
}

/** Reroll one quirk on a trophy into a different one, feeding the forge another trophy of the same kind. */
export function forgeReroll(s: SaveData, target: number, index: number, fuel: number, seed: number): QuirkKind | null {
  const T = wallItem(s, target);
  const F = wallItem(s, fuel);
  if (!T || !F || target === fuel || F.trophy !== T.trophy || index < 0 || index >= T.quirks.length) return null;
  const rng = new Rng(seed ^ (target * 2654435761));
  const options = QUIRK_ORDER.filter((q) => !T.quirks.includes(q));
  if (!options.length) return null;
  const q = options[rng.int(options.length)];
  T.quirks[index] = q;
  removeUid(s, fuel);
  return q;
}

// -------------------------------------------------------------------------------------------------
// Share codes: a build in a short string (frame, four sockets with quality and quirks, relic).

const B36 = '0123456789abcdefghijklmnopqrstuvwxyz';

export function encodeBuild(l: Loadout): string {
  const parts: string[] = [B36[Math.max(0, FRAME_ORDER.indexOf(l.frame as (typeof FRAME_ORDER)[number]))]];
  for (const it of [l.weapon[0], l.weapon[1], l.armor, l.boots]) {
    if (!it) {
      parts.push('-');
      continue;
    }
    let p = B36[TROPHY_ORDER.indexOf(it.trophy as (typeof TROPHY_ORDER)[number])] + String(it.quality);
    for (const q of it.quirks) p += B36[QUIRK_ORDER.indexOf(q)];
    if (it.mutation) p += '+' + B36[TROPHY_ORDER.indexOf(it.mutation as (typeof TROPHY_ORDER)[number])];
    parts.push(p);
  }
  const r = l.relic ? B36[RELIC_ORDER.indexOf(l.relic as (typeof RELIC_ORDER)[number])] : '-';
  parts.push(r);
  return 'HD1.' + parts.join('.');
}

export function decodeBuild(code: string): Loadout | null {
  const c = code.trim().toLowerCase();
  if (!c.startsWith('hd1.')) return null;
  const parts = c.slice(4).split('.');
  if (parts.length !== 6) return null;
  const frame = FRAME_ORDER[B36.indexOf(parts[0])];
  if (!frame) return null;
  const items: (TrophyItem | null)[] = [];
  for (const p of parts.slice(1, 5)) {
    if (p === '-') {
      items.push(null);
      continue;
    }
    const [main, mut] = p.split('+');
    const trophy = TROPHY_ORDER[B36.indexOf(main[0])];
    const q = Number(main[1]);
    if (!trophy || !(q === 0 || q === 1 || q === 2)) return null;
    const quirks: QuirkKind[] = [];
    for (const ch of main.slice(2)) {
      const qk = QUIRK_ORDER[B36.indexOf(ch)];
      if (!qk) return null;
      if (!quirks.includes(qk) && quirks.length < 2) quirks.push(qk);
    }
    const it: TrophyItem = { uid: 0, trophy, quality: q as Quality, quirks };
    if (mut !== undefined) {
      const m = TROPHY_ORDER[B36.indexOf(mut)];
      if (!m) return null;
      it.mutation = m;
    }
    items.push(it);
  }
  const relic = parts[5] === '-' ? null : (RELIC_ORDER[B36.indexOf(parts[5])] ?? null);
  return { frame, weapon: [items[0], items[1]], armor: items[2], boots: items[3], relic };
}
