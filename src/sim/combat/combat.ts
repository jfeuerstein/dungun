/**
 * The fight: the player's weapon frame and loadout, enemies (src/sim/combat/ai.ts), projectiles,
 * telegraphs, floor zones, decoys, damage, knockback, stagger and hit-stop.
 *
 * Trophies plug in through the behaviour library (src/sim/combat/behaviors.ts): this file raises the
 * events (a shot spawns, a hit lands, the player is hurt, a dodge starts...) and runs every active
 * component's handler for it. Owned by the Sim and stepped once per tick. Projectiles, telegraphs,
 * zones and decoys live in fixed pools.
 */
import { FRAMES, type FrameDef } from '../../content/frames';
import { MONSTERS, type MonsterDef } from '../../content/monsters';
import { QUIRKS } from '../../content/quirks';
import { DT, feel } from '../constants';
import { datan2, wrapAngle } from '../math';
import { isStill, makePlayer, type Player } from '../player';
import type { Room } from '../room';
import type { InputFrame, SimEvent } from '../types';
import { stepEnemy } from './ai';
import { BEHAVIORS, MAX_GEN, type Behavior } from './behaviors';
import { resolveFeel, type FeelDelta } from './feel';
import { compileLoadout, emptyLoadout, sumParam, type ActiveComponent, type CompiledLoadout, type Loadout } from './loadout';
import { NEUTRAL_FEEL, PROJ_LOOK, type Decoy, type Enemy, type FeelProfile, type Projectile, type Team, type Telegraph, type Zone, type ZoneKind } from './types';

export const MAX_PROJECTILES = 320;
export const MAX_TELEGRAPHS = 64;
export const MAX_ZONES = 48;
export const MAX_DECOYS = 6;
const HIT_MEMORY = 8;
/** Dead enemies stay listed this long so their death plays out, s. */
const CORPSE_TIME = 0.8;
/** Echoing quirk: delay and strength of the repeat. */
const ECHO_DELAY = 0.15;
const ECHO_MUL = 0.5;
/** Static quirk: every Nth hit arcs. */
const STATIC_EVERY = 5;
/** Conduct: an electrified goo zone hurts this much per second, and stays charged this long. */
const CONDUCT_DPS = 18;
const CONDUCT_TIME = 2.5;
/** Default effect colour of player shots (the frame's own). */
const BONE = 0xefe6d2;

export type HitSource = 'shot' | 'melee' | 'slam' | 'proc' | 'spread';

/** What an OnHit handler is told. Direction is the way the hit travelled. */
export interface HitInfo {
  e: Enemy;
  amount: number;
  source: HitSource;
  dx: number;
  dz: number;
  proj: Projectile | null;
  killed: boolean;
}

function makeProjectile(): Projectile {
  return {
    alive: false,
    team: 'player',
    look: 0,
    by: '',
    x: 0,
    z: 0,
    px: 0,
    pz: 0,
    vx: 0,
    vz: 0,
    radius: 0.1,
    damage: 0,
    range: 0,
    gen: 0,
    pierce: 0,
    bounce: 0,
    hit: new Array<number>(HIT_MEMORY).fill(-1),
    hitCount: 0,
    feel: 0,
    passWalls: false,
    homing: 0,
    accelerate: false,
    color: BONE,
    webs: false,
  };
}

/** The player's attack timers. */
export interface AttackState {
  cd: number;
  /** Warhammer charge, s. */
  charge: number;
  /** Warhammer recovery after a slam, s. */
  recover: number;
  /** Alternating hand for daggers. */
  side: number;
  /** Where the slam will land, and whether there is a target for it. */
  slamX: number;
  slamZ: number;
  slamValid: boolean;
  /** Id of the enemy currently targeted, or -1. */
  target: number;
}

interface Echo {
  t: number;
  kind: 'shot' | 'strike' | 'slam';
  x: number;
  z: number;
  dx: number;
  dz: number;
}

export interface CombatHost {
  room: Room;
  player: Player;
  events: SimEvent[];
}

export class Combat {
  readonly enemies: Enemy[] = [];
  readonly projectiles: Projectile[] = [];
  readonly telegraphs: Telegraph[] = [];
  readonly zones: Zone[] = [];
  readonly decoys: Decoy[] = [];
  /** Feel profiles hits refer to by index. 0 is the resolved loadout profile. */
  readonly feels: FeelProfile[] = [{ ...NEUTRAL_FEEL }];
  frame: FrameDef = FRAMES.longbow;
  loadout: Loadout = emptyLoadout();
  compiled: CompiledLoadout = compileLoadout(emptyLoadout());
  readonly attack: AttackState = { cd: 0, charge: 0, recover: 0, side: 0, slamX: 0, slamZ: 0, slamValid: false, target: -1 };
  /** Ticks of hit-stop left. */
  hitStop = 0;
  /** Live projectiles. */
  liveProjectiles = 0;
  /** Fight time, s. */
  time = 0;
  /** Sparkeel armor charge, s of movement banked. */
  charge = 0;
  /** Wisp armor cooldown, s. */
  phaseCd = 0;
  /** Static quirk hit counter. */
  private staticCount = 0;
  private echoes: Echo[] = [];
  private nextId = 1;
  private nextWeb = 1;
  private seed = 1;
  /** Extra feel contributions from outside the loadout (perf stress, relics later). */
  private extraFeel: FeelDelta[] = [];
  /** Live dodge trails by kind, extended while the dodge lasts. */
  private trails: Partial<Record<ZoneKind, Zone | null>> = {};
  /** Where the current dodge started. */
  dodgeFromX = 0;
  dodgeFromZ = 0;
  /** Enemies already hit by the current roll. */
  private rolled: number[] = [];

  constructor() {
    for (let i = 0; i < MAX_PROJECTILES; i++) this.projectiles.push(makeProjectile());
    for (let i = 0; i < MAX_TELEGRAPHS; i++) {
      this.telegraphs.push({ alive: false, shape: 'line', x: 0, z: 0, dx: 0, dz: 1, length: 1, width: 1, time: 1, t: 0, owner: -1, active: false, lane: false, seq: 0 });
    }
    for (let i = 0; i < MAX_ZONES; i++) {
      this.zones.push({ alive: false, kind: 'goo', x0: 0, z0: 0, x1: 0, z1: 0, width: 1, time: 1, t: 0, slow: 0, dps: 0, charged: 0 });
    }
    for (let i = 0; i < MAX_DECOYS; i++) this.decoys.push({ alive: false, x: 0, z: 0, time: 1, t: 0, hp: 0, look: 0 });
    this.setFrame('longbow');
  }

  // ---------------------------------------------------------------------------------------------
  // Loadout and feel

  setFrame(id: string): void {
    if (!FRAMES[id]) throw new Error(`unknown frame '${id}'`);
    this.setLoadout({ ...this.loadout, frame: id });
  }

  /** Socket a whole loadout: compiles its components and re-resolves the feel profile. */
  setLoadout(l: Loadout, player?: Player): void {
    const f = FRAMES[l.frame];
    if (!f) throw new Error(`unknown frame '${l.frame}'`);
    this.loadout = { frame: l.frame, weapon: [l.weapon[0], l.weapon[1]], armor: l.armor, boots: l.boots, relic: l.relic ?? null };
    this.frame = f;
    this.compiled = compileLoadout(this.loadout);
    this.refeel();
    this.attack.cd = 0;
    this.attack.charge = 0;
    this.attack.recover = 0;
    if (player) this.applyToPlayer(player);
  }

