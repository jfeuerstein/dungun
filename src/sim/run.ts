/**
 * A run: a dive through a stratum of five floors and a boss, then surface or delve deeper.
 *
 * - A floor is one to three rooms from the biome's hand-made layouts; a campfire waits before floors 3
 *   and 6; floor 6 is the Spore Queen.
 * - Walking into a fight room seals its doors and enemies emerge in waves from its spawn marks; clearing
 *   it opens the far door, which leads to the next room (or down the stairs to the next floor).
 * - Kills drop trophies (with a pity timer, so drops keep coming about once a minute). Walking over one
 *   picks it up and waits for a choice: socket it, stash it in the satchel (6 slots), or leave it.
 * - Socketed trophies always come home; the satchel is lost if you die before surfacing.
 *
 * Deterministic: everything rolls from the run's seed. Player choices come in as commands.
 */
import { MONSTERS } from '../content/monsters';
import { QUIRK_ORDER, type QuirkKind } from '../content/quirks';
import { BOSS_ROOM, CAMPFIRE_ROOM, HOLLOWS_ROOMS } from '../content/rooms';
import { RELIC_ORDER } from '../content/relics';
import { TROPHY_ORDER, type Quality, type Slot } from '../content/trophies';
import type { Loadout, TrophyItem } from './combat/loadout';
import type { RunDiscoveries } from './meta';
import { DT } from './constants';
import { Rng } from './rng';
import type { RoomDef } from './room';
import type { Sim } from './sim';

export type RoomKind = 'fight' | 'campfire' | 'boss';
export type DropTier = 'white' | 'gold' | 'violet' | 'red';
export type RunPhase = 'enter' | 'fight' | 'clear' | 'choice' | 'over';
export type SocketKey = 'w0' | 'w1' | 'armor' | 'boots';
export const SATCHEL_SIZE = 6;
export const FLOORS_PER_STRATUM = 5;
export const BOSS_FLOOR = 6;

export interface RoomPlan {
  def: RoomDef;
  kind: RoomKind;
}

export interface Drop {
  id: number;
  x: number;
  z: number;
  /** The trophy (for a relic drop, unused). */
  item: TrophyItem;
  /** A relic instead of a trophy (red tier): equipped on pickup. */
  relic: string | null;
  tier: DropTier;
  /** Seconds on the floor. */
  t: number;
  /** Left on the floor: not picked up again until the player has walked away from it. */
  ignored: boolean;
}

export interface RunResult {
  result: 'died' | 'surfaced';
  stratum: number;
  floor: number;
  kills: number;
  time: number;
  /** What comes home: socketed trophies always, the satchel only when surfacing. */
  banked: TrophyItem[];
  /** The final sockets (they stay the camp loadout). */
  socketed: { key: SocketKey; item: TrophyItem }[];
  relicsFound: string[];
  discoveries: RunDiscoveries;
  /** Monster kind that dealt the last blow ('' when surfaced or abandoned). */
  felledBy: string;
}

export interface RunOptions {
  /** Sockets not yet unlocked (left empty; drops cannot go there). */
  locked?: readonly SocketKey[];
  /** Relics already owned (the Queen drops one you do not have). */
  relics?: readonly string[];
}

/** Share of monsters carrying a second trick, by stratum (from stratum 2 on). */
export function mutationRate(stratum: number): number {
  return stratum <= 1 ? 0 : Math.min(0.75, 0.25 + 0.2 * (stratum - 2));
}

/** Monsters each floor can send, newest last (and most likely). */
const FLOOR_POOLS: readonly (readonly string[])[] = [
  ['gloop', 'stringer'],
  ['gloop', 'stringer', 'shellback'],
  ['gloop', 'stringer', 'shellback', 'boomtoad'],
  ['gloop', 'stringer', 'shellback', 'boomtoad', 'sparkeel'],
  ['gloop', 'stringer', 'shellback', 'boomtoad', 'sparkeel', 'wisp'],
];
/** Enemies per wave by floor, and waves per room. */
const WAVE_SIZE = [3, 4, 4, 5, 6];
const WAVES = [1, 1, 2, 2, 2];
/** Hearts mended by taking the stairs to the next floor. */
export const STAIRS_HEAL = 1;
const DROP_CHANCE = 0.05;
const DROP_PER_FLOOR = 0.01;
/** A drop is guaranteed after this many kills without one. */
const PITY_KILLS = 16;
/** Doors seal once the player is this far into a room, m. */
const SEAL_DEPTH = 2.5;
/** Enemies take this long to emerge from the floor, s. */
const EMERGE = 0.6;
const PICKUP_R = 0.9;
/** The fall plays this long before the run ends, s. */
const DEATH_BEAT = 1.4;

