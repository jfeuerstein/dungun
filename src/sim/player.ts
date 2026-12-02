/**
 * The player controller: stick movement with acceleration, facing, and the flick dodge (a short dash
 * with invulnerability, a cooldown and a small input buffer).
 */
import { DT, feel } from './constants';
import { datan2, dcos, dsin, moveToward, wrapAngle } from './math';
import { collideCircle, type Room } from './room';
import type { InputFrame, SimEvent } from './types';

export interface Player {
  x: number;
  z: number;
  /** Position at the start of the last step, for render interpolation. */
  px: number;
  pz: number;
  vx: number;
  vz: number;
  /** Yaw, radians: 0 faces +z (toward the camera), PI/2 faces +x. */
  facing: number;
  pfacing: number;
  /** Seconds spent below STILL_SPEED (0 while moving). */
  stillTime: number;
  /** Seconds spent moving (0 while still). */
  moveTime: number;
  /** Remaining dash time, s (> 0 while dodging). */
  dodgeT: number;
  dodgeDx: number;
  dodgeDz: number;
  /** Time until the next dodge is allowed, s. */
  dodgeCd: number;
  /** Remaining invulnerability, s. */
  iframes: number;
  /** A dodge asked for during cooldown, still waiting (s left in the buffer). */
  dodgeBuffered: number;
  bufDx: number;
  bufDz: number;
  /** Movement speed multiplier from the loadout (weight). */
  speedMul: number;
  /** Knockback velocity (from being hit), decays. */
  kx: number;
  kz: number;
  /** Seconds left lying down after being knocked out (0 = up). */
  downT: number;
  hp: number;
  maxHp: number;
}

export function makePlayer(x: number, z: number): Player {
  return {
    x,
    z,
    px: x,
    pz: z,
    vx: 0,
    vz: 0,
    facing: Math.PI,
    pfacing: Math.PI,
    stillTime: 0,
    moveTime: 0,
    dodgeT: 0,
    dodgeDx: 0,
    dodgeDz: 1,
    dodgeCd: 0,
    iframes: 0,
    dodgeBuffered: 0,
    bufDx: 0,
    bufDz: 0,
    speedMul: 1,
    kx: 0,
    kz: 0,
    downT: 0,
    hp: 6,
    maxHp: 6,
  };
}

export function isStill(p: Player): boolean {
  return p.dodgeT <= 0 && p.vx * p.vx + p.vz * p.vz < feel.STILL_SPEED * feel.STILL_SPEED;
}

const _pos = { x: 0, z: 0 };

