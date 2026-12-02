/**
 * Enemy behaviour by archetype (src/content/monsters.ts). Each monster acts out its trick, and every
 * attack is telegraphed in the reserved colour for its full wind-up first.
 *
 * Enemies go after the nearest of the player and the player's decoys.
 */
import { MONSTERS, type MonsterDef } from '../../content/monsters';
import { DT, feel } from '../constants';
import { PI, datan2, dsin, wrapAngle } from '../math';
import { collideCircle, type Room } from '../room';
import type { Combat, CombatHost } from './combat';
import { PROJ_LOOK, type Enemy } from './types';

const _pos = { x: 0, z: 0 };
const _alt = { x: 0, z: 0 };

/** Reflect a straight path off the room walls: up to `bounces` segments totalling `length`. */
function bouncePath(room: Room, x: number, z: number, dx: number, dz: number, length: number, r: number, bounces: number, out: number[]): void {
  out.length = 0;
  const hw = room.width / 2 - r;
  const hd = room.depth / 2 - r;
  let left = length;
  for (let b = 0; b <= bounces && left > 0.01; b++) {
    let tx = Infinity;
    let tz = Infinity;
    if (dx > 1e-6) tx = (hw - x) / dx;
    else if (dx < -1e-6) tx = (-hw - x) / dx;
    if (dz > 1e-6) tz = (hd - z) / dz;
    else if (dz < -1e-6) tz = (-hd - z) / dz;
    const t = Math.min(tx, tz, left);
    out.push(x, z, dx, dz, t);
    x += dx * t;
    z += dz * t;
    left -= t;
    if (t === tx) dx = -dx;
    else if (t === tz) dz = -dz;
  }
}

const _path: number[] = [];