export class Run {
  stratum = 1;
  floor = 1;
  roomIndex = 0;
  plan: RoomPlan[] = [];
  phase: RunPhase = 'enter';
  readonly satchel: (TrophyItem | null)[] = new Array<TrophyItem | null>(SATCHEL_SIZE).fill(null);
  readonly drops: Drop[] = [];
  /** A picked-up drop waiting for the player's choice (the app pauses the sim meanwhile). */
  pending: Drop | null = null;
  kills = 0;
  time = 0;
  /** Healed at this campfire already. */
  healedHere = false;
  result: RunResult | null = null;
  /** Trophy ids picked up before (the card says NEW the first time). */
  readonly seen = new Set<string>();
  private firstSightOf = '';
  private killsSinceDrop = 0;
  private wavesLeft = 0;
  private nextDrop = 1;
  private nextUid = 1;
  private choiceT = 0;
  /** Seconds since the player fell (the run ends after a beat, so the fall is seen). */
  private deathT = 0;
  private readonly rng: Rng;

  readonly locked: ReadonlySet<SocketKey>;
  private readonly owned: Set<string>;
  readonly relicsFound: string[] = [];
  readonly found: RunDiscoveries = { kills: {}, slots: [], quirks: [], mutations: [], bossKills: 0 };

  constructor(seed: number, opts: RunOptions = {}) {
    this.rng = new Rng(seed ^ 0x5eed);
    this.locked = new Set(opts.locked ?? []);
    this.owned = new Set(opts.relics ?? []);
  }

  /** Note every socketed trophy's slot as discovered (codex). */
  noteSockets(l: Loadout): void {
    const add = (it: TrophyItem | null, slot: Slot): void => {
      if (!it) return;
      for (const t of [it.trophy, ...(it.mutation ? [it.mutation] : [])]) if (!this.found.slots.some((x) => x.trophy === t && x.slot === slot)) this.found.slots.push({ trophy: t, slot });
    };
    add(l.weapon[0], 'weapon');
    add(l.weapon[1], 'weapon');
    add(l.armor, 'armor');
    add(l.boots, 'boots');
  }

  get room(): RoomPlan {
    return this.plan[this.roomIndex];
  }

  get satchelCount(): number {
    return this.satchel.filter((x) => x !== null).length;
  }

  /** Build the current floor's rooms. */
  planFloor(): void {
    const rng = this.rng.fork(`floor-${this.stratum}-${this.floor}`);
    const rooms: RoomPlan[] = [];
    if (this.floor === 3 || this.floor === BOSS_FLOOR) rooms.push({ def: CAMPFIRE_ROOM, kind: 'campfire' });
    if (this.floor === BOSS_FLOOR) {
      rooms.push({ def: BOSS_ROOM, kind: 'boss' });
    } else {
      const n = Math.min(3, [1, 2, 2, 2, 3][this.floor - 1] + (rng.chance(0.3) ? 1 : 0));
      const pool = [...HOLLOWS_ROOMS];
      for (let i = 0; i < n && pool.length; i++) rooms.push({ def: pool.splice(rng.int(pool.length), 1)[0], kind: 'fight' });
    }
    this.plan = rooms;
    this.roomIndex = 0;
  }

  /** Start: plan floor 1 and enter its first room. */
  start(sim: Sim): void {
    this.noteSockets(sim.combat.loadout);
    this.planFloor();
    sim.events.push({ type: 'floor', stratum: this.stratum, floor: this.floor });
    this.enter(sim);
  }

