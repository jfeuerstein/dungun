/**
 * One thumb -> InputFrame.
 *
 * - Move: put a thumb down anywhere in the lower part of the screen and drag. A floating stick is
 *   anchored where the thumb landed; full deflection at STICK_RADIUS_PX. Dragging past the rim pulls
 *   the anchor along, so reversing responds at once.
 * - Dodge: a flick. Either a quick swipe that lifts (shorter than FLICK_MAX_TIME, at least
 *   FLICK_MIN_PX), or a sudden fast stroke in the middle of a drag (FLICK_DRAG_SPEED over
 *   FLICK_WINDOW). The dodge goes the way the thumb went. After a mid-drag flick the stick re-anchors
 *   under the thumb, so moving carries on without a lurch.
 * - Keyboard (desktop, debugging): WASD or arrows to move, Space to dodge.
 *
 * Pointer events only queue positions; `sample()` is called once per sim tick and does all the
 * recognising, so scripted touches replay identically in tests.
 */
import { DT, feel } from '../sim/constants';
import type { InputFrame } from '../sim/types';

interface Pt {
  t: number;
  x: number;
  y: number;
}

type Queued = { kind: 'down' | 'move' | 'up'; id: number; x: number; y: number };

/** A refractory period after a flick, so one stroke never fires two dodges, s. */
const FLICK_REFRACTORY = 0.25;
/** A mid-drag flick must also cover at least this distance, px. */
const DRAG_FLICK_MIN_PX = 40;

export interface StickView {
  active: boolean;
  /** Anchor and thumb, CSS px. */
  ax: number;
  ay: number;
  x: number;
  y: number;
}

export class Gestures {
  private now = 0;
  private queue: Queued[] = [];
  private touchId: number | null = null;
  private downT = 0;
  private downX = 0;
  private downY = 0;
  private ax = 0;
  private ay = 0;
  private x = 0;
  private y = 0;
  private trail: Pt[] = [];
  private lastFlick = -Infinity;
  private flickedThisTouch = false;
  private viewH = 844;

  private keys = new Set<string>();
  private keyDodge = false;

  private readonly frame: InputFrame = { moveX: 0, moveZ: 0, dodge: false, dodgeX: 0, dodgeZ: 0 };
  readonly stick: StickView = { active: false, ax: 0, ay: 0, x: 0, y: 0 };
  /** Flicks recognised so far (for tests and the debug panel). */
  flicks = 0;

  setViewport(_w: number, h: number): void {
    this.viewH = h;
  }

  /** Whether a touch starting at screen y would start the stick (the top is left to the HUD). */
  inStickZone(y: number): boolean {
    return y >= this.viewH * feel.STICK_ZONE_TOP;
  }

  down(id: number, x: number, y: number): void {
    this.queue.push({ kind: 'down', id, x, y });
  }
  move(id: number, x: number, y: number): void {
    this.queue.push({ kind: 'move', id, x, y });
  }
  up(id: number, x: number, y: number): void {
    this.queue.push({ kind: 'up', id, x, y });
  }
  /** Drop any touch (page hidden, pointer cancelled). */
  cancel(): void {
    this.queue.length = 0;
    this.touchId = null;
    this.stick.active = false;
    this.trail.length = 0;
  }

  key(code: string, pressed: boolean): void {
    if (code === 'Space') {
      if (pressed && !this.keys.has(code)) this.keyDodge = true;
    }
    if (pressed) this.keys.add(code);
    else this.keys.delete(code);
  }

  get touching(): boolean {
    return this.touchId !== null;
  }

  /** One tick: process queued pointer events, then report this tick's intent. */
  sample(): InputFrame {
    this.now += DT;
    const f = this.frame;
    f.dodge = false;
    f.dodgeX = 0;
    f.dodgeZ = 0;

    for (const e of this.queue) {
      if (e.kind === 'down') {
        if (this.touchId !== null || !this.inStickZone(e.y)) continue;
        this.touchId = e.id;
        this.downT = this.now;
        this.downX = this.ax = this.x = e.x;
        this.downY = this.ay = this.y = e.y;
        this.trail.length = 0;
        this.trail.push({ t: this.now, x: e.x, y: e.y });
        this.flickedThisTouch = false;
      } else if (e.id === this.touchId) {
        this.x = e.x;
        this.y = e.y;
        if (e.kind === 'up') {
          const dt = this.now - this.downT;
          const dx = e.x - this.downX;
          const dy = e.y - this.downY;
          const d = Math.sqrt(dx * dx + dy * dy);
          if (!this.flickedThisTouch && dt <= feel.FLICK_MAX_TIME + 1e-9 && d >= feel.FLICK_MIN_PX) {
            this.fireFlick(dx / d, dy / d);
          }
          this.touchId = null;
          this.trail.length = 0;
        }
      }
    }
    this.queue.length = 0;

    let mx = 0;
    let mz = 0;
    if (this.touchId !== null) {
      this.trail.push({ t: this.now, x: this.x, y: this.y });
      while (this.trail.length > 2 && this.now - this.trail[0].t > feel.FLICK_WINDOW + 1e-9) this.trail.shift();
      // Mid-drag flick: a sudden fast stroke.
      const first = this.trail[0];
      const span = this.now - first.t;
      if (span > 0 && this.now - this.lastFlick > FLICK_REFRACTORY) {
        const dx = this.x - first.x;
        const dy = this.y - first.y;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d >= DRAG_FLICK_MIN_PX && d / Math.max(span, feel.FLICK_WINDOW) >= feel.FLICK_DRAG_SPEED) {
          this.fireFlick(dx / d, dy / d);
          this.flickedThisTouch = true;
          this.ax = this.x;
          this.ay = this.y;
          this.trail.length = 0;
          this.trail.push({ t: this.now, x: this.x, y: this.y });
        }
      }
      // The floating stick: the anchor follows a thumb dragged past the rim.
      const R = feel.STICK_RADIUS_PX;
      let dx = this.x - this.ax;
      let dy = this.y - this.ay;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d > R) {
        this.ax = this.x - (dx / d) * R;
        this.ay = this.y - (dy / d) * R;
        dx = this.x - this.ax;
        dy = this.y - this.ay;
      }
      mx = dx / R;
      mz = dy / R;
    }

    // Keyboard adds to (or stands in for) the stick.
    const kx = (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) - (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0);
    const kz = (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0) - (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0);
    if (kx !== 0 || kz !== 0) {
      const kl = Math.sqrt(kx * kx + kz * kz);
      mx = kx / kl;
      mz = kz / kl;
    }
    if (this.keyDodge) {
      this.keyDodge = false;
      f.dodge = true;
      this.flicks++;
    }

    f.moveX = mx;
    f.moveZ = mz;
    this.stick.active = this.touchId !== null;
    this.stick.ax = this.ax;
    this.stick.ay = this.ay;
    this.stick.x = this.x;
    this.stick.y = this.y;
    return f;
  }

  private fireFlick(ux: number, uy: number): void {
    this.lastFlick = this.now;
    this.frame.dodge = true;
    this.frame.dodgeX = ux;
    this.frame.dodgeZ = uy;
    this.flicks++;
  }
}