  /** Movement and dodge style from the loadout. */
  applyToPlayer(p: Player): void {
    const d = makePlayer(0, 0);
    p.dodgeStyle = d.dodgeStyle;
    p.dodgeMul = d.dodgeMul;
    p.rollBounces = d.rollBounces;
    p.hopPeriod = d.hopPeriod;
    p.blinkDistance = d.blinkDistance;
    p.yankReach = d.yankReach;
    p.yankSpeed = d.yankSpeed;
    for (const comp of this.compiled.components) BEHAVIORS[comp.kind]?.apply?.(p, comp);
    p.speedMul = this.feels[0].moveMul;
  }

  /** Feel contributions from outside the loadout. */
  setExtraFeel(deltas: readonly FeelDelta[]): void {
    this.extraFeel = [...deltas];
    this.refeel();
  }

  private refeel(): void {
    this.feels[0] = resolveFeel(this.frame.feel, [...this.compiled.feel, ...this.extraFeel]);
  }

  /** The resolved loadout feel (hits from the frame use it). */
  get loadoutFeel(): FeelProfile {
    return this.feels[0];
  }

  private quirk(q: keyof typeof QUIRKS): number {
    return this.compiled.quirks.get(q) ?? 0;
  }

  private run<K extends keyof Behavior>(hook: K, fn: (b: NonNullable<Behavior[K]>, comp: ActiveComponent) => void): void {
    for (const comp of this.compiled.components) {
      const h = BEHAVIORS[comp.kind]?.[hook];
      if (h) fn(h as NonNullable<Behavior[K]>, comp);
    }
  }

  // ---------------------------------------------------------------------------------------------
  // Enemies

  spawnEnemy(kind: string, x: number, z: number, generation = 0): Enemy {
    const def = MONSTERS[kind];
    if (!def) throw new Error(`unknown monster '${kind}'`);
    this.seed = (Math.imul(this.seed, 1103515245) + 12345) >>> 0;
    const e: Enemy = {
      id: this.nextId++,
      kind,
      alive: true,
      x,
      z,
      px: x,
      pz: z,
      vx: 0,
      vz: 0,
      kx: 0,
      kz: 0,
      facing: 0,
      pfacing: 0,
      radius: def.radius,
      hp: def.hp,
      maxHp: def.hp,
      state: 'move',
      t: 0,
      // Stagger first attacks so a wave does not strike in unison.
      cd: def.cooldown * (0.5 + ((this.seed >>> 8) % 100) / 100),
      ax: 0,
      az: 1,
      ox: x,
      oz: z,
      flash: 0,
      deadT: 0,
      dummy: def.archetype === 'dummy',
      seed: (this.seed >>> 4) % 1000,
      slow: 0,
      slowT: 0,
      tetherT: 0,
      web: 0,
      phased: false,
      generation,
      bounces: 0,
      partner: -1,
      spawnT: 0,
      pattern: 0,
      mutation: null,
      mutT: 0,
    };
    this.enemies.push(e);
    return e;
  }

  byId(id: number): Enemy | null {
    for (const e of this.enemies) if (e.id === id && e.alive) return e;
    return null;
  }

  /** Enemies still fighting (not dummies, not dead). */
  hostilesAlive(): number {
    let n = 0;
    for (const e of this.enemies) if (e.alive && !e.dummy) n++;
    return n;
  }

  /** Can be targeted and hit (alive, not phased out, not still emerging). */
  private hittable(e: Enemy): boolean {
    return e.alive && !e.phased && e.spawnT <= 0;
  }

  slowEnemy(e: Enemy, slow: number, time: number): void {
    if (e.dummy) return;
    e.slow = Math.max(e.slow, slow);
    e.slowT = Math.max(e.slowT, time);
  }

  /** A new room: everything in flight, on the floor or alive goes (the loadout stays). */
  clearRoom(): void {
    this.enemies.length = 0;
    for (const p of this.projectiles) p.alive = false;
    this.liveProjectiles = 0;
    for (const t of this.telegraphs) t.alive = false;
    for (const z of this.zones) z.alive = false;
    for (const d of this.decoys) d.alive = false;
    this.fuses.length = 0;
    this.echoes.length = 0;
    this.hitStop = 0;
    this.trails = {};
  }

  // ---------------------------------------------------------------------------------------------
  // Hit-stop

  /** Freeze the next few ticks (hit-stop). */
  addHitStop(ms: number): void {
    const ticks = Math.round((Math.min(ms, feel.HITSTOP_MAX_MS) / 1000) * 60);
    if (ticks > this.hitStop) this.hitStop = ticks;
  }

  /** Copy current positions into the previous ones (a frozen tick must not interpolate). */
  holdPositions(p: Player): void {
    p.px = p.x;
    p.pz = p.z;
    p.pfacing = p.facing;
    for (const e of this.enemies) {
      e.px = e.x;
      e.pz = e.z;
      e.pfacing = e.facing;
    }
    for (const pr of this.projectiles) {
      if (!pr.alive) continue;
      pr.px = pr.x;
      pr.pz = pr.z;
    }
  }

  // ---------------------------------------------------------------------------------------------
  // Targeting

  nearestEnemy(x: number, z: number, range: number, exclude = -1): Enemy | null {
    let best: Enemy | null = null;
    let bd = range * range;
    for (const e of this.enemies) {
      if (!this.hittable(e) || e.id === exclude) continue;
      const dx = e.x - x;
      const dz = e.z - z;
      const d = dx * dx + dz * dz;
      if (d < bd) {
        bd = d;
        best = e;
      }
    }
    return best;
  }

  /** The enemy with the most others inside `radius` of it, within `range` of (x, z). Ties: nearest. */
  densestEnemy(x: number, z: number, range: number, radius: number): Enemy | null {
    let best: Enemy | null = null;
    let bestN = -1;
    let bestD = Infinity;
    const r2 = range * range;
    const rr = radius * radius;
    for (const e of this.enemies) {
      if (!this.hittable(e)) continue;
      const dx = e.x - x;
      const dz = e.z - z;
      const d = dx * dx + dz * dz;
      if (d > r2) continue;
      let n = 0;
      for (const o of this.enemies) {
        if (!this.hittable(o)) continue;
        const ox = o.x - e.x;
        const oz = o.z - e.z;
        if (ox * ox + oz * oz <= rr) n++;
      }
      if (n > bestN || (n === bestN && d < bestD)) {
        best = e;
        bestN = n;
        bestD = d;
      }
    }
    return best;
  }

  // ---------------------------------------------------------------------------------------------
  // Pools

  private takeProjectile(): Projectile | null {
    for (const q of this.projectiles) if (!q.alive) return q;
    return null;
  }

  private initProjectile(p: Projectile, team: Team, look: number, x: number, z: number, dx: number, dz: number, speed: number, radius: number, damage: number, range: number, gen: number): Projectile {
    p.alive = true;
    p.team = team;
    p.look = look;
    p.x = p.px = x;
    p.z = p.pz = z;
    p.vx = dx * speed;
    p.vz = dz * speed;
    p.radius = radius;
    p.damage = damage;
    p.range = range;
    p.gen = gen;
    p.pierce = 0;
    p.bounce = 0;
    p.hitCount = 0;
    p.feel = 0;
    p.passWalls = false;
    p.homing = 0;
    p.accelerate = false;
    p.color = BONE;
    p.webs = false;
    p.by = '';
    this.liveProjectiles++;
    return p;
  }

