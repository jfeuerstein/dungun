/** The in-run HUD: hearts, the dodge cooldown ring, and the floating stick under the thumb. */
import type { StickView } from '../input/gestures';
import { el } from './dom';

export class Hud {
  readonly el: HTMLElement;
  private readonly hearts: HTMLElement;
  private readonly dodge: HTMLElement;
  private readonly stick: HTMLElement;
  private readonly knob: HTMLElement;
  private lastHp = -1;
  private lastMax = -1;

  constructor(root: HTMLElement) {
    this.el = el('div', 'hd-safe');
    const bar = el('div', 'hd-hud');
    this.hearts = el('div', 'hd-hearts');
    this.dodge = el('div', 'hd-dodge ready');
    bar.append(this.hearts, this.dodge);
    this.el.appendChild(bar);
    this.stick = el('div', 'hd-stick');
    this.knob = el('div', 'hd-knob');
    this.stick.appendChild(this.knob);
    root.append(this.el, this.stick);
  }

  set visible(on: boolean) {
    this.el.style.display = on ? '' : 'none';
    if (!on) this.stick.classList.remove('on');
  }

  update(hp: number, maxHp: number, dodgeFrac: number, stick: StickView, stickRadius: number): void {
    if (hp !== this.lastHp || maxHp !== this.lastMax) {
      this.lastHp = hp;
      this.lastMax = maxHp;
      this.hearts.replaceChildren(...Array.from({ length: maxHp }, (_, i) => el('div', i < hp ? 'hd-heart' : 'hd-heart empty')));
    }
    const ready = dodgeFrac >= 1;
    this.dodge.classList.toggle('ready', ready);
    if (!ready) this.dodge.style.setProperty('--k', `${Math.round(dodgeFrac * 360)}deg`);
    this.stick.classList.toggle('on', stick.active);
    if (stick.active) {
      this.stick.style.left = `${stick.ax}px`;
      this.stick.style.top = `${stick.ay}px`;
      const k = 56 / stickRadius;
      this.knob.style.transform = `translate(${(stick.x - stick.ax) * k}px, ${(stick.y - stick.ay) * k}px)`;
    }
  }
}