  private enter(sim: Sim): void {
    const plan = this.room;
    sim.enterRoom(plan.def);
    this.drops.length = 0;
    this.healedHere = false;
    this.phase = plan.kind === 'campfire' ? 'clear' : 'enter';
    sim.events.push({ type: 'roomEnter', room: plan.def.id, kind: plan.kind });
  }

  /** Per tick, after the fight has stepped. */
  step(sim: Sim): void {
    if (this.phase === 'over') return;
    this.time += DT;
    const p = sim.player;
    for (const e of sim.events) {
      if (e.type === 'kill') this.onKill(sim, e.kind, e.x, e.z, e.mutation);
    }
    if (p.hp <= 0 && p.downT > 0) {
      this.deathT += DT;
      if (this.deathT >= DEATH_BEAT) this.finish(sim, 'died');
      return;
    }
    const room = sim.room;
    switch (this.phase) {
      case 'enter':
        if (p.z < room.depth / 2 - SEAL_DEPTH) {
          this.phase = 'fight';
          sim.events.push({ type: 'doorsSeal' });
          if (this.room.kind === 'boss') {
            const at = room.enemySpawns[0] ?? { x: 0, z: -room.depth / 2 + 3 };
            const q = sim.combat.spawnEnemy('sporequeen', at.x, at.z);
            this.scale(q);
            q.spawnT = 1.2;
            this.wavesLeft = 0;
          } else {
            this.wavesLeft = WAVES[Math.min(WAVES.length - 1, this.floor - 1)] + (this.stratum > 1 ? 1 : 0);
            this.spawnWave(sim);
          }
        }
        break;
      case 'fight':
        if (sim.combat.hostilesAlive() > 0) break;
        if (this.wavesLeft > 0) {
          this.spawnWave(sim);
          break;
        }
        this.phase = this.room.kind === 'boss' ? 'choice' : 'clear';
        this.choiceT = 2;
        sim.events.push({ type: 'roomClear' });
        break;
      case 'choice':
        this.choiceT -= DT;
        break;
      case 'clear':
        // Through the far door: the next room, or down to the next floor.
        if (p.z < -room.depth / 2 + 0.75 && Math.abs(p.x) < 1.1 && !this.pending) this.advance(sim);
        break;
      default:
        break;
    }
    // Drops: tick, and pick up what the player walks onto.
    for (const d of this.drops) {
      d.t += DT;
      const dist = Math.sqrt((d.x - p.x) * (d.x - p.x) + (d.z - p.z) * (d.z - p.z));
      if (d.ignored && dist > PICKUP_R * 2) d.ignored = false;
      if (!this.pending && !d.ignored && dist < PICKUP_R && p.downT <= 0 && d.relic) {
        // A relic goes straight into the relic slot.
        const relic = d.relic;
        this.relicsFound.push(relic);
        this.removeDrop(d);
        const l = sim.combat.loadout;
        sim.setLoadout({ frame: l.frame, weapon: [l.weapon[0], l.weapon[1]], armor: l.armor, boots: l.boots, relic });
        sim.events.push({ type: 'relic', relic });
        break;
      }
      if (!this.pending && !d.ignored && dist < PICKUP_R && p.downT <= 0) {
        this.pending = d;
        this.firstSightOf = this.seen.has(d.item.trophy) ? '' : d.item.trophy;
        this.seen.add(d.item.trophy);
        sim.events.push({ type: 'pickup', tier: d.tier, trophy: d.item.trophy });
      }
    }
  }

  /** Whether the pending drop is the first of its trophy this run. */
  firstSight(trophy: string): boolean {
    return this.firstSightOf === trophy;
  }

  /** The surface-or-delve choice is up (after the boss falls). */
  get choiceReady(): boolean {
    return this.phase === 'choice' && this.choiceT <= 0 && !this.pending;
  }