  /**
   * A player shot (fired or split off): runs every OnProjectileSpawn handler. When the pool is full,
   * the extra merges into the nearest live shot instead (it hits harder rather than vanishing).
   */
  spawnPlayerShot(h: CombatHost, look: number, x: number, z: number, dx: number, dz: number, speed: number, radius: number, damage: number, range: number, gen: number): Projectile | null {
    const p = this.takeProjectile();
    if (!p) {
      let best: Projectile | null = null;
      let bd = Infinity;
      for (const q of this.projectiles) {
        if (q.team !== 'player') continue;
        const d = (q.x - x) * (q.x - x) + (q.z - z) * (q.z - z);
        if (d < bd) {
          bd = d;
          best = q;
        }
      }
      if (best) best.damage += damage;
      return null;
    }
    this.initProjectile(p, 'player', look, x, z, dx, dz, speed, radius, damage, range, Math.min(gen, MAX_GEN));
    p.color = this.compiled.shotColor ?? BONE;
    this.run('spawn', (fn, comp) => fn(this, h, comp, p));
    if (this.quirk('homing') > 0) p.homing = 2.2 * this.quirk('homing');
    if (this.quirk('accelerating') > 0) p.accelerate = true;
    return p;
  }

  spawnEnemyShot(by: string, look: number, x: number, z: number, dx: number, dz: number, speed: number, radius: number, damage: number, range: number): Projectile | null {
    const p = this.takeProjectile();
    if (!p) return null;
    this.initProjectile(p, 'enemy', look, x, z, dx, dz, speed, radius, damage, range, 0);
    p.by = by;
    return p;
  }

  private killProjectile(p: Projectile): void {
    if (!p.alive) return;
    p.alive = false;
    this.liveProjectiles--;
  }

  addTelegraph(owner: number, shape: 'line' | 'circle', x: number, z: number, dx: number, dz: number, length: number, width: number, time: number, active = false, seq = 0): void {
    for (const t of this.telegraphs) {
      if (t.alive) continue;
      t.alive = true;
      t.owner = owner;
      t.shape = shape;
      t.x = x;
      t.z = z;
      t.dx = dx;
      t.dz = dz;
      t.length = length;
      t.width = width;
      t.time = time;
      t.t = 0;
      t.active = active;
      t.lane = false;
      t.seq = seq;
      return;
    }
  }

  clearTelegraphs(owner: number): void {
    for (const t of this.telegraphs) if (t.alive && t.owner === owner) t.alive = false;
  }

  /** A charge begins: its warnings become lanes that stay up while it runs (`time` s at most). */
  telegraphsToLanes(owner: number, time: number): void {
    for (const t of this.telegraphs) {
      if (!t.alive || t.owner !== owner) continue;
      t.lane = true;
      t.t = 0;
      t.time = time;
    }
  }

  /** The charger left its current lane (it bounced): drop that lane. */
  dropFirstLane(owner: number): void {
    let first: Telegraph | null = null;
    for (const t of this.telegraphs) if (t.alive && t.lane && t.owner === owner && (first === null || t.seq < first.seq)) first = t;
    if (first) first.alive = false;
  }

  addZone(kind: ZoneKind, x0: number, z0: number, x1: number, z1: number, width: number, time: number, slow: number, dps: number): Zone | null {
    let z: Zone | null = null;
    for (const q of this.zones) {
      if (!q.alive) {
        z = q;
        break;
      }
    }
    if (!z) {
      // Recycle the oldest.
      let oldest = this.zones[0];
      for (const q of this.zones) if (q.t / q.time > oldest.t / oldest.time) oldest = q;
      z = oldest;
    }
    z.alive = true;
    z.kind = kind;
    z.x0 = x0;
    z.z0 = z0;
    z.x1 = x1;
    z.z1 = z1;
    z.width = width;
    z.time = time;
    z.t = 0;
    z.slow = slow;
    z.dps = dps;
    z.charged = 0;
    return z;
  }

  startTrail(h: CombatHost, kind: ZoneKind, width: number, time: number, slow: number, dps: number): void {
    this.trails[kind] = this.addZone(kind, this.dodgeFromX, this.dodgeFromZ, h.player.x, h.player.z, width, time, slow, dps);
  }

  extendTrail(h: CombatHost, kind: ZoneKind): void {
    const z = this.trails[kind];
    if (!z || !z.alive) return;
    z.x1 = h.player.x;
    z.z1 = h.player.z;
  }

  addDecoy(h: CombatHost, x: number, z: number, time: number, look: number): void {
    let d = this.decoys.find((q) => !q.alive) ?? null;
    if (!d) {
      d = this.decoys[0];
      for (const q of this.decoys) if (q.t > d.t) d = q;
    }
    d.alive = true;
    d.x = x;
    d.z = z;
    d.time = time;
    d.t = 0;
    d.hp = 3;
    d.look = look;
    h.events.push({ type: 'decoy', x, z, look });
  }

  // ---------------------------------------------------------------------------------------------
  // Damage

  damageEnemy(host: CombatHost, e: Enemy, amount: number, feelIdx: number, fromX: number, fromZ: number, source: HitSource = 'shot', proj: Projectile | null = null): void {
    if (!this.hittable(e)) return;
    const fp = this.feels[feelIdx] ?? this.feels[0];
    e.flash = 0.1;
    let killed = false;
    let dx = e.x - fromX;
    let dz = e.z - fromZ;
    const d = Math.sqrt(dx * dx + dz * dz);
    if (d > 1e-6) {
      dx /= d;
      dz /= d;
    } else {
      dx = 0;
      dz = -1;
    }
    // Mutated with a Shellback trick: its shell takes 40% off every hit unless it is attacking.
    if (e.mutation === 'shellback' && e.state !== 'attack' && e.state !== 'recover') amount *= 0.6;
    if (!e.dummy) {
      e.hp -= amount;
      const kb = source === 'proc' || source === 'spread' ? fp.knockback * 0.4 : fp.knockback;
      e.kx += dx * kb;
      e.kz += dz * kb;
      const arch = MONSTERS[e.kind].archetype;
      if (kb >= feel.STAGGER_KNOCKBACK && e.state === 'windup' && arch !== 'bomber' && arch !== 'boss') {
        e.state = 'recover';
        e.t = 0.45;
        e.cd = MONSTERS[e.kind].cooldown * 0.5;
        e.partner = -1;
        this.clearTelegraphs(e.id);
        host.events.push({ type: 'stagger', enemy: e.id });
      }
      if (e.hp <= 0) killed = true;
    }
    if (source !== 'proc' && source !== 'spread') this.addHitStop(fp.hitStopMs);
    host.events.push({ type: 'hit', x: e.x, z: e.z, enemy: e.id, amount, feel: feelIdx, killed, dummy: e.dummy });
    // Damage spreads along a web (never re-spreads).
    if (source !== 'spread' && e.tetherT > 0) {
      const share = amount * this.webSpread;
      for (const o of this.enemies) {
        if (o === e || !this.hittable(o) || o.tetherT <= 0 || o.web !== e.web) continue;
        host.events.push({ type: 'arc', x0: e.x, z0: e.z, x1: o.x, z1: o.z, color: 0xd2c4ee });
        this.damageEnemy(host, o, share, feelIdx, e.x, e.z, 'spread');
      }
    }
    if (killed) this.kill(host, e);
    // Trophies react to primary hits only: shots, strikes, slams.
    if (source === 'shot' || source === 'melee' || source === 'slam') {
      const hit: HitInfo = { e, amount, source, dx, dz, proj, killed };
      if (proj) {
        const l = Math.sqrt(proj.vx * proj.vx + proj.vz * proj.vz) || 1;
        hit.dx = proj.vx / l;
        hit.dz = proj.vz / l;
      }
      this.run('hit', (fn, comp) => fn(this, host, comp, hit));
      const st = this.quirk('static');
      if (st > 0 && ++this.staticCount >= STATIC_EVERY) {
        this.staticCount = 0;
        this.chainFrom(host, e, st, 4, amount * 0.6, 0xf3ee6a);
      }
    }
  }

