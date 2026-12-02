/** Shared sim types: input, events, and the read-only views the renderer and UI take. */

/**
 * One tick of player intent, in world-aligned screen axes: x right, z toward the bottom of the
 * screen (the camera looks toward -z). Stick magnitude is 0..1.
 */
export interface InputFrame {
  moveX: number;
  moveZ: number;
  /** A dodge was asked for this tick, toward (dodgeX, dodgeZ) (unit, or zero = along travel). */
  dodge: boolean;
  dodgeX: number;
  dodgeZ: number;
}

export function emptyInput(): InputFrame {
  return { moveX: 0, moveZ: 0, dodge: false, dodgeX: 0, dodgeZ: 0 };
}

export function copyInput(src: InputFrame, out: InputFrame): InputFrame {
  out.moveX = src.moveX;
  out.moveZ = src.moveZ;
  out.dodge = src.dodge;
  out.dodgeX = src.dodgeX;
  out.dodgeZ = src.dodgeZ;
  return out;
}

/** Things that happened in a tick, for render, audio, haptics, UI and tests. */
export type SimEvent =
  | { type: 'dodgeStart'; x: number; z: number; dx: number; dz: number }
  | { type: 'dodgeEnd'; x: number; z: number }
  | { type: 'dodgeDenied' }
  | { type: 'bump'; x: number; z: number }
  /** The player's frame attacked: a shot fired, a strike swung, a slam landed. */
  | { type: 'shoot'; x: number; z: number; dx: number; dz: number; frame: string }
  | { type: 'strike'; x: number; z: number; dx: number; dz: number; reach: number; halfArc: number; side: number }
  | { type: 'slam'; x: number; z: number; radius: number }
  /** A player hit landed on an enemy. `feel` indexes the sim's feel table. */
  | { type: 'hit'; x: number; z: number; enemy: number; amount: number; feel: number; killed: boolean; dummy: boolean }
  | { type: 'kill'; x: number; z: number; enemy: number; kind: string }
  | { type: 'projEnd'; x: number; z: number; team: 'player' | 'enemy'; wall: boolean }
  /** Enemy attacks. */
  | { type: 'telegraph'; enemy: number; kind: string }
  | { type: 'enemyAttack'; enemy: number; kind: string; x: number; z: number }
  | { type: 'stagger'; enemy: number }
  /** The player was hit, knocked out, got back up. */
  | { type: 'hurt'; x: number; z: number; hp: number }
  | { type: 'down'; x: number; z: number }
  | { type: 'up'; x: number; z: number }
  | { type: 'wave'; n: number };

export type SimEventType = SimEvent['type'];
