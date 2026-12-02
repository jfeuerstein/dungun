/**
 * The player controller: stick movement with acceleration, facing, and the flick dodge (a short move
 * with invulnerability, a cooldown and a small input buffer).
 *
 * Boot trophies change what a dodge is (`dodgeStyle`): a dash (default), a roll that bounces off walls
 * and enemies, an instant blink, or a web line that yanks you to the wall. They can also change how you
 * walk (`hopPeriod`: movement in hops, each landing a shockwave).
 */
import { DT, feel } from './constants';
import { datan2, dcos, dsin, moveToward, wrapAngle } from './math';
import { collideCircle, type Room } from './room';
import type { InputFrame, SimEvent } from './types';

export type DodgeStyle = 'dash' | 'roll' | 'blink' | 'yank';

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
  /** Remaining dodge time, s (> 0 while dodging). */
  dodgeT: number;
  dodgeDx: number;
  dodgeDz: number;
  /** Speed of the current dodge, m/s. */
  dodgeSpeed: number;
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

  // --- Set by the loadout (boots) ---
  dodgeStyle: DodgeStyle;
  /** Dodge distance multiplier (roll). */
  dodgeMul: number;
  /** Blink distance, m. */
  blinkDistance: number;
  /** Web-yank: how far the line reaches, and how fast it pulls, m and m/s. */
  yankReach: number;
  yankSpeed: number;
  /** Roll: wall and enemy bounces allowed per roll, and how many are left in this one. */
  rollBounces: number;
  bouncesLeft: number;
  /** Hop movement period, s (0 = walk normally). */
  hopPeriod: number;
  hopPhase: number;

  // --- Status ---
  /** Slowed (enemy webs): factor and time left. */
  slow: number;
  slowT: number;
  /** Phased out (Wisp armor): untouchable for this long, s. */
  phaseT: number;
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
    dodgeSpeed: 0,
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
    dodgeStyle: 'dash',
    dodgeMul: 1,
    blinkDistance: 3.6,
    yankReach: 7,
    yankSpeed: 26,
    rollBounces: 0,
    bouncesLeft: 0,
    hopPeriod: 0,
    hopPhase: 0,
    slow: 0,
    slowT: 0,
    phaseT: 0,
  };
}

export function isStill(p: Player): boolean {
  return p.dodgeT <= 0 && p.vx * p.vx + p.vz * p.vz < feel.STILL_SPEED * feel.STILL_SPEED;
}

const _pos = { x: 0, z: 0 };

/** Free distance along (dx, dz) from (x, z) before a wall or solid, up to `max`, in 0.2 m steps. */
export function freeDistance(room: Room, x: number, z: number, dx: number, dz: number, max: number, r: number): number {
  const stepLen = 0.2;
  let d = 0;
  while (d + stepLen <= max) {
    const nx = x + dx * (d + stepLen);
    const nz = z + dz * (d + stepLen);
    if (collideCircle(room, nx, nz, r, _pos)) break;
    d += stepLen;
  }
  return d;
}