  /** Last web's spread share (set by tether). */
  private webSpread = 0.4;

  private kill(host: CombatHost, e: Enemy): void {
    e.alive = false;
    e.state = 'dead';
    e.deadT = 0;
    e.phased = false;
    this.clearTelegraphs(e.id);
    this.clearTelegraphs(-e.id - 100000);
    if (e.partner >= 0) {
      const o = this.byId(e.partner);
      if (o) {
        o.partner = -1;
        this.clearTelegraphs(o.id);
      }
      e.partner = -1;
    }
    host.events.push({ type: 'kill', x: e.x, z: e.z, enemy: e.id, kind: e.kind, mutation: e.mutation });
    const def = MONSTERS[e.kind];
    // Monster death tricks: Gloops split, Boomtoads burst.
    if (def.splitsInto && e.generation === 0) {
      for (let i = 0; i < def.splitsInto.count; i++) {
        const a = (i / def.splitsInto.count) * 6.283185307179586 + e.seed;
        const ox = (i % 2 === 0 ? 1 : -1) * 0.45;
        const child = this.spawnEnemy(def.splitsInto.kind, e.x + ox, e.z + (a > 3 ? 0.2 : -0.2), 1);
        child.kx = ox * 6;
        child.cd = 0.8;
      }
      host.events.push({ type: 'enemySplit', x: e.x, z: e.z, n: def.splitsInto.count });
    }
    // Mutated: a Gloop trick splits it in two smaller copies; a Boomtoad trick makes it burst.
    if (e.mutation === 'gloop' && e.generation === 0 && !def.splitsInto) {
      for (let i = 0; i < 2; i++) {
        const child = this.spawnEnemy(e.kind, e.x + (i ? 0.45 : -0.45), e.z, 1);
        child.maxHp = child.hp = Math.max(1, Math.round(e.maxHp * 0.4));
        child.kx = (i ? 1 : -1) * 3;
        child.cd = 0.8;
      }
      host.events.push({ type: 'enemySplit', x: e.x, z: e.z, n: 2 });
    }
    if (e.mutation === 'boomtoad' && def.deathBurst === undefined) {
      this.addTelegraph(-e.id, 'circle', e.x, e.z, 0, 0, 1.8, 1.8, 0.55);
      this.fuses.push({ x: e.x, z: e.z, t: 0.55, radius: 1.8, owner: -e.id, by: e.kind });
    }
    if (def.deathBurst !== undefined) {
      // A fuse, shown as a circle, then the burst (it can catch you, and other monsters).
      this.addTelegraph(-e.id, 'circle', e.x, e.z, 0, 0, def.reach, def.reach, def.deathBurst);
      this.fuses.push({ x: e.x, z: e.z, t: def.deathBurst, radius: def.reach, owner: -e.id, by: e.kind });
    }
    // Quirks on kills.
    if (this.quirk('splintering') > 0) {
      const n = 3 + this.quirk('splintering');
      for (let i = 0; i < n; i++) {
        const a = (i / n) * 6.283185307179586;
        const ca = 1 - (a * a) / 2 + (a * a * a * a) / 24 - (a * a * a * a * a * a) / 720;
        const sa = a - (a * a * a) / 6 + (a * a * a * a * a) / 120 - (a * a * a * a * a * a * a) / 5040;
        this.spawnPlayerShot(host, PROJ_LOOK.shard, e.x, e.z, ca, sa, 13, 0.12, 6, 5, MAX_GEN);
      }
    }
    const vamp = this.quirk('vampiric');
    if (vamp > 0) {
      this.seed = (Math.imul(this.seed, 1103515245) + 12345) >>> 0;
      if ((this.seed >>> 8) % 100 < 10 * vamp && host.player.hp < host.player.maxHp && host.player.hp > 0) {
        host.player.hp++;
        host.events.push({ type: 'heal', x: host.player.x, z: host.player.z, hp: host.player.hp });
      }
    }
  }

  /**
   * A second trick at work: a Wisp trick phases it out for a moment every few seconds; a Stringer trick
   * leaves webs where it walks; a Sparkeel trick pulses a shock ring (telegraphed); the Gloop, Shellback
   * and Boomtoad tricks act on hits and deaths (damageEnemy, kill).
   */
  private mutationTick(h: CombatHost, e: Enemy): void {
    const def = MONSTERS[e.kind];
    if (!e.alive || def.archetype === 'boss') return;
    e.mutT += DT;
    switch (e.mutation) {
      case 'wisp':
        if (def.archetype !== 'phaser') {
          const cycle = e.mutT % 4.2;
          e.phased = cycle > 3 && e.state !== 'windup' && e.state !== 'attack';
        }
        break;
      case 'stringer':
        if (e.mutT >= 1.6) {
          e.mutT = 0;
          this.addZone('enemyWeb', e.x, e.z, e.x, e.z, 1.6, 2.5, 0.35, 0);
        }
        break;
      case 'sparkeel': {
        const cycle = e.mutT % 5;
        if (cycle < DT * 1.01) this.addTelegraph(-e.id - 100000, 'circle', e.x, e.z, 0, 0, 1.6, 1.6, 0.8);
        if (Math.abs(cycle - 0.8) < DT * 0.51) {
          for (const t of this.telegraphs) {
            if (!t.alive || t.owner !== -e.id - 100000) continue;
            h.events.push({ type: 'zap', x0: t.x - 1.6, z0: t.z, x1: t.x + 1.6, z1: t.z });
            if (this.pointHitsPlayer(h, t.x, t.z, t.length)) this.hurtPlayer(h, 1, t.x, t.z, e.kind);
            t.alive = false;
          }
        }
        break;
      }
      default:
        break;
    }
  }

  /** Pending bursts (Boomtoad fuses). */
  private fuses: { x: number; z: number; t: number; radius: number; owner: number; by: string }[] = [];

  /** A Boomtoad's own burst at the end of its wind-up: it dies in it. */
  detonate(h: CombatHost, e: Enemy, def: MonsterDef): void {
    this.enemyBurst(h, e.x, e.z, def.reach, def.damage, e.kind);
    e.hp = 0;
    this.kill(h, e);
    this.clearTelegraphs(-e.id);
    this.fuses = this.fuses.filter((f) => f.owner !== -e.id);
  }

  enemyBurst(h: CombatHost, x: number, z: number, radius: number, damage: number, by: string): void {
    h.events.push({ type: 'shockwave', x, z, radius, color: 0xff5a26, enemy: true });
    if (this.pointHitsPlayer(h, x, z, radius)) this.hurtPlayer(h, damage, x, z, by);
    // Other monsters caught in it take a beating too.
    for (const o of this.enemies) {
      if (!this.hittable(o) || o.dummy) continue;
      const dx = o.x - x;
      const dz = o.z - z;
      if (dx * dx + dz * dz <= radius * radius) this.damageEnemy(h, o, 25, 0, x, z, 'proc');
    }
  }

