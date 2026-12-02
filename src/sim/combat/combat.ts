/**
 * The fight: enemies and their attack archetypes, projectiles, telegraphs, the player's weapon
 * frame (when it attacks and how), damage, knockback, stagger and hit-stop.
 *
 * Owned by the Sim and stepped once per tick. Hot paths allocate nothing: projectiles and telegraphs
 * live in fixed pools.
 */
import { FRAMES, type FrameDef } from '../../content/frames';
import { MONSTERS, type MonsterDef } from '../../content/monsters';
import { DT, feel } from '../constants';
import { datan2, wrapAngle } from '../math';
import { isStill, type Player } from '../player';
import { collideCircle, type Room } from '../room';
import type { InputFrame, SimEvent } from '../types';
import { resolveFeel, type FeelDelta } from './feel';
import { NEUTRAL_FEEL, PROJ_LOOK, type Enemy, type FeelProfile, type Projectile, type Team, type Telegraph } from './types';

export const MAX_PROJECTILES = 320;
export const MAX_TELEGRAPHS = 48;
const HIT_MEMORY = 8;
/** Dead enemies stay listed this long so their death plays out, s. */
const CORPSE_TIME = 0.8;

function makeProjectile(): Projectile {
  return {
    alive: false,
    team: 'player',
    look: 0,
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
  };
}

