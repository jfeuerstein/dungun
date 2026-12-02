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
        c.clearTelegraphs(e.id);
        e.state = 'attack';
        e.t = def.attackTime;
        h.events.push({ type: 'enemyAttack', enemy: e.id, kind: e.kind, x: e.x, z: e.z });
        if (def.archetype === 'spitter') {
          const pr = c.spawnEnemyShot(PROJ_LOOK.spit, e.x + e.ax * 0.5, e.z + e.az * 0.5, e.ax, e.az, def.attackSpeed, 0.22, def.damage, 16);
          if (pr) pr.webs = true;
        } else if (def.archetype === 'phaser') {
          const pr = c.spawnEnemyShot(PROJ_LOOK.orb, e.x + e.ax * 0.4, e.z + e.az * 0.4, e.ax, e.az, def.attackSpeed, 0.26, def.damage, 14);
          if (pr) pr.passWalls = true;
        } else if (def.archetype === 'zapper' && e.partner >= 0) {
          // The fence: the pair's initiator raises the beam between them.
          if (e.bounces === 1) startFenceBeam(c, e);
        } else if (def.archetype === 'zapper') {
          // A straight zap along the shown line, there and gone.
          const x1 = e.ox + e.ax * def.reach;
          const z1 = e.oz + e.az * def.reach;
          h.events.push({ type: 'zap', x0: e.x, z0: e.z, x1, z1 });
          if (c.segmentHitsPlayer(h, e.x, e.z, x1, z1, 0.3)) c.hurtPlayer(h, def.damage, e.x, e.z);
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
    const hit = collideCircle(room, nx, nz, e.radius, _pos);
    if (hit && e.state === 'attack' && def.archetype === 'charger' && e.bounces > 0) {
      // Shellback: off the wall it goes, along the path it showed.
      e.bounces--;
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
    c.addTelegraph(e.id, 'line', _path[i], _path[i + 1], _path[i + 2], _path[i + 3], _path[i + 4], e.radius * 2 + 0.1, def.windup);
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