  /** Monster kind behind the last hit the player took. */
  lastHurtBy = '';

  /** `by`: the monster kind that dealt it ('' if none), for the death summary. */
  hurtPlayer(host: CombatHost, amount: number, fromX: number, fromZ: number, by = ''): boolean {
    const p = host.player;
    if (p.iframes > 0 || p.downT > 0 || p.hp <= 0 || p.phaseT > 0) return false;
    // Glass Idol: you take double damage.
    if (this.compiled.relic === 'idol') amount *= 2;
    p.hp = Math.max(0, p.hp - amount);
    p.iframes = feel.HURT_IFRAMES;
    let dx = p.x - fromX;
    let dz = p.z - fromZ;
    const d = Math.sqrt(dx * dx + dz * dz);
    if (d > 1e-6) {
      dx /= d;
      dz /= d;
    } else {
      dz = 1;
    }
    p.kx += dx * feel.HURT_KNOCKBACK;
    p.kz += dz * feel.HURT_KNOCKBACK;
    this.addHitStop(feel.HURT_HITSTOP_MS);
    this.lastHurtBy = by;
    host.events.push({ type: 'hurt', x: p.x, z: p.z, hp: p.hp, by });
    this.run('hurt', (fn, comp) => fn(this, host, comp, fromX, fromZ));
    if (p.hp <= 0) {
      p.downT = feel.RESPAWN_TIME;
      p.vx = p.vz = 0;
      host.events.push({ type: 'down', x: p.x, z: p.z });
    }
    return true;
  }

  /** Touching a dashing enemy (lunge, charge) hurts. */
  contactHurt(h: CombatHost, e: Enemy, def: MonsterDef): void {
    const p = h.player;
    const dx = p.x - e.x;
    const dz = p.z - e.z;
    const r = e.radius + feel.PLAYER_RADIUS + 0.05;
    if (dx * dx + dz * dz < r * r) {
      this.hurtPlayer(h, def.damage, e.x, e.z, e.kind);
      return;
    }
    for (const d of this.decoys) {
      if (!d.alive) continue;
      const ex = d.x - e.x;
      const ez = d.z - e.z;
      if (ex * ex + ez * ez < (e.radius + 0.4) * (e.radius + 0.4)) d.hp--;
    }
  }

  pointHitsPlayer(h: CombatHost, x: number, z: number, radius: number): boolean {
    const dx = h.player.x - x;
    const dz = h.player.z - z;
    const r = radius + feel.PLAYER_RADIUS;
    return dx * dx + dz * dz <= r * r;
  }

  segmentHitsPlayer(h: CombatHost, x0: number, z0: number, x1: number, z1: number, halfWidth: number): boolean {
    return segDist(h.player.x, h.player.z, x0, z0, x1, z1) <= halfWidth + feel.PLAYER_RADIUS;
  }

  // ---------------------------------------------------------------------------------------------
  // Shared effects the behaviours use

  /** A burst: damages enemies in a radius (proc) and knocks them out from the centre. */
  burst(h: CombatHost, x: number, z: number, radius: number, damage: number, knock: number, exclude: number, color: number, wave = false): void {
    h.events.push(wave ? { type: 'shockwave', x, z, radius, color, enemy: false } : { type: 'explode', x, z, radius, color });
    const r2 = radius * radius;
    for (const o of this.enemies) {
      if (!this.hittable(o) || o.id === exclude) continue;
      const dx = o.x - x;
      const dz = o.z - z;
      const d2 = dx * dx + dz * dz;
      if (d2 > r2 + o.radius * o.radius) continue;
      this.damageEnemy(h, o, damage, 0, x, z, 'proc');
      if (!o.dummy) {
        const d = Math.sqrt(d2) || 1;
        o.kx += (dx / d) * knock;
        o.kz += (dz / d) * knock;
      }
    }
  }

  /** Lightning from an enemy to its nearest neighbours (proc, shock). */
  chainFrom(h: CombatHost, from: Enemy, arcs: number, range: number, damage: number, color: number): void {
    let src = from;
    const seen: number[] = [from.id];
    for (let i = 0; i < arcs; i++) {
      let best: Enemy | null = null;
      let bd = range * range;
      for (const o of this.enemies) {
        if (!this.hittable(o) || seen.includes(o.id)) continue;
        const dx = o.x - src.x;
        const dz = o.z - src.z;
        const d = dx * dx + dz * dz;
        if (d < bd) {
          bd = d;
          best = o;
        }
      }
      if (!best) break;
      seen.push(best.id);
      h.events.push({ type: 'arc', x0: src.x, z0: src.z, x1: best.x, z1: best.z, color });
      this.shockAt(h, best.x, best.z);
      this.damageEnemy(h, best, damage, 0, src.x, src.z, 'proc');
      src = best;
    }
  }

  /** Bolts from a point to the `n` nearest enemies (proc, shock). Returns how many struck. */
  boltsFrom(h: CombatHost, x: number, z: number, n: number, range: number, damage: number, color: number): number {
    let struck = 0;
    const seen: number[] = [];
    for (let i = 0; i < n; i++) {
      let best: Enemy | null = null;
      let bd = range * range;
      for (const o of this.enemies) {
        if (!this.hittable(o) || seen.includes(o.id)) continue;
        const d = (o.x - x) * (o.x - x) + (o.z - z) * (o.z - z);
        if (d < bd) {
          bd = d;
          best = o;
        }
      }
      if (!best) break;
      seen.push(best.id);
      h.events.push({ type: 'arc', x0: x, z0: z, x1: best.x, z1: best.z, color });
      this.shockAt(h, best.x, best.z);
      this.damageEnemy(h, best, damage, 0, x, z, 'proc');
      struck++;
    }
    return struck;
  }

  /** Conduct: shock reaching a goo zone electrifies it. */
  shockAt(h: CombatHost, x: number, z: number): void {
    for (const zn of this.zones) {
      if (!zn.alive || zn.kind !== 'goo') continue;
      if (segDist(x, z, zn.x0, zn.z0, zn.x1, zn.z1) > zn.width / 2 + 0.3) continue;
      if (zn.charged <= 0) h.events.push({ type: 'conduct', x, z });
      zn.charged = CONDUCT_TIME;
    }
  }

  /** Stringer weapon: tie `e` and up to `links` neighbours into one web for `time` seconds. */
  tether(h: CombatHost, e: Enemy, links: number, range: number, time: number, spread: number): void {
    if (e.dummy) return;
    const web = e.tetherT > 0 ? e.web : this.nextWeb++;
    e.web = web;
    e.tetherT = time;
    this.webSpread = spread;
    let made = 0;
    for (const o of this.enemies) {
      if (made >= links) break;
      if (o === e || !this.hittable(o) || o.dummy) continue;
      const dx = o.x - e.x;
      const dz = o.z - e.z;
      if (dx * dx + dz * dz > range * range) continue;
      o.web = web;
      o.tetherT = time;
      made++;
    }
  }

