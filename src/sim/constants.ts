/**
 * Fixed-step clock and every feel constant.
 *
 * FEEL is the single table of tunables: the `?debug` panel lists every entry and can change it live.
 * Nothing feel-related is hard-coded elsewhere. Values are in metres, seconds and radians.
 */

export const HZ = 60;
export const DT = 1 / HZ;

export const FEEL = {
  // --- Movement (player) ---
  /** Top speed at full stick, m/s. */
  MOVE_SPEED: 5.2,
  /** Time to reach top speed from rest, s. */
  MOVE_ACCEL_TIME: 0.07,
  /** Time to stop from top speed when the stick is released, s. */
  MOVE_DECEL_TIME: 0.06,
  /** How fast the body turns to face its travel or target, rad/s. */
  TURN_RATE: 22,
  /** Below this speed (m/s) the player counts as standing still (frames that attack when still). */
  STILL_SPEED: 0.35,
  /** Stick deflection under this fraction is ignored. */
  STICK_DEADZONE: 0.12,
  /** Collision radius, m. */
  PLAYER_RADIUS: 0.36,

  // --- Dodge ---
  /** Dash distance, m. */
  DODGE_DISTANCE: 3.0,
  /** Dash duration, s. */
  DODGE_TIME: 0.16,
  /** Invulnerable from the start of the dash for this long, s. */
  DODGE_IFRAMES: 0.24,
  /** Cooldown from the start of one dodge to the next, s. */
  DODGE_COOLDOWN: 1.5,
  /** A dodge pressed this long before the cooldown ends still happens when it ends, s. */
  DODGE_BUFFER: 0.15,

  // --- Getting hit ---
  /** Invulnerable for this long after taking a hit, s. */
  HURT_IFRAMES: 1.0,
  /** Shove when hit, m/s. */
  HURT_KNOCKBACK: 6,
  /** Freeze on taking a hit, ms. */
  HURT_HITSTOP_MS: 70,
  /** Down for this long before getting back up in the feel lab, s. */
  RESPAWN_TIME: 1.5,
  /** Knockback velocity decays at this rate, 1/s (player and enemies). */
  KNOCK_DECAY: 10,

  // --- Combat feel ---
  /** Hit-stop cap, ms. */
  HITSTOP_MAX_MS: 120,
  /** Camera shake from one frame's hits adds up to at most this, m. */
  SHAKE_CAP: 0.45,
  /** How long a camera kick takes to settle, s. */
  SHAKE_TIME: 0.18,
  /** Enemies hit by a knockback at least this strong lose their wind-up (stagger), m/s. */
  STAGGER_KNOCKBACK: 6,
  /** The feel lab sends the next wave this long after the last one dies, s. */
  WAVE_DELAY: 2.0,

  // --- Touch (CSS px, seconds) ---
  /** Floating stick radius: full deflection at this distance from the anchor. */
  STICK_RADIUS_PX: 56,
  /** A touch shorter than this that travels at least FLICK_MIN_PX and lifts is a flick. */
  FLICK_MAX_TIME: 0.22,
  FLICK_MIN_PX: 28,
  /** Mid-drag flick: the thumb moves at least this fast (px/s) over FLICK_WINDOW seconds. */
  FLICK_DRAG_SPEED: 1700,
  FLICK_WINDOW: 0.07,
  /** The stick only starts in the lower part of the screen: fraction of the height from the top. */
  STICK_ZONE_TOP: 0.33,

  // --- Camera ---
  /** Downward pitch of the camera, degrees. */
  CAM_PITCH_DEG: 55,
  /** Vertical field of view, degrees. Narrow keeps the flat, drawn look. */
  CAM_FOV_DEG: 30,
  /** World width that must always fit across the screen at the player's depth, m. */
  CAM_VIEW_WIDTH: 10.8,
  /** Floor depth that must fit top to bottom (wide screens), m. */
  CAM_VIEW_DEPTH: 15,
  /** Follow smoothing toward the player along the room, 1/s. */
  CAM_FOLLOW_RATE: 7,
  /** The player sits this far below screen centre (m along the floor), so more room shows ahead. */
  CAM_LEAD: 1.2,
} as const satisfies Record<string, number>;

export type FeelKey = keyof typeof FEEL;

/** Live-tunable copy of FEEL (the debug panel writes here; the sim reads here). */
export const feel: Record<FeelKey, number> = { ...FEEL };

/** Restore every feel value to its default. */
export function resetFeel(): void {
  for (const k of Object.keys(FEEL) as FeelKey[]) feel[k] = FEEL[k];
}