  private advance(sim: Sim): void {
    if (this.roomIndex + 1 < this.plan.length) {
      this.roomIndex++;
    } else {
      this.floor++;
      this.planFloor();
      sim.events.push({ type: 'floor', stratum: this.stratum, floor: this.floor });
      // Taking the stairs mends a little (campfires mend fully).
      const p = sim.player;
      if (STAIRS_HEAL > 0 && p.hp > 0 && p.hp < p.maxHp) {
        p.hp = Math.min(p.maxHp, p.hp + STAIRS_HEAL);
        sim.events.push({ type: 'heal', x: p.x, z: p.z, hp: p.hp });
      }
    }
    this.enter(sim);
  }

  private scale(e: { hp: number; maxHp: number }): void {
    const k = 1 + 0.12 * (this.floor - 1) + 0.6 * (this.stratum - 1);
    e.maxHp = Math.round(e.maxHp * k);
    e.hp = e.maxHp;
  }

  private spawnWave(sim: Sim): void {
    this.wavesLeft--;
    const f = Math.min(FLOOR_POOLS.length, this.floor) - 1;
    const pool = FLOOR_POOLS[f];
    const spawns = sim.room.enemySpawns;
    const n = Math.min(spawns.length, WAVE_SIZE[f] + (this.stratum - 1));
    const rng = this.rng.fork(`wave-${this.stratum}-${this.floor}-${this.roomIndex}-${this.wavesLeft}`);
    // Pick spawn marks without repeats, monsters weighted toward the floor's newest.
    const marks = [...spawns];
    for (let i = 0; i < n && marks.length; i++) {
      const at = marks.splice(rng.int(marks.length), 1)[0];
      const w = rng.next();
      const kind = w < 0.4 ? pool[pool.length - 1] : pool[rng.int(pool.length)];
      const e = sim.combat.spawnEnemy(kind, at.x, at.z);
      this.scale(e);
      e.spawnT = EMERGE + i * 0.12;
      // Deeper down, some carry a second trick (another monster's).
      const rate = mutationRate(this.stratum);
      if (rate > 0 && rng.chance(rate)) {
        const others = TROPHY_ORDER.filter((t) => t !== MONSTERS[kind]?.trophy);
        e.mutation = others[rng.int(others.length)];
      }
    }
    sim.events.push({ type: 'wave', n: this.wavesLeft });
  }

  private onKill(sim: Sim, kind: string, x: number, z: number, mutation: string | null): void {
    if (kind === 'dummy') return;
    this.kills++;
    this.found.kills[kind] = (this.found.kills[kind] ?? 0) + 1;
    const def = MONSTERS[kind];
    if (kind === 'sporequeen') {
      sim.events.push({ type: 'bossDown', x, z });
      this.found.bossKills++;
      // The Queen always gives a pristine trophy with two quirks, and a relic you do not have yet.
      const trophy = TROPHY_ORDER[this.rng.int(TROPHY_ORDER.length)];
      this.placeDrop(sim, this.makeItem(trophy, 2, 2), x - 0.8, z, 'gold');
      const relic = RELIC_ORDER.find((r) => !this.owned.has(r) && !this.relicsFound.includes(r));
      if (relic) {
        const d = this.placeDrop(sim, this.makeItem(trophy, 0, 0), x + 0.8, z, 'red');
        d.relic = relic;
      }
      return;
    }
    if (!def?.trophy) return;
    this.killsSinceDrop++;
    const chance = (DROP_CHANCE + DROP_PER_FLOOR * (this.floor - 1)) * (def.id === 'gloopling' ? 0.4 : 1);
    if (this.killsSinceDrop < PITY_KILLS && !this.rng.chance(chance)) return;
    this.killsSinceDrop = 0;
    const r = this.rng.next();
    const pristine = 0.08 + 0.03 * this.floor + 0.1 * (this.stratum - 1);
    const quality: Quality = r < pristine ? 2 : r < pristine + 0.45 ? 1 : 0;
    const q = this.rng.next();
    const quirks = q < 0.55 ? 0 : q < 0.9 ? 1 : 2;
    const it = this.makeItem(def.trophy, quality, quirks);
    // A mutated monster drops a mutated trophy: two tricks in one socket.
    if (mutation && mutation !== def.trophy) it.mutation = mutation;
    for (const qk of it.quirks) this.found.quirks.push({ trophy: it.trophy, quirk: qk });
    if (it.mutation) this.found.mutations.push({ trophy: it.trophy, mutation: it.mutation });
    this.placeDrop(sim, it, x, z, it.mutation ? 'violet' : quality === 2 ? 'gold' : 'white');
  }