  /** Shellback boots: enemies the roll runs into take a hit and fly; the roll bounces off them. */
  rollHits(h: CombatHost, damage: number, launch: number): void {
    const p = h.player;
    for (const e of this.enemies) {
      if (!this.hittable(e) || this.rolled.includes(e.id)) continue;
      const dx = e.x - p.x;
      const dz = e.z - p.z;
      const r = e.radius + feel.PLAYER_RADIUS + 0.1;
      if (dx * dx + dz * dz > r * r) continue;
      this.rolled.push(e.id);
      this.damageEnemy(h, e, damage, 0, p.x, p.z, 'melee');
      if (!e.dummy) {
        const d = Math.sqrt(dx * dx + dz * dz) || 1;
        e.kx += (dx / d) * launch;
        e.kz += (dz / d) * launch;
      }
      if (p.bouncesLeft > 0) {
        p.bouncesLeft--;
        const d = Math.sqrt(dx * dx + dz * dz) || 1;
        const nx = dx / d;
        const nz = dz / d;
        const dot = p.dodgeDx * nx + p.dodgeDz * nz;
        p.dodgeDx -= 2 * dot * nx;
        p.dodgeDz -= 2 * dot * nz;
        h.events.push({ type: 'bounce', x: p.x, z: p.z });
      }
    }
  }

  // ---------------------------------------------------------------------------------------------
  // The player's frame

  /** Runs the frame's attack rule. Returns the yaw the player should face (aiming), or null. */
  stepFrame(host: CombatHost, _input: InputFrame): number | null {
    const p = host.player;
    const a = this.attack;
    const f = this.frame;
    const fp = this.feels[0];
    a.cd = Math.max(0, a.cd - DT);
    a.recover = Math.max(0, a.recover - DT);
    a.target = -1;
    a.slamValid = false;
    if (p.downT > 0) {
      a.charge = 0;
      return null;
    }
    const still = isStill(p);
    const cadence = Math.max(0.05, fp.cadence);
    const reachMul = Math.max(1, sumParam(this.compiled, 'pierce', 'reachMul') || 1);

    if (f.rule === 'still' && f.projectile) {
      const t = this.nearestEnemy(p.x, p.z, f.range);
      if (!t || !still) return null;
      a.target = t.id;
      const dx = t.x - p.x;
      const dz = t.z - p.z;
      const yaw = datan2(dx, dz);
      // Fire once the body has turned close to the target.
      const facingOk = Math.abs(wrapAngle(yaw - p.facing)) < 0.5;
      if (a.cd <= 0 && p.stillTime >= (f.firstDelay ?? 0) && facingOk) {
        const d = Math.sqrt(dx * dx + dz * dz) || 1;
        this.fireShot(host, p.x, p.z, dx / d, dz / d, 1);
        a.cd = f.interval / cadence;
      }
      return yaw;
    }

    if (f.rule === 'moving' && f.melee) {
      const reach = f.melee.reach * reachMul;
      const t = this.nearestEnemy(p.x, p.z, reach + 0.6);
      if (!t) return null;
      a.target = t.id;
      if (still || a.cd > 0) return null;
      const dx = t.x - p.x;
      const dz = t.z - p.z;
      const d = Math.sqrt(dx * dx + dz * dz) || 1;
      if (d > reach + t.radius) return null;
      this.strike(host, p.x, p.z, dx / d, dz / d, 1);
      a.cd = f.interval / cadence;
      return null;
    }

    if (f.rule === 'charge' && f.slam) {
      const s = f.slam;
      const radius = s.radius * (reachMul > 1 ? 1 + (reachMul - 1) * 0.7 : 1);
      if (!still) {
        a.charge = 0;
        return null;
      }
      if (a.recover > 0) return null;
      a.charge = Math.min(s.charge / cadence, a.charge + DT);
      const t = this.densestEnemy(p.x, p.z, s.reach + radius, radius);
      if (!t) return null;
      a.target = t.id;
      let dx = t.x - p.x;
      let dz = t.z - p.z;
      const d = Math.sqrt(dx * dx + dz * dz);
      const yaw = datan2(dx, dz);
      // The slam lands on the cluster, but no further than `reach` from the player.
      if (d > s.reach) {
        dx = (dx / d) * s.reach;
        dz = (dz / d) * s.reach;
      }
      a.slamX = p.x + dx;
      a.slamZ = p.z + dz;
      a.slamValid = true;
      if (a.charge >= s.charge / cadence - 1e-9) {
        this.slam(host, a.slamX, a.slamZ, radius, 1);
        a.charge = 0;
        a.recover = s.recover;
      }
      return yaw;
    }
    return null;
  }

  private queueEcho(kind: Echo['kind'], x: number, z: number, dx: number, dz: number, mul: number): void {
    if (mul < 1 || this.quirk('echoing') <= 0) return;
    this.echoes.push({ t: ECHO_DELAY, kind, x, z, dx, dz });
  }

  private fireShot(h: CombatHost, x: number, z: number, ux: number, uz: number, mul: number): void {
    const f = this.frame;
    if (!f.projectile) return;
    const sx = x + ux * 0.5;
    const sz = z + uz * 0.5;
    this.spawnPlayerShot(h, PROJ_LOOK.arrow, sx, sz, ux, uz, f.projectile.speed, f.projectile.radius, f.damage * mul, f.projectile.range, 0);
    h.events.push({ type: 'shoot', x: sx, z: sz, dx: ux, dz: uz, frame: f.id });
    this.queueEcho('shot', x, z, ux, uz, mul);
  }

  private strike(h: CombatHost, x: number, z: number, ux: number, uz: number, mul: number): void {
    const f = this.frame;
    const m = f.melee;
    if (!m) return;
    const reach = m.reach * Math.max(1, sumParam(this.compiled, 'pierce', 'reachMul') || 1);
    const yaw = datan2(ux, uz);
    for (const e of this.enemies) {
      if (!this.hittable(e)) continue;
      const ex = e.x - x;
      const ez = e.z - z;
      const ed = Math.sqrt(ex * ex + ez * ez);
      if (ed > reach + e.radius) continue;
      if (ed > 0.4 && Math.abs(wrapAngle(datan2(ex, ez) - yaw)) > m.halfArc) continue;
      this.damageEnemy(h, e, f.damage * mul, 0, x, z, 'melee');
    }
    this.attack.side ^= 1;
    h.events.push({ type: 'strike', x, z, dx: ux, dz: uz, reach, halfArc: m.halfArc, side: this.attack.side });
    this.queueEcho('strike', x, z, ux, uz, mul);
  }

  private slam(h: CombatHost, x: number, z: number, radius: number, mul: number): void {
    const f = this.frame;
    for (const e of this.enemies) {
      if (!this.hittable(e)) continue;
      const ex = e.x - x;
      const ez = e.z - z;
      const rr = radius + e.radius * 0.5;
      if (ex * ex + ez * ez > rr * rr) continue;
      this.damageEnemy(h, e, f.damage * mul, 0, x, z, 'slam');
    }
    h.events.push({ type: 'slam', x, z, radius });
    this.queueEcho('slam', x, z, 0, 0, mul);
  }

  // ---------------------------------------------------------------------------------------------
  // Per tick: behaviours, enemies, projectiles, zones