/** Desired facing set by combat this tick (aim at a target), or null to face travel. */
export function stepPlayer(p: Player, input: InputFrame, room: Room, aimYaw: number | null, events: SimEvent[]): void {
  p.px = p.x;
  p.pz = p.z;
  p.pfacing = p.facing;
  p.dodgeCd = Math.max(0, p.dodgeCd - DT);
  p.iframes = Math.max(0, p.iframes - DT);

  // Stick, with a dead zone and the magnitude rescaled past it.
  let sx = input.moveX;
  let sz = input.moveZ;
  let mag = Math.sqrt(sx * sx + sz * sz);
  if (mag > 1) {
    sx /= mag;
    sz /= mag;
    mag = 1;
  }
  const dz = feel.STICK_DEADZONE;
  if (mag < dz) {
    sx = 0;
    sz = 0;
    mag = 0;
  } else {
    const k = (mag - dz) / (1 - dz) / mag;
    sx *= k;
    sz *= k;
  }

  // Dodge: asked now, or buffered from slightly before the cooldown ended.
  if (input.dodge) {
    p.dodgeBuffered = feel.DODGE_BUFFER;
    p.bufDx = input.dodgeX;
    p.bufDz = input.dodgeZ;
  } else {
    p.dodgeBuffered = Math.max(0, p.dodgeBuffered - DT);
  }
  if (p.dodgeBuffered > 0 && p.dodgeT <= 0) {
    if (p.dodgeCd <= 0) {
      let ddx = p.bufDx;
      let ddz = p.bufDz;
      let dl = Math.sqrt(ddx * ddx + ddz * ddz);
      if (dl < 1e-6) {
        // No flick direction: dash along the stick, or the way you face.
        ddx = sx;
        ddz = sz;
        dl = Math.sqrt(ddx * ddx + ddz * ddz);
        if (dl < 1e-6) {
          ddx = dsin(p.facing);
          ddz = dcos(p.facing);
          dl = 1;
        }
      }
      p.dodgeDx = ddx / dl;
      p.dodgeDz = ddz / dl;
      p.dodgeT = feel.DODGE_TIME;
      p.dodgeCd = feel.DODGE_COOLDOWN;
      p.iframes = feel.DODGE_IFRAMES;
      p.dodgeBuffered = 0;
      events.push({ type: 'dodgeStart', x: p.x, z: p.z, dx: p.dodgeDx, dz: p.dodgeDz });
    } else if (input.dodge) {
      events.push({ type: 'dodgeDenied' });
    }
  }

  if (p.dodgeT > 0) {
    const v = feel.DODGE_DISTANCE / feel.DODGE_TIME;
    p.vx = p.dodgeDx * v;
    p.vz = p.dodgeDz * v;
    p.dodgeT -= DT;
    if (p.dodgeT <= 0) {
      p.dodgeT = 0;
      // Leave the dash at running speed, not dash speed.
      const top = feel.MOVE_SPEED * p.speedMul;
      p.vx = p.dodgeDx * top * mag;
      p.vz = p.dodgeDz * top * mag;
      events.push({ type: 'dodgeEnd', x: p.x, z: p.z });
    }
    p.facing = datan2(p.dodgeDx, p.dodgeDz);
  } else {
    const top = feel.MOVE_SPEED * p.speedMul;
    const tx = sx * top;
    const tz = sz * top;
    const accel = mag > 0 ? top / Math.max(1e-3, feel.MOVE_ACCEL_TIME) : top / Math.max(1e-3, feel.MOVE_DECEL_TIME);
    // Approach the target velocity along the straight line between them, at `accel`.
    const ex = tx - p.vx;
    const ez = tz - p.vz;
    const el = Math.sqrt(ex * ex + ez * ez);
    const stepV = accel * DT;
    if (el <= stepV) {
      p.vx = tx;
      p.vz = tz;
    } else {
      p.vx += (ex / el) * stepV;
      p.vz += (ez / el) * stepV;
    }
    // Face the aim target if combat set one, else the direction of travel.
    let want: number | null = aimYaw;
    if (want === null && mag > 0) want = datan2(sx, sz);
    if (want !== null) {
      const d = wrapAngle(want - p.facing);
      p.facing = wrapAngle(p.facing + moveToward(0, d, feel.TURN_RATE * DT));
    }
  }

  // Knockback rides on top of the controller's velocity and decays.
  const decay = 1 / (1 + feel.KNOCK_DECAY * DT);
  p.kx *= decay;
  p.kz *= decay;
  const nx = p.x + (p.vx + p.kx) * DT;
  const nz = p.z + (p.vz + p.kz) * DT;
  const hit = collideCircle(room, nx, nz, feel.PLAYER_RADIUS, _pos);
  if (hit && p.dodgeT > 0) events.push({ type: 'bump', x: _pos.x, z: _pos.z });
  // Velocity follows what actually happened, so sliding along a wall keeps its tangent speed.
  if (hit) {
    p.vx = (_pos.x - p.x) / DT - p.kx;
    p.vz = (_pos.z - p.z) / DT - p.kz;
  }
  p.x = _pos.x;
  p.z = _pos.z;

  if (isStill(p)) {
    p.stillTime += DT;
    p.moveTime = 0;
  } else {
    p.moveTime += DT;
    p.stillTime = 0;
  }
}
