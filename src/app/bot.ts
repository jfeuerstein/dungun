/**
 * `?bot`: a deterministic autopilot thumb for perf runs and attract mode. Walks a figure eight
 * around the room, stops now and then (so still-firing frames attack), and dodges every two seconds.
 * A pure function of the tick.
 */
import type { InputFrame } from '../sim/types';

export function botInput(tick: number, out: InputFrame): InputFrame {
  const t = tick / 60;
  // 6 s loop: 4.5 s moving on a figure eight, 1.5 s standing still.
  const phase = t % 6;
  if (phase < 4.5) {
    const a = (t / 6) * Math.PI * 2;
    out.moveX = Math.cos(a * 2);
    out.moveZ = Math.sin(a) * 0.9;
  } else {
    out.moveX = 0;
    out.moveZ = 0;
  }
  out.dodge = tick > 0 && tick % 120 === 0;
  out.dodgeX = out.dodge ? Math.cos(t) : 0;
  out.dodgeZ = out.dodge ? Math.sin(t) : 0;
  return out;
}