  /** After the player moved: dodge and hop hooks, ticks, echoes, decoys. */
  stepBehaviors(h: CombatHost): void {
    const p = h.player;
    for (const ev of h.events) {
      if (ev.type === 'dodgeStart') {
        this.dodgeFromX = ev.x;
        this.dodgeFromZ = ev.z;
        this.rolled.length = 0;
        this.run('dodgeStart', (fn, comp) => fn(this, h, comp));
        if (this.quirk('taunting') > 0) this.addDecoy(h, ev.x, ev.z, 1.5 + 0.5 * this.quirk('taunting'), 1);
      } else if (ev.type === 'dodgeEnd') {
        this.run('dodgeEnd', (fn, comp) => fn(this, h, comp));
      } else if (ev.type === 'hopLand') {
        this.run('hopLand', (fn, comp) => fn(this, h, comp));
      }
    }
    if (p.dodgeT > 0) this.run('dodgeTick', (fn, comp) => fn(this, h, comp));
    this.run('tick', (fn, comp) => fn(this, h, comp));
    this.phaseCd = Math.max(0, this.phaseCd - DT);
    // Echoes: the attack again, softer.
    for (let i = this.echoes.length - 1; i >= 0; i--) {
      const ec = this.echoes[i];
      ec.t -= DT;
      if (ec.t > 0) continue;
      this.echoes.splice(i, 1);
      if (ec.kind === 'shot') this.fireShot(h, p.x, p.z, ec.dx, ec.dz, ECHO_MUL);
      else if (ec.kind === 'strike') this.strike(h, p.x, p.z, ec.dx, ec.dz, ECHO_MUL);
      else if (this.frame.slam) this.slam(h, ec.x, ec.z, this.frame.slam.radius, ECHO_MUL);
    }
    for (const d of this.decoys) {
      if (!d.alive) continue;
      d.t += DT;
      if (d.t >= d.time || d.hp <= 0) d.alive = false;
    }
  }