function makeTelegraph(): Telegraph {
  return { alive: false, shape: 'line', x: 0, z: 0, dx: 0, dz: 1, length: 1, width: 1, time: 1, t: 0, owner: -1 };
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

export interface CombatHost {
  room: Room;
  player: Player;
  events: SimEvent[];
}

export class Combat {
  readonly enemies: Enemy[] = [];
  readonly projectiles: Projectile[] = [];
  readonly telegraphs: Telegraph[] = [];
  /** Feel profiles hits refer to by index. 0 is the resolved loadout profile. */
  readonly feels: FeelProfile[] = [{ ...NEUTRAL_FEEL }];
  frame: FrameDef = FRAMES.longbow;
  readonly attack: AttackState = { cd: 0, charge: 0, recover: 0, side: 0, slamX: 0, slamZ: 0, slamValid: false, target: -1 };
  /** Ticks of hit-stop left. */
  hitStop = 0;
  /** Live projectile count. */
  liveProjectiles = 0;
  private nextId = 1;
  private seed = 1;

  constructor() {
    for (let i = 0; i < MAX_PROJECTILES; i++) this.projectiles.push(makeProjectile());
    for (let i = 0; i < MAX_TELEGRAPHS; i++) this.telegraphs.push(makeTelegraph());
    this.setFrame('longbow');
  }

  /** Feel contributions of everything socketed (trophies, quirks), in socket order. */
  private deltas: FeelDelta[] = [];

  setFrame(id: string): void {
    const f = FRAMES[id];
    if (!f) throw new Error(`unknown frame '${id}'`);
    this.frame = f;
    this.feels[0] = resolveFeel(f.feel, this.deltas);
    this.attack.cd = 0;
    this.attack.charge = 0;
    this.attack.recover = 0;
  }

  /** Replace the socketed feel contributions and re-resolve the loadout profile. */
  setFeelDeltas(deltas: readonly FeelDelta[]): void {
    this.deltas = [...deltas];
    this.feels[0] = resolveFeel(this.frame.feel, this.deltas);
  }

  /** The resolved loadout feel (hits from the frame use it). */
  get loadoutFeel(): FeelProfile {
    return this.feels[0];
  }

  spawnEnemy(kind: string, x: number, z: number): Enemy {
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
    };
    this.enemies.push(e);
    return e;
  }

  /** Enemies still fighting (not dummies, not dead). */
  hostilesAlive(): number {
    let n = 0;
    for (const e of this.enemies) if (e.alive && !e.dummy) n++;
    return n;
  }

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

  nearestEnemy(x: number, z: number, range: number): Enemy | null {
    let best: Enemy | null = null;
    let bd = range * range;
    for (const e of this.enemies) {
      if (!e.alive) continue;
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
      if (!e.alive) continue;
      const dx = e.x - x;
      const dz = e.z - z;
      const d = dx * dx + dz * dz;
      if (d > r2) continue;
      let n = 0;
      for (const o of this.enemies) {
        if (!o.alive) continue;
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

  spawnProjectile(team: Team, look: number, x: number, z: number, dx: number, dz: number, speed: number, radius: number, damage: number, range: number, feelIdx: number, gen = 0): Projectile | null {
    let p: Projectile | null = null;
    for (const q of this.projectiles) {
      if (!q.alive) {
        p = q;
        break;
      }
    }
    if (!p) return null;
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
    p.feel = feelIdx;
    this.liveProjectiles++;
    return p;
  }

  private killProjectile(p: Projectile): void {
    if (!p.alive) return;
    p.alive = false;
    this.liveProjectiles--;
  }

  private addTelegraph(owner: number, shape: 'line' | 'circle', x: number, z: number, dx: number, dz: number, length: number, width: number, time: number): void {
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
      return;
    }
  }

  private clearTelegraphs(owner: number): void {
    for (const t of this.telegraphs) if (t.alive && t.owner === owner) t.alive = false;
  }

  // ---------------------------------------------------------------------------------------------
  // Damage

  damageEnemy(host: CombatHost, e: Enemy, amount: number, feelIdx: number, fromX: number, fromZ: number): void {
    if (!e.alive) return;
    const fp = this.feels[feelIdx] ?? this.feels[0];
    e.flash = 0.1;
    let killed = false;
    if (!e.dummy) {
      e.hp -= amount;
      // Knockback away from the source (negative pulls in).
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
      e.kx += dx * fp.knockback;
      e.kz += dz * fp.knockback;
      if (fp.knockback >= feel.STAGGER_KNOCKBACK && e.state === 'windup') {
        e.state = 'recover';
        e.t = 0.45;
        e.cd = MONSTERS[e.kind].cooldown * 0.5;
        this.clearTelegraphs(e.id);
        host.events.push({ type: 'stagger', enemy: e.id });
      }
      if (e.hp <= 0) {
        killed = true;
        e.alive = false;
        e.state = 'dead';
        e.deadT = 0;
        this.clearTelegraphs(e.id);
      }
    }
    this.addHitStop(fp.hitStopMs);
    host.events.push({ type: 'hit', x: e.x, z: e.z, enemy: e.id, amount, feel: feelIdx, killed, dummy: e.dummy });
    if (killed) host.events.push({ type: 'kill', x: e.x, z: e.z, enemy: e.id, kind: e.kind });
  }

  hurtPlayer(host: CombatHost, amount: number, fromX: number, fromZ: number): boolean {
    const p = host.player;
    if (p.iframes > 0 || p.downT > 0 || p.hp <= 0) return false;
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
    host.events.push({ type: 'hurt', x: p.x, z: p.z, hp: p.hp });
    if (p.hp <= 0) {
      p.downT = feel.RESPAWN_TIME;
      p.vx = p.vz = 0;
      host.events.push({ type: 'down', x: p.x, z: p.z });
    }
    return true;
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
        const ux = dx / d;
        const uz = dz / d;
        const sx = p.x + ux * 0.5;
        const sz = p.z + uz * 0.5;
        this.spawnProjectile('player', PROJ_LOOK.arrow, sx, sz, ux, uz, f.projectile.speed, f.projectile.radius, f.damage, f.projectile.range, 0);
        a.cd = f.interval / cadence;
        host.events.push({ type: 'shoot', x: sx, z: sz, dx: ux, dz: uz, frame: f.id });
      }
      return yaw;
    }

    if (f.rule === 'moving' && f.melee) {
      const m = f.melee;
      const t = this.nearestEnemy(p.x, p.z, m.reach + 0.6);
      if (!t) return null;
      a.target = t.id;
      if (still || a.cd > 0) return null;
      const dx = t.x - p.x;
      const dz = t.z - p.z;
      const d = Math.sqrt(dx * dx + dz * dz) || 1;
      if (d > m.reach + t.radius) return null;
      const ux = dx / d;
      const uz = dz / d;
      const yaw = datan2(ux, uz);
      for (const e of this.enemies) {
        if (!e.alive) continue;
        const ex = e.x - p.x;
        const ez = e.z - p.z;
        const ed = Math.sqrt(ex * ex + ez * ez);
        if (ed > m.reach + e.radius) continue;
        if (ed > 0.4 && Math.abs(wrapAngle(datan2(ex, ez) - yaw)) > m.halfArc) continue;
        this.damageEnemy(host, e, f.damage, 0, p.x, p.z);
      }
      a.side ^= 1;
      a.cd = f.interval / cadence;
      host.events.push({ type: 'strike', x: p.x, z: p.z, dx: ux, dz: uz, reach: m.reach, halfArc: m.halfArc, side: a.side });
      return null;
    }

    if (f.rule === 'charge' && f.slam) {
      const s = f.slam;
      if (!still) {
        a.charge = 0;
        return null;
      }
      if (a.recover > 0) return null;
      a.charge = Math.min(s.charge / cadence, a.charge + DT);
      const t = this.densestEnemy(p.x, p.z, s.reach + s.radius, s.radius);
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
        const r2 = s.radius * s.radius;
        for (const e of this.enemies) {
          if (!e.alive) continue;
          const ex = e.x - a.slamX;
          const ez = e.z - a.slamZ;
          const rr = s.radius + e.radius * 0.5;
          if (ex * ex + ez * ez > Math.max(r2, rr * rr)) continue;
          this.damageEnemy(host, e, f.damage, 0, a.slamX, a.slamZ);
        }
        host.events.push({ type: 'slam', x: a.slamX, z: a.slamZ, radius: s.radius });
        a.charge = 0;
        a.recover = s.recover;
      }
      return yaw;
    }
    return null;
  }

  // ---------------------------------------------------------------------------------------------
  // Enemies

  stepEnemies(host: CombatHost): void {
    const p = host.player;
    const room = host.room;
    const decay = 1 / (1 + feel.KNOCK_DECAY * DT);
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
      const def = MONSTERS[e.kind];
      e.cd = Math.max(0, e.cd - DT);
      const dx = p.x - e.x;
      const dz = p.z - e.z;
      const dist = Math.sqrt(dx * dx + dz * dz) || 1e-6;
      const playerUp = p.downT <= 0 && p.hp > 0;
      let wantVx = 0;
      let wantVz = 0;
      switch (e.state) {
        case 'idle':
        case 'move':
          if (def.archetype === 'lunger') {
            if (playerUp && dist < def.reach && e.cd <= 0) this.beginWindup(host, e, def, dx / dist, dz / dist);
            else if (playerUp && dist > 0.9) {
              wantVx = (dx / dist) * def.speed;
              wantVz = (dz / dist) * def.speed;
            }
          } else if (def.archetype === 'spitter') {
            const [near, far] = def.keepAway ?? [4, 7];
            if (playerUp && e.cd <= 0 && dist < def.reach) this.beginWindup(host, e, def, dx / dist, dz / dist);
            else if (dist < near) {
              wantVx = (-dx / dist) * def.speed;
              wantVz = (-dz / dist) * def.speed;
            } else if (dist > far) {
              wantVx = (dx / dist) * def.speed;
              wantVz = (dz / dist) * def.speed;
            } else {
              // Strafe, switching sides every few seconds.
              const side = Math.floor((this.tickTime + e.seed) / 2.5) % 2 === 0 ? 1 : -1;
              wantVx = (-dz / dist) * def.speed * 0.6 * side;
              wantVz = (dx / dist) * def.speed * 0.6 * side;
            }
          }
          break;
        case 'windup':
          e.t -= DT;
          if (e.t <= 0) {
            this.clearTelegraphs(e.id);
            e.state = 'attack';
            e.t = def.attackTime;
            host.events.push({ type: 'enemyAttack', enemy: e.id, kind: e.kind, x: e.x, z: e.z });
            if (def.archetype === 'spitter') {
              const pr = this.spawnProjectile('enemy', PROJ_LOOK.spit, e.x + e.ax * 0.5, e.z + e.az * 0.5, e.ax, e.az, def.attackSpeed, 0.22, def.damage, 16, 0);
              if (pr) pr.feel = 0;
            }
          }
          break;
        case 'attack':
          e.t -= DT;
          if (def.archetype === 'lunger') {
            wantVx = e.ax * def.attackSpeed;
            wantVz = e.az * def.attackSpeed;
            if (playerUp && dist < e.radius + feel.PLAYER_RADIUS + 0.05) this.hurtPlayer(host, def.damage, e.x, e.z);
          }
          if (e.t <= 0) {
            e.state = 'recover';
            e.t = def.recover;
          }
          break;
        case 'recover':
          e.t -= DT;
          if (e.t <= 0) {
            e.state = 'move';
            e.cd = def.cooldown;
          }
          break;
        default:
          break;
      }
      // Velocity: lunges are instant, walking eases in.
      if (e.state === 'attack') {
        e.vx = wantVx;
        e.vz = wantVz;
      } else {
        const k = Math.min(1, DT * 8);
        e.vx += (wantVx - e.vx) * k;
        e.vz += (wantVz - e.vz) * k;
      }
      e.kx *= decay;
      e.kz *= decay;
      const nx = e.x + (e.vx + e.kx) * DT;
      const nz = e.z + (e.vz + e.kz) * DT;
      collideCircle(room, nx, nz, e.radius, _pos);
      e.x = _pos.x;
      e.z = _pos.z;
      // Face the player while winding up, the way of travel otherwise.
      let yaw: number | null = null;
      if (e.state === 'windup' || e.state === 'attack') yaw = datan2(e.ax, e.az);
      else if (e.vx * e.vx + e.vz * e.vz > 0.04) yaw = datan2(e.vx, e.vz);
      else if (playerUp) yaw = datan2(dx, dz);
      if (yaw !== null) e.facing = wrapAngle(e.facing + wrapAngle(yaw - e.facing) * Math.min(1, DT * 10));
    }
    // Enemies do not stack: push overlapping pairs apart.
    const list = this.enemies;
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (!a.alive) continue;
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        if (!b.alive) continue;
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
    // Drop corpses whose death has played out.
    for (let i = list.length - 1; i >= 0; i--) if (!list[i].alive && list[i].deadT > CORPSE_TIME) list.splice(i, 1);
    this.tickTime += DT;
  }

  /** Seconds of fight time (for strafing rhythm). */
  private tickTime = 0;

  private beginWindup(host: CombatHost, e: Enemy, def: MonsterDef, ux: number, uz: number): void {
    e.state = 'windup';
    e.t = def.windup;
    e.ax = ux;
    e.az = uz;
    e.ox = e.x;
    e.oz = e.z;
    if (def.archetype === 'lunger') {
      const len = def.attackSpeed * def.attackTime + e.radius;
      this.addTelegraph(e.id, 'line', e.x, e.z, ux, uz, len, e.radius * 2 + 0.2, def.windup);
    } else {
      this.addTelegraph(e.id, 'line', e.x, e.z, ux, uz, 9, 0.32, def.windup);
    }
    host.events.push({ type: 'telegraph', enemy: e.id, kind: e.kind });
  }

  // ---------------------------------------------------------------------------------------------
  // Projectiles and telegraphs

  stepProjectiles(host: CombatHost): void {
    const p = host.player;
    const room = host.room;
    const hw = room.width / 2;
    const hd = room.depth / 2;
    for (const pr of this.projectiles) {
      if (!pr.alive) continue;
      pr.px = pr.x;
      pr.pz = pr.z;
      pr.x += pr.vx * DT;
      pr.z += pr.vz * DT;
      pr.range -= Math.sqrt(pr.vx * pr.vx + pr.vz * pr.vz) * DT;
      if (pr.team === 'player') {
        for (const e of this.enemies) {
          if (!e.alive) continue;
          let seen = false;
          for (let k = 0; k < pr.hitCount && k < HIT_MEMORY; k++) if (pr.hit[k] === e.id) seen = true;
          if (seen) continue;
          const dx = e.x - pr.x;
          const dz = e.z - pr.z;
          const r = e.radius + pr.radius;
          if (dx * dx + dz * dz > r * r) continue;
          pr.hit[pr.hitCount % HIT_MEMORY] = e.id;
          pr.hitCount++;
          this.damageEnemy(host, e, pr.damage, pr.feel, pr.px, pr.pz);
          if (pr.pierce > 0) {
            pr.pierce--;
          } else {
            host.events.push({ type: 'projEnd', x: pr.x, z: pr.z, team: pr.team, wall: false });
            this.killProjectile(pr);
            break;
          }
        }
        if (!pr.alive) continue;
      } else {
        const dx = p.x - pr.x;
        const dz = p.z - pr.z;
        const r = feel.PLAYER_RADIUS + pr.radius;
        if (dx * dx + dz * dz <= r * r && p.downT <= 0 && p.hp > 0) {
          if (p.iframes <= 0) {
            this.hurtPlayer(host, pr.damage, pr.px, pr.pz);
            host.events.push({ type: 'projEnd', x: pr.x, z: pr.z, team: pr.team, wall: false });
            this.killProjectile(pr);
            continue;
          }
        }
      }
      // Walls and solid props stop shots.
      let wall = pr.x < -hw || pr.x > hw || pr.z < -hd || pr.z > hd;
      if (!wall) {
        for (const b of room.solids) {
          if (pr.x > b.x0 && pr.x < b.x1 && pr.z > b.z0 && pr.z < b.z1) {
            wall = true;
            break;
          }
        }
      }
      if (wall || pr.range <= 0) {
        host.events.push({ type: 'projEnd', x: pr.x, z: pr.z, team: pr.team, wall });
        this.killProjectile(pr);
      }
    }
    for (const t of this.telegraphs) {
      if (!t.alive) continue;
      t.t += DT;
      if (t.t > t.time + 0.05) t.alive = false;
    }
  }
}

const _pos = { x: 0, z: 0 };