  private makeItem(trophy: string, quality: Quality, quirks: number): TrophyItem {
    const list: QuirkKind[] = [];
    while (list.length < quirks) {
      const k = QUIRK_ORDER[this.rng.int(QUIRK_ORDER.length)];
      if (!list.includes(k)) list.push(k);
    }
    return { uid: this.nextUid++, trophy, quality, quirks: list };
  }

  private placeDrop(sim: Sim, item: TrophyItem, x: number, z: number, tier: DropTier): Drop {
    const hw = sim.room.width / 2 - 0.6;
    const hd = sim.room.depth / 2 - 0.6;
    const d: Drop = { id: this.nextDrop++, x: Math.max(-hw, Math.min(hw, x)), z: Math.max(-hd, Math.min(hd, z)), item, relic: null, tier, t: 0, ignored: false };
    this.drops.push(d);
    sim.events.push({ type: 'drop', x: d.x, z: d.z, tier, trophy: item.trophy });
    return d;
  }

  // ---------------------------------------------------------------------------------------------
  // Commands (the player's choices)

  private removeDrop(d: Drop): void {
    const i = this.drops.indexOf(d);
    if (i >= 0) this.drops.splice(i, 1);
    if (this.pending === d) this.pending = null;
  }

  private stashItem(it: TrophyItem): boolean {
    const i = this.satchel.indexOf(null);
    if (i < 0) return false;
    this.satchel[i] = it;
    return true;
  }

  /** Socket the pending drop; what it replaces goes to the satchel (or back on the floor if full). */
  socketPending(sim: Sim, key: SocketKey): void {
    const d = this.pending;
    if (!d || this.locked.has(key)) return;
    const l = sim.combat.loadout;
    const next: Loadout = { frame: l.frame, weapon: [l.weapon[0], l.weapon[1]], armor: l.armor, boots: l.boots, relic: l.relic ?? null };
    let old: TrophyItem | null;
    if (key === 'w0' || key === 'w1') {
      const i = key === 'w0' ? 0 : 1;
      old = next.weapon[i];
      next.weapon[i] = d.item;
    } else {
      old = next[key];
      next[key] = d.item;
    }
    this.removeDrop(d);
    if (old && !this.stashItem(old)) this.placeDrop(sim, old, sim.player.x, sim.player.z + 0.8, old.mutation ? 'violet' : old.quality === 2 ? 'gold' : 'white');
    sim.setLoadout(next);
    this.noteSockets(next);
  }

  stashPending(): boolean {
    const d = this.pending;
    if (!d || !this.stashItem(d.item)) return false;
    this.removeDrop(d);
    return true;
  }

  leavePending(): void {
    const d = this.pending;
    if (!d) return;
    d.ignored = true;
    this.pending = null;
  }

  /** Campfire: heal to full, once per campfire. */
  heal(sim: Sim): boolean {
    if (this.room.kind !== 'campfire' || this.healedHere) return false;
    sim.player.hp = sim.player.maxHp;
    this.healedHere = true;
    return true;
  }

  /** Campfire: swap a satchel slot with a socket (either may be empty). */
  swap(sim: Sim, satchelIndex: number, key: SocketKey): void {
    if (satchelIndex < 0 || satchelIndex >= SATCHEL_SIZE || this.locked.has(key)) return;
    const l = sim.combat.loadout;
    const next: Loadout = { frame: l.frame, weapon: [l.weapon[0], l.weapon[1]], armor: l.armor, boots: l.boots, relic: l.relic ?? null };
    const fromSatchel = this.satchel[satchelIndex];
    let old: TrophyItem | null;
    if (key === 'w0' || key === 'w1') {
      const i = key === 'w0' ? 0 : 1;
      old = next.weapon[i];
      next.weapon[i] = fromSatchel;
    } else {
      old = next[key];
      next[key] = fromSatchel;
    }
    this.satchel[satchelIndex] = old;
    sim.setLoadout(next);
    this.noteSockets(next);
  }