  stepEnemies(host: CombatHost): void {
    this.time += DT;
    for (const e of this.enemies) {
      e.px = e.x;
      e.pz = e.z;
      e.pfacing = e.facing;
      e.flash = Math.max(0, e.flash - DT);
      if (!e.alive) {
        e.deadT += DT;
        continue;
      }
      if (e.dummy) continue;
      if (e.spawnT > 0) {
        e.spawnT = Math.max(0, e.spawnT - DT);
        continue;
      }
      stepEnemy(this, host, e, MONSTERS[e.kind]);
      if (e.mutation) this.mutationTick(host, e);
    }
    // Enemies do not stack: push overlapping pairs apart.
    const list = this.enemies;
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (!a.alive || a.phased) continue;
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        if (!b.alive || b.phased) continue;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const min = a.radius + b.radius;
        const d2 = dx * dx + dz * dz;
        if (d2 >= min * min || d2 < 1e-12) continue;
        const d = Math.sqrt(d2);
        const push = (min - d) / d;
        const wa = a.dummy ? 0 : b.dummy ? 1 : 0.5;
        const wb = 1 - wa;
        a.x -= dx * push * wa;
        a.z -= dz * push * wa;
        b.x += dx * push * wb;
        b.z += dz * push * wb;
      }
    }
    // Fuses (Boomtoad death bursts).
    for (let i = this.fuses.length - 1; i >= 0; i--) {
      const f = this.fuses[i];
      f.t -= DT;
      if (f.t > 0) continue;
      this.fuses.splice(i, 1);
      this.clearTelegraphs(f.owner);
      this.enemyBurst(host, f.x, f.z, f.radius, 1, f.by);
    }
    // Drop corpses whose death has played out.
    for (let i = list.length - 1; i >= 0; i--) if (!list[i].alive && list[i].deadT > CORPSE_TIME) list.splice(i, 1);
  }

  stepProjectiles(host: CombatHost): void {
    const p = host.player;
    const room = host.room;
    const hw = room.width / 2;
    const hd = room.depth / 2;
    for (const pr of this.projectiles) {
      if (!pr.alive) continue;
      pr.px = pr.x;
      pr.pz = pr.z;
      if (pr.homing > 0 && pr.team === 'player') {
        const t = this.nearestEnemy(pr.x, pr.z, 6);
        if (t) {
          const sp = Math.sqrt(pr.vx * pr.vx + pr.vz * pr.vz);
          const cur = datan2(pr.vx, pr.vz);
          const want = datan2(t.x - pr.x, t.z - pr.z);
          const d = wrapAngle(want - cur);
          const turn = Math.max(-pr.homing * DT, Math.min(pr.homing * DT, d));
          // Rotate the velocity by `turn` (small angle) and renormalise to keep the speed.
          const ca = 1 - (turn * turn) / 2;
          const sa = turn - (turn * turn * turn) / 6;
          const vx = pr.vx * ca + pr.vz * sa;
          const vz = -pr.vx * sa + pr.vz * ca;
          const l = Math.sqrt(vx * vx + vz * vz) || 1;
          pr.vx = (vx / l) * sp;
          pr.vz = (vz / l) * sp;
        }
      }
      pr.x += pr.vx * DT;
      pr.z += pr.vz * DT;
      pr.range -= Math.sqrt(pr.vx * pr.vx + pr.vz * pr.vz) * DT;
      if (pr.team === 'player') {
        for (const e of this.enemies) {
          if (!this.hittable(e)) continue;
          let seen = false;
          for (let k = 0; k < pr.hitCount && k < HIT_MEMORY; k++) if (pr.hit[k] === e.id) seen = true;
          if (seen) continue;
          const dx = e.x - pr.x;
          const dz = e.z - pr.z;
          const r = e.radius + pr.radius;
          if (dx * dx + dz * dz > r * r) continue;
          pr.hit[pr.hitCount % HIT_MEMORY] = e.id;
          pr.hitCount++;
          this.damageEnemy(host, e, pr.damage, pr.feel, pr.px, pr.pz, 'shot', pr);
          if (pr.pierce > 0) {
            pr.pierce--;
          } else if (pr.bounce > 0) {
            // Ricochet to the next enemy.
            pr.bounce--;
            const n = this.nearestEnemy(pr.x, pr.z, 7, e.id);
            if (n) {
              const sp = Math.sqrt(pr.vx * pr.vx + pr.vz * pr.vz) * (pr.accelerate ? 1.2 : 1);
              const ux = n.x - pr.x;
              const uz = n.z - pr.z;
              const l = Math.sqrt(ux * ux + uz * uz) || 1;
              pr.vx = (ux / l) * sp;
              pr.vz = (uz / l) * sp;
              if (pr.accelerate) pr.damage *= 1.15;
              pr.range = Math.max(pr.range, 6);
              host.events.push({ type: 'bounce', x: pr.x, z: pr.z });
            } else {
              host.events.push({ type: 'projEnd', x: pr.x, z: pr.z, team: pr.team, wall: false });
              this.killProjectile(pr);
            }
            break;
          } else {
            host.events.push({ type: 'projEnd', x: pr.x, z: pr.z, team: pr.team, wall: false });
            this.killProjectile(pr);
            break;
          }
        }
        if (!pr.alive) continue;
      } else {
        const r = feel.PLAYER_RADIUS + pr.radius;
        const dx = p.x - pr.x;
        const dz = p.z - pr.z;
        if (dx * dx + dz * dz <= r * r && p.downT <= 0 && p.hp > 0) {
          const reflect = this.compiled.has.has('reflectStill') && p.stillTime >= (this.reflectAfter() ?? 1e9);
          if (reflect) {
            // Shellback armor: the shot bounces back as yours.
            const t = this.nearestEnemy(pr.x, pr.z, 14);
            const sp = Math.sqrt(pr.vx * pr.vx + pr.vz * pr.vz) * 1.6;
            let ux = t ? t.x - pr.x : -pr.vx;
            let uz = t ? t.z - pr.z : -pr.vz;
            const l = Math.sqrt(ux * ux + uz * uz) || 1;
            ux /= l;
            uz /= l;
            pr.team = 'player';
            pr.look = PROJ_LOOK.shard;
            pr.vx = ux * sp;
            pr.vz = uz * sp;
            pr.damage = 15;
            pr.range = 14;
            pr.hitCount = 0;
            pr.passWalls = false;
            pr.color = 0x8fc4dd;
            host.events.push({ type: 'reflect', x: pr.x, z: pr.z });
            continue;
          }
          // A dodge's i-frames let the shot fly through you.
          if (this.hurtPlayer(host, pr.damage, pr.px, pr.pz, pr.by)) {
            this.endShot(host, pr, false);
            continue;
          }
        } else {
          // Decoys soak enemy shots.
          let soaked = false;
          for (const d of this.decoys) {
            if (!d.alive) continue;
            const ex = d.x - pr.x;
            const ez = d.z - pr.z;
            if (ex * ex + ez * ez <= (pr.radius + 0.4) * (pr.radius + 0.4)) {
              d.hp--;
              soaked = true;
              break;
            }
          }
          if (soaked) {
            this.endShot(host, pr, false);
            continue;
          }
        }
      }
      // Walls and solid props stop shots, unless they bounce or phase through.
      if (!pr.passWalls) {
        let nx = 0;
        let nz = 0;
        if (pr.x < -hw) nx = 1;
        else if (pr.x > hw) nx = -1;
        if (pr.z < -hd) nz = 1;
        else if (pr.z > hd) nz = -1;
        if (nx === 0 && nz === 0) {
          for (const b of room.solids) {
            if (pr.x > b.x0 && pr.x < b.x1 && pr.z > b.z0 && pr.z < b.z1) {
              // Leave by the face it is nearest.
              const l = pr.x - b.x0;
              const rr = b.x1 - pr.x;
              const t = pr.z - b.z0;
              const bt = b.z1 - pr.z;
              const m = Math.min(l, rr, t, bt);
              if (m === l) nx = -1;
              else if (m === rr) nx = 1;
              else if (m === t) nz = -1;
              else nz = 1;
              break;
            }
          }
        }
        if (nx !== 0 || nz !== 0) {
          if (pr.team === 'player' && pr.bounce > 0) {
            pr.bounce--;
            if (nx !== 0) pr.vx = Math.abs(pr.vx) * nx;
            if (nz !== 0) pr.vz = Math.abs(pr.vz) * nz;
            pr.x = pr.px;
            pr.z = pr.pz;
            if (pr.accelerate) {
              pr.vx *= 1.2;
              pr.vz *= 1.2;
              pr.damage *= 1.15;
            }
            pr.range = Math.max(pr.range, 5);
            host.events.push({ type: 'bounce', x: pr.x, z: pr.z });
          } else {
            this.endShot(host, pr, true);
            continue;
          }
        }
      } else if (pr.x < -hw - 2 || pr.x > hw + 2 || pr.z < -hd - 2 || pr.z > hd + 2) {
        this.endShot(host, pr, true);
        continue;
      }
      if (pr.range <= 0) this.endShot(host, pr, false);
    }

    // Telegraphs; live beams hurt while they last.
    for (const t of this.telegraphs) {
      if (!t.alive) continue;
      t.t += DT;
      if (t.active && this.segmentHitsPlayer(host, t.x, t.z, t.x + t.dx * t.length, t.z + t.dz * t.length, t.width / 2)) {
        this.hurtPlayer(host, 1, t.x + t.dx * t.length * 0.5, t.z + t.dz * t.length * 0.5, this.byId(t.owner)?.kind ?? '');
      }
      if (t.t > t.time + 0.05) t.alive = false;
    }

    // Zones: slow and burn what is in them; Conduct electrifies goo.
    const burning = this.quirk('burningZones');
    for (const zn of this.zones) {
      if (!zn.alive) continue;
      zn.t += DT;
      zn.charged = Math.max(0, zn.charged - DT);
      if (zn.t >= zn.time) {
        zn.alive = false;
        continue;
      }
      const half = zn.width / 2;
      if (zn.kind === 'enemyWeb') {
        if (segDist(p.x, p.z, zn.x0, zn.z0, zn.x1, zn.z1) <= half + feel.PLAYER_RADIUS * 0.5 && p.dodgeT <= 0) {
          p.slow = Math.max(p.slow, zn.slow);
          p.slowT = Math.max(p.slowT, 0.25);
        }
        continue;
      }
      let dps = zn.dps;
      if (zn.kind === 'goo' && zn.charged > 0) dps += CONDUCT_DPS;
      if (burning > 0) dps += 8 * burning;
      for (const e of this.enemies) {
        if (!this.hittable(e) || e.dummy) continue;
        if (segDist(e.x, e.z, zn.x0, zn.z0, zn.x1, zn.z1) > half + e.radius) continue;
        if (zn.slow > 0) this.slowEnemy(e, zn.slow, 0.3);
        if (dps > 0) {
          // Damage in quarter-second pulses, so numbers read and sounds do not buzz.
          const pulse = Math.floor(zn.t * 4) !== Math.floor((zn.t - DT) * 4);
          if (pulse) {
            if (zn.kind === 'shock') this.shockAt(host, e.x, e.z);
            this.damageEnemy(host, e, dps / 4, 0, e.x, e.z, 'proc');
          }
        }
      }
    }
  }

  private reflectAfter(): number | null {
    for (const c of this.compiled.components) if (c.kind === 'reflectStill') return c.p.after;
    return null;
  }

  private endShot(host: CombatHost, pr: Projectile, wall: boolean): void {
    host.events.push({ type: 'projEnd', x: pr.x, z: pr.z, team: pr.team, wall });
    // Glass Idol: a player shot that runs out shatters into shards (not shards themselves).
    if (pr.team === 'player' && this.compiled.relic === 'idol' && pr.gen < MAX_GEN) {
      const sp = Math.sqrt(pr.vx * pr.vx + pr.vz * pr.vz) || 1;
      const ux = -pr.vx / sp;
      const uz = -pr.vz / sp;
      const bx = wall ? pr.px : pr.x;
      const bz = wall ? pr.pz : pr.z;
      this.killProjectile(pr);
      for (let i = -1; i <= 1; i++) {
        const a = i * 0.7;
        const ca = 1 - (a * a) / 2;
        const sa = a - (a * a * a) / 6;
        this.spawnPlayerShot(host, PROJ_LOOK.shard, bx, bz, ux * ca - uz * sa, ux * sa + uz * ca, 14, 0.11, Math.max(1, pr.damage * 0.4), 4, pr.gen + 1);
      }
      return;
    }
    if (pr.team === 'enemy' && pr.webs) this.addZone('enemyWeb', pr.x, pr.z, pr.x, pr.z, 2.0, 3, 0.45, 0);
    this.killProjectile(pr);
  }
}

/** Distance from (px, pz) to the segment (x0, z0)-(x1, z1). */
export function segDist(px: number, pz: number, x0: number, z0: number, x1: number, z1: number): number {
  const vx = x1 - x0;
  const vz = z1 - z0;
  const l2 = vx * vx + vz * vz;
  let t = l2 > 1e-9 ? ((px - x0) * vx + (pz - z0) * vz) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const dx = px - (x0 + vx * t);
  const dz = pz - (z0 + vz * t);
  return Math.sqrt(dx * dx + dz * dz);
}