export function stepEnemy(c: Combat, h: CombatHost, e: Enemy, def: MonsterDef): void {
  if (def.archetype === 'boss') {
    stepBoss(c, h, e, def);
    return;
  }
  const room = h.room;
  const p = h.player;
  e.cd = Math.max(0, e.cd - DT);
  if (e.slowT > 0) {
    e.slowT -= DT;
    if (e.slowT <= 0) e.slow = 0;
  }
  if (e.tetherT > 0) e.tetherT = Math.max(0, e.tetherT - DT);
  // Target: the player, or a decoy if one is nearer.
  let tx = p.x;
  let tz = p.z;
  let targetUp = p.downT <= 0 && p.hp > 0;
  let bd = (p.x - e.x) * (p.x - e.x) + (p.z - e.z) * (p.z - e.z);
  for (const d of c.decoys) {
    if (!d.alive) continue;
    const dd = (d.x - e.x) * (d.x - e.x) + (d.z - e.z) * (d.z - e.z);
    if (dd < bd) {
      bd = dd;
      tx = d.x;
      tz = d.z;
      targetUp = true;
    }
  }
  const dx = tx - e.x;
  const dz = tz - e.z;
  const dist = Math.sqrt(dx * dx + dz * dz) || 1e-6;
  const ux = dx / dist;
  const uz = dz / dist;
  const speed = def.speed * (1 - e.slow);
  let wantVx = 0;
  let wantVz = 0;
  let instant = false;

  switch (e.state) {
    case 'idle':
    case 'move': {
      const ready = targetUp && e.cd <= 0;
      switch (def.archetype) {
        case 'lunger':
          if (ready && dist < def.reach) beginLunge(c, h, e, def, ux, uz);
          else if (targetUp && dist > 0.9) {
            wantVx = ux * speed;
            wantVz = uz * speed;
          }
          break;
        case 'charger':
          if (ready && dist < def.reach) beginCharge(c, h, e, def, ux, uz);
          else if (targetUp && dist > 1.2) {
            wantVx = ux * speed;
            wantVz = uz * speed;
          }
          break;
        case 'bomber': {
          if (ready && dist < def.reach * 0.9) {
            e.state = 'windup';
            e.t = def.windup;
            c.addTelegraph(e.id, 'circle', e.x, e.z, 0, 0, def.reach, def.reach, def.windup);
            h.events.push({ type: 'telegraph', enemy: e.id, kind: e.kind });
          } else if (targetUp) {
            // Hops: speed pulses with a little rhythm of its own.
            const hop = Math.abs(dsin((c.time * 3.2 + e.seed) * PI));
            wantVx = ux * speed * (0.3 + 1.4 * hop);
            wantVz = uz * speed * (0.3 + 1.4 * hop);
          }
          break;
        }
        case 'spitter':
        case 'phaser':
        case 'zapper': {
          const [near, far] = def.keepAway ?? [4, 7];
          if (def.archetype === 'phaser') e.phased = e.cd > 0.35;
          if (ready && dist < def.reach && !e.phased) {
            if (def.archetype === 'zapper' && tryFence(c, h, e, def)) break;
            e.state = 'windup';
            e.t = def.windup;
            e.ax = ux;
            e.az = uz;
            e.ox = e.x;
            e.oz = e.z;
            const len = def.archetype === 'zapper' ? def.reach : 9;
            c.addTelegraph(e.id, 'line', e.x, e.z, ux, uz, len, def.archetype === 'zapper' ? 0.55 : 0.32, def.windup);
            h.events.push({ type: 'telegraph', enemy: e.id, kind: e.kind });
          } else if (dist < near) {
            wantVx = -ux * speed;
            wantVz = -uz * speed;
          } else if (dist > far) {
            wantVx = ux * speed;
            wantVz = uz * speed;
          } else {
            const side = Math.floor((c.time + e.seed) / 2.5) % 2 === 0 ? 1 : -1;
            wantVx = -uz * speed * 0.6 * side;
            wantVz = ux * speed * 0.6 * side;
          }
          break;
        }
        default:
          break;
      }
      break;
    }
    case 'windup':
      e.t -= DT;
      if (e.t <= 0) {
        // A charge keeps its path up as lanes while it runs; every other warning goes.
        if (def.archetype === 'charger') c.telegraphsToLanes(e.id, def.attackTime);
        else c.clearTelegraphs(e.id);
        e.state = 'attack';
        e.t = def.attackTime;
        h.events.push({ type: 'enemyAttack', enemy: e.id, kind: e.kind, x: e.x, z: e.z });
        if (def.archetype === 'spitter') {
          const pr = c.spawnEnemyShot(e.kind, PROJ_LOOK.spit, e.x + e.ax * 0.5, e.z + e.az * 0.5, e.ax, e.az, def.attackSpeed, 0.22, def.damage, 16);
          if (pr) pr.webs = true;
        } else if (def.archetype === 'phaser') {
          const pr = c.spawnEnemyShot(e.kind, PROJ_LOOK.orb, e.x + e.ax * 0.4, e.z + e.az * 0.4, e.ax, e.az, def.attackSpeed, 0.26, def.damage, 14);
          if (pr) pr.passWalls = true;
        } else if (def.archetype === 'zapper' && e.partner >= 0) {
          // The fence: the pair's initiator raises the beam between them.
          if (e.bounces === 1) startFenceBeam(c, e);
        } else if (def.archetype === 'zapper') {
          // A straight zap along the shown line, there and gone.
          const x1 = e.ox + e.ax * def.reach;
          const z1 = e.oz + e.az * def.reach;
          h.events.push({ type: 'zap', x0: e.x, z0: e.z, x1, z1 });
          if (c.segmentHitsPlayer(h, e.x, e.z, x1, z1, 0.3)) c.hurtPlayer(h, def.damage, e.x, e.z, e.kind);
          e.t = 0.15;
        } else if (def.archetype === 'bomber') {
          c.detonate(h, e, def);
        }
      }
      break;
    case 'attack':
      e.t -= DT;
      if (def.archetype === 'lunger') {
        wantVx = e.ax * def.attackSpeed;
        wantVz = e.az * def.attackSpeed;
        instant = true;
        if (targetUp) c.contactHurt(h, e, def);
      } else if (def.archetype === 'charger') {
        wantVx = e.ax * def.attackSpeed;
        wantVz = e.az * def.attackSpeed;
        instant = true;
        if (targetUp) c.contactHurt(h, e, def);
      }
      if (e.t <= 0) {
        if (e.partner >= 0) {
          c.clearTelegraphs(e.id);
          e.partner = -1;
        }
        if (def.archetype === 'charger') c.clearTelegraphs(e.id);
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

  if (instant) {
    e.vx = wantVx;
    e.vz = wantVz;
  } else {
    const k = Math.min(1, DT * 8);
    e.vx += (wantVx - e.vx) * k;
    e.vz += (wantVz - e.vz) * k;
  }
  const decay = 1 / (1 + feel.KNOCK_DECAY * DT);
  e.kx *= decay;
  e.kz *= decay;
  const nx = e.x + (e.vx + e.kx) * DT;
  const nz = e.z + (e.vz + e.kz) * DT;
  if (e.phased) {
    // Phased: through props, never out of the room.
    const hw = room.width / 2 - e.radius;
    const hd = room.depth / 2 - e.radius;
    e.x = Math.max(-hw, Math.min(hw, nx));
    e.z = Math.max(-hd, Math.min(hd, nz));
  } else {
    let hit = collideCircle(room, nx, nz, e.radius, _pos);
    // Blocked by a prop or a corner: try sliding round it (60° either way), keep whichever gets further.
    const want2 = e.vx * e.vx + e.vz * e.vz;
    if (hit && e.state !== 'attack' && want2 > 0.25) {
      const moved = (_pos.x - e.x) * (_pos.x - e.x) + (_pos.z - e.z) * (_pos.z - e.z);
      const full = want2 * DT * DT;
      if (moved < full * 0.25) {
        let bestX = _pos.x;
        let bestZ = _pos.z;
        let best = moved;
        for (const sgn of [1, -1]) {
          const c60 = 0.5;
          const s60 = 0.8660254037844386 * sgn;
          const rx = e.vx * c60 - e.vz * s60;
          const rz = e.vx * s60 + e.vz * c60;
          collideCircle(room, e.x + rx * DT, e.z + rz * DT, e.radius, _alt);
          const d = (_alt.x - e.x) * (_alt.x - e.x) + (_alt.z - e.z) * (_alt.z - e.z);
          if (d > best) {
            best = d;
            bestX = _alt.x;
            bestZ = _alt.z;
          }
        }
        _pos.x = bestX;
        _pos.z = bestZ;
        hit = true;
      }
    }
    if (hit && e.state === 'attack' && def.archetype === 'charger' && e.bounces > 0) {
      // Shellback: off the wall it goes, along the path it showed.
      e.bounces--;
      c.dropFirstLane(e.id);
      if (Math.abs(_pos.x - nx) > 1e-6) e.ax = -e.ax;
      if (Math.abs(_pos.z - nz) > 1e-6) e.az = -e.az;
      h.events.push({ type: 'bounce', x: _pos.x, z: _pos.z });
    }
    e.x = _pos.x;
    e.z = _pos.z;
  }
  let yaw: number | null = null;
  if (e.state === 'windup' || e.state === 'attack') yaw = def.archetype === 'bomber' ? null : datan2(e.ax, e.az);
  else if (e.vx * e.vx + e.vz * e.vz > 0.04) yaw = datan2(e.vx, e.vz);
  else if (targetUp) yaw = datan2(dx, dz);
  if (yaw !== null) e.facing = wrapAngle(e.facing + wrapAngle(yaw - e.facing) * Math.min(1, DT * 10));
}

function beginLunge(c: Combat, h: CombatHost, e: Enemy, def: MonsterDef, ux: number, uz: number): void {
  e.state = 'windup';
  e.t = def.windup;
  e.ax = ux;
  e.az = uz;
  e.ox = e.x;
  e.oz = e.z;
  const len = def.attackSpeed * def.attackTime + e.radius;
  c.addTelegraph(e.id, 'line', e.x, e.z, ux, uz, len, e.radius * 2 + 0.2, def.windup);
  h.events.push({ type: 'telegraph', enemy: e.id, kind: e.kind });
}

function beginCharge(c: Combat, h: CombatHost, e: Enemy, def: MonsterDef, ux: number, uz: number): void {
  e.state = 'windup';
  e.t = def.windup;
  e.ax = ux;
  e.az = uz;
  e.ox = e.x;
  e.oz = e.z;
  e.bounces = 2;
  bouncePath(h.room, e.x, e.z, ux, uz, def.attackSpeed * def.attackTime, e.radius, 2, _path);
  for (let i = 0; i < _path.length; i += 5) {
    c.addTelegraph(e.id, 'line', _path[i], _path[i + 1], _path[i + 2], _path[i + 3], _path[i + 4], e.radius * 2 + 0.1, def.windup, false, i / 5);
  }
  h.events.push({ type: 'telegraph', enemy: e.id, kind: e.kind });
}

/** Two Sparkeels near each other string a lightning fence between them. */
function tryFence(c: Combat, h: CombatHost, e: Enemy, def: MonsterDef): boolean {
  for (const o of c.enemies) {
    if (o === e || !o.alive || o.kind !== e.kind || o.state !== 'move' || o.partner >= 0) continue;
    const dx = o.x - e.x;
    const dz = o.z - e.z;
    const d = Math.sqrt(dx * dx + dz * dz);
    if (d < 2.5 || d > 7.5) continue;
    for (const pair of [e, o]) {
      pair.state = 'windup';
      pair.t = def.windup + 0.35;
      pair.cd = def.cooldown;
    }
    e.partner = o.id;
    o.partner = e.id;
    // The initiator owns the fence's telegraph and beam.
    e.bounces = 1;
    o.bounces = 0;
    e.ax = dx / d;
    e.az = dz / d;
    e.ox = e.x;
    e.oz = e.z;
    o.ax = -e.ax;
    o.az = -e.az;
    c.addTelegraph(e.id, 'line', e.x, e.z, e.ax, e.az, d, 0.45, def.windup + 0.35);
    h.events.push({ type: 'telegraph', enemy: e.id, kind: e.kind });
    return true;
  }
  return false;
}

/** The fence beam: called when a fenced pair's wind-up ends; it hurts while it lasts. */
export function startFenceBeam(c: Combat, e: Enemy): void {
  const o = c.byId(e.partner);
  if (!o) return;
  const dx = o.x - e.x;
  const dz = o.z - e.z;
  const d = Math.sqrt(dx * dx + dz * dz) || 1;
  c.addTelegraph(e.id, 'line', e.x, e.z, dx / d, dz / d, d, 0.4, MONSTERS[e.kind].attackTime, true);
}

// -------------------------------------------------------------------------------------------------
// The Spore Queen

const BOSS_CYCLE = ['volley', 'sacs', 'slam', 'volley', 'summon'] as const;
type BossMove = (typeof BOSS_CYCLE)[number];

/** Seeded per-boss jitter from its tick count (no Math.random in the sim). */
function jitter(e: Enemy, i: number): number {
  let h = (Math.imul(e.seed + 1, 2654435761) ^ Math.imul(i + 7, 40503) ^ Math.imul(e.pattern + 3, 9973)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0;
  return ((h >>> 8) % 1000) / 1000 - 0.5;
}

/**
 * The cycle: a spore volley (circles on and around you that burst and leave slowing spores), sac shots
 * (a ring of orbs), a cap slam (a big circle around her; she does it only when you are close, else
 * another volley), and summoning Glooplings (while fewer than four are about). Below half health she
 * winds up faster and the volleys grow.
 */
function stepBoss(c: Combat, h: CombatHost, e: Enemy, def: MonsterDef): void {
  const p = h.player;
  const enraged = e.hp < e.maxHp * 0.5;
  const pace = enraged ? 0.75 : 1;
  const dx = p.x - e.x;
  const dz = p.z - e.z;
  const dist = Math.sqrt(dx * dx + dz * dz) || 1e-6;
  e.facing = wrapAngle(e.facing + wrapAngle(datan2(dx, dz) - e.facing) * Math.min(1, DT * 2));
  e.cd = Math.max(0, e.cd - DT);
  const playerUp = p.downT <= 0 && p.hp > 0;
  const move = BOSS_CYCLE[e.pattern % BOSS_CYCLE.length] as BossMove;

  switch (e.state) {
    case 'idle':
    case 'move': {
      // Drift slowly to keep the middle of the room.
      const tz = Math.min(h.room.depth / 2 - 6, Math.max(-h.room.depth / 2 + 3, p.z - 5));
      const tx = p.x * 0.3;
      const mx = tx - e.x;
      const mz = tz - e.z;
      const ml = Math.sqrt(mx * mx + mz * mz);
      if (ml > 0.3) {
        e.x += (mx / ml) * def.speed * DT;
        e.z += (mz / ml) * def.speed * DT;
      }
      if (e.cd > 0 || !playerUp) break;
      e.state = 'windup';
      let m = move;
      if (m === 'slam' && dist > def.reach + 1.5) m = 'volley';
      if (m === 'summon' && c.enemies.filter((o) => o.alive && o.kind === 'gloopling').length >= 4) m = 'sacs';
      e.ax = m === 'volley' ? 0 : m === 'sacs' ? 1 : m === 'slam' ? 2 : 3;
      const wind = (m === 'slam' ? 1.2 : m === 'summon' ? 0.7 : m === 'sacs' ? 0.6 : def.windup) * pace;
      e.t = wind;
      if (m === 'volley') {
        const n = enraged ? 5 : 3;
        for (let i = 0; i < n; i++) {
          const ox = i === 0 ? 0 : jitter(e, i) * 5;
          const oz = i === 0 ? 0 : jitter(e, i + 11) * 5;
          const x = Math.max(-h.room.width / 2 + 1, Math.min(h.room.width / 2 - 1, p.x + ox));
          const z = Math.max(-h.room.depth / 2 + 1, Math.min(h.room.depth / 2 - 1, p.z + oz));
          c.addTelegraph(e.id, 'circle', x, z, 0, 0, 1.5, 1.5, wind);
        }
      } else if (m === 'sacs') {
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * 6.283185307179586 + e.pattern * 0.3;
          c.addTelegraph(e.id, 'line', e.x, e.z, dsin(a), dsin(a + 1.5707963267948966), 3.2, 0.3, wind);
        }
      } else if (m === 'slam') {
        c.addTelegraph(e.id, 'circle', e.x, e.z, 0, 0, def.reach, def.reach, wind);
      } else {
        for (let i = 0; i < 3; i++) {
          const a = (i / 3) * 6.283185307179586 + jitter(e, i) * 2;
          c.addTelegraph(e.id, 'circle', e.x + dsin(a) * 2.4, e.z + dsin(a + 1.5707963267948966) * 2.4, 0, 0, 0.6, 0.6, wind);
        }
      }
      h.events.push({ type: 'telegraph', enemy: e.id, kind: e.kind });
      break;
    }
    case 'windup':
      e.t -= DT;
      if (e.t > 0) break;
      // Act on the telegraphs she showed, then clear them.
      for (const t of c.telegraphs) {
        if (!t.alive || t.owner !== e.id) continue;
        if (e.ax === 0) {
          c.enemyBurst(h, t.x, t.z, t.length, def.damage, e.kind);
          c.addZone('enemyWeb', t.x, t.z, t.x, t.z, t.length * 2, 2.5, 0.35, 0);
        } else if (e.ax === 1) {
          c.spawnEnemyShot(e.kind, PROJ_LOOK.orb, e.x + t.dx * e.radius, e.z + t.dz * e.radius, t.dx, t.dz, def.attackSpeed, 0.3, def.damage, 14);
        } else if (e.ax === 2) {
          c.enemyBurst(h, t.x, t.z, t.length, def.damage, e.kind);
        } else {
          const g = c.spawnEnemy('gloopling', t.x, t.z, 1);
          g.spawnT = 0.4;
          g.cd = 1;
        }
      }
      c.clearTelegraphs(e.id);
      h.events.push({ type: 'enemyAttack', enemy: e.id, kind: e.kind, x: e.x, z: e.z });
      e.state = 'recover';
      e.t = def.recover * pace;
      e.pattern++;
      break;
    case 'recover':
      e.t -= DT;
      if (e.t <= 0) {
        e.state = 'move';
        e.cd = def.cooldown * pace;
      }
      break;
    default:
      break;
  }
  const decay = 1 / (1 + feel.KNOCK_DECAY * DT);
  e.kx *= decay * 0.5;
  e.kz *= decay * 0.5;
  collideCircle(h.room, e.x + e.kx * DT, e.z + e.kz * DT, e.radius, _pos);
  e.x = _pos.x;
  e.z = _pos.z;
}