/** One tick. `aimYaw`: the facing combat wants (aiming at a target), or null to face travel. */
export function stepPlayer(p: Player, input: InputFrame, room: Room, aimYaw: number | null, events: SimEvent[]): void {
  p.px = p.x;
  p.pz = p.z;
  p.pfacing = p.facing;
  p.dodgeCd = Math.max(0, p.dodgeCd - DT);
  p.iframes = Math.max(0, p.iframes - DT);
  p.phaseT = Math.max(0, p.phaseT - DT);
  if (p.slowT > 0) {
    p.slowT -= DT;
    if (p.slowT <= 0) p.slow = 0;
  }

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
    mag = Math.sqrt(sx * sx + sz * sz);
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
    if (p.dodgeCd <= 0) startDodge(p, sx, sz, room, events);
    else if (input.dodge) events.push({ type: 'dodgeDenied' });
  }

  const top = feel.MOVE_SPEED * p.speedMul * (1 - p.slow);
  if (p.dodgeT > 0) {
    p.vx = p.dodgeDx * p.dodgeSpeed;
    p.vz = p.dodgeDz * p.dodgeSpeed;
    p.dodgeT -= DT;
    if (p.dodgeT <= 0) {
      p.dodgeT = 0;
      // Leave the dodge at running speed, not dodge speed.
      p.vx = p.dodgeDx * top * mag;
      p.vz = p.dodgeDz * top * mag;
      events.push({ type: 'dodgeEnd', x: p.x, z: p.z });
    }
    p.facing = datan2(p.dodgeDx, p.dodgeDz);
  } else {
    // Hops: speed rises and falls through each hop; each landing is an event.
    let hopK = 1;
    if (p.hopPeriod > 0 && mag > 0) {
      const before = p.hopPhase;
      p.hopPhase += DT / p.hopPeriod;
      if (Math.floor(p.hopPhase) > Math.floor(before)) events.push({ type: 'hopLand', x: p.x, z: p.z });
      const f = p.hopPhase - Math.floor(p.hopPhase);
      hopK = 0.35 + 1.25 * (f < 0.5 ? f * 2 : (1 - f) * 2);
    } else if (p.hopPeriod > 0) {
      p.hopPhase = 0;
    }
    const tx = sx * top * hopK;
    const tz = sz * top * hopK;
    const accel = mag > 0 ? top / Math.max(1e-3, feel.MOVE_ACCEL_TIME) : top / Math.max(1e-3, feel.MOVE_DECEL_TIME);
    // Approach the target velocity along the straight line between them, at `accel`.
    const ex = tx - p.vx;
    const ez = tz - p.vz;
    const el = Math.sqrt(ex * ex + ez * ez);
    const stepV = accel * (p.hopPeriod > 0 ? 2.5 : 1) * DT;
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
  if (hit && p.dodgeT > 0) {
    if (p.dodgeStyle === 'roll' && p.bouncesLeft > 0) {
      // A roll bounces off what it hits: reflect the direction along the push-out.
      p.bouncesLeft--;
      let wx = _pos.x - nx;
      let wz = _pos.z - nz;
      const wl = Math.sqrt(wx * wx + wz * wz) || 1;
      wx /= wl;
      wz /= wl;
      const dot = p.dodgeDx * wx + p.dodgeDz * wz;
      p.dodgeDx -= 2 * dot * wx;
      p.dodgeDz -= 2 * dot * wz;
      events.push({ type: 'bounce', x: _pos.x, z: _pos.z });
    } else if (p.dodgeStyle === 'yank') {
      // The line reached the wall: the pull ends here.
      p.dodgeT = Math.min(p.dodgeT, DT);
    }
    events.push({ type: 'bump', x: _pos.x, z: _pos.z });
  }
  // Velocity follows what actually happened, so sliding along a wall keeps its tangent speed.
  if (hit && p.dodgeT <= 0) {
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

function startDodge(p: Player, sx: number, sz: number, room: Room, events: SimEvent[]): void {
  let ddx = p.bufDx;
  let ddz = p.bufDz;
  let dl = Math.sqrt(ddx * ddx + ddz * ddz);
  if (dl < 1e-6) {
    // No flick direction: along the stick, or the way you face.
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
  p.dodgeCd = feel.DODGE_COOLDOWN;
  p.iframes = Math.max(p.iframes, feel.DODGE_IFRAMES);
  p.dodgeBuffered = 0;
  const x0 = p.x;
  const z0 = p.z;
  events.push({ type: 'dodgeStart', x: p.x, z: p.z, dx: p.dodgeDx, dz: p.dodgeDz });
  switch (p.dodgeStyle) {
    case 'blink': {
      // Instant: through enemies and props, never through the walls.
      const tx = p.x + p.dodgeDx * p.blinkDistance;
      const tz = p.z + p.dodgeDz * p.blinkDistance;
      collideCircle(room, tx, tz, feel.PLAYER_RADIUS, _pos);
      p.x = p.px = _pos.x;
      p.z = p.pz = _pos.z;
      p.dodgeT = DT * 3;
      p.dodgeSpeed = 0;
      events.push({ type: 'blink', x0, z0, x1: p.x, z1: p.z });
      break;
    }
    case 'yank': {
      const d = Math.max(1, freeDistance(room, p.x, p.z, p.dodgeDx, p.dodgeDz, p.yankReach, feel.PLAYER_RADIUS));
      p.dodgeSpeed = p.yankSpeed;
      p.dodgeT = d / p.yankSpeed;
      p.iframes = Math.max(p.iframes, p.dodgeT + 0.08);
      events.push({ type: 'yank', x0, z0, x1: x0 + p.dodgeDx * d, z1: z0 + p.dodgeDz * d });
      break;
    }
    case 'roll':
      p.dodgeT = feel.DODGE_TIME * 1.25;
      p.dodgeSpeed = (feel.DODGE_DISTANCE * p.dodgeMul) / p.dodgeT;
      p.bouncesLeft = p.rollBounces;
      break;
    default:
      p.dodgeT = feel.DODGE_TIME;
      p.dodgeSpeed = feel.DODGE_DISTANCE / feel.DODGE_TIME;
      break;
  }
}