  /** Pairs that can fuse: same trophy, same quality below Pristine (satchel and sockets). */
  fusable(sim: Sim): [TrophyItem, TrophyItem][] {
    const l = sim.combat.loadout;
    const all = [l.weapon[0], l.weapon[1], l.armor, l.boots, ...this.satchel].filter((x): x is TrophyItem => x !== null);
    const out: [TrophyItem, TrophyItem][] = [];
    for (let i = 0; i < all.length; i++) {
      for (let j = i + 1; j < all.length; j++) {
        if (all[i].trophy === all[j].trophy && all[i].quality === all[j].quality && all[i].quality < 2) out.push([all[i], all[j]]);
      }
    }
    return out;
  }

  /**
   * Campfire: fuse two copies of a trophy into one of the next quality, keeping up to two of their
   * quirks. The result takes the place of the first (a socket keeps its trophy socketed).
   */
  fuse(sim: Sim, a: TrophyItem, b: TrophyItem): TrophyItem | null {
    if (a === b || a.trophy !== b.trophy || a.quality !== b.quality || a.quality >= 2) return null;
    const quirks = [...new Set([...a.quirks, ...b.quirks])].slice(0, 2);
    const made: TrophyItem = { uid: this.nextUid++, trophy: a.trophy, quality: (a.quality + 1) as Quality, quirks };
    if (a.mutation) made.mutation = a.mutation;
    const l = sim.combat.loadout;
    const next: Loadout = { frame: l.frame, weapon: [l.weapon[0], l.weapon[1]], armor: l.armor, boots: l.boots, relic: l.relic ?? null };
    const replace = (it: TrophyItem, by: TrophyItem | null): void => {
      if (next.weapon[0] === it) next.weapon[0] = by;
      else if (next.weapon[1] === it) next.weapon[1] = by;
      else if (next.armor === it) next.armor = by;
      else if (next.boots === it) next.boots = by;
      else {
        const i = this.satchel.indexOf(it);
        if (i >= 0) this.satchel[i] = by;
      }
    };
    replace(a, made);
    replace(b, null);
    sim.setLoadout(next);
    return made;
  }

  /** Give up: the run ends as a fall (socketed trophies still come home). */
  abandon(sim: Sim): void {
    if (this.phase === 'over') return;
    this.pending = null;
    this.finish(sim, 'died');
  }

  /** After the boss: go home with everything. */
  surface(sim: Sim): void {
    if (this.phase !== 'choice') return;
    this.finish(sim, 'surfaced');
  }

  /** After the boss: the next stratum, harder. */
  delve(sim: Sim): void {
    if (this.phase !== 'choice') return;
    this.stratum++;
    this.floor = 1;
    this.planFloor();
    sim.events.push({ type: 'floor', stratum: this.stratum, floor: this.floor });
    this.enter(sim);
  }

  private finish(sim: Sim, result: 'died' | 'surfaced'): void {
    const l = sim.combat.loadout;
    const keyed: { key: SocketKey; item: TrophyItem | null }[] = [
      { key: 'w0', item: l.weapon[0] },
      { key: 'w1', item: l.weapon[1] },
      { key: 'armor', item: l.armor },
      { key: 'boots', item: l.boots },
    ];
    const socketedKeyed = keyed.filter((x): x is { key: SocketKey; item: TrophyItem } => x.item !== null);
    const socketed = socketedKeyed.map((x) => x.item);
    const satchel = this.satchel.filter((x): x is TrophyItem => x !== null);
    this.result = {
      result,
      stratum: this.stratum,
      floor: this.floor,
      kills: this.kills,
      time: this.time,
      banked: result === 'surfaced' ? [...socketed, ...satchel] : socketed,
      socketed: socketedKeyed,
      relicsFound: [...this.relicsFound],
      discoveries: this.found,
      felledBy: result === 'died' && sim.player.hp <= 0 ? sim.combat.lastHurtBy : '',
    };
    this.phase = 'over';
    sim.events.push({ type: 'runOver', result });
  }
}
