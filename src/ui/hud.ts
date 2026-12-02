/** The in-run HUD: hearts, the dodge cooldown ring, and the floating stick under the thumb. */
import type { StickView } from '../input/gestures';
import { el } from './dom';

export class Hud {
  readonly el: HTMLElement;
  private readonly hearts: HTMLElement;
  private readonly dodge: HTMLElement;
  /** The weapon frame chip: tap to cycle frames (feel lab). */
  readonly frameChip: HTMLButtonElement;
  /** Opens the loadout sandbox (feel lab). */
  readonly buildChip: HTMLButtonElement;
  /** The equipped relic (runs). */
  readonly relicChip: HTMLElement;
  /** Pause. */
  readonly pauseChip: HTMLButtonElement;
  private readonly stick: HTMLElement;
  private readonly knob: HTMLElement;
  private lastHp = -1;
  private lastMax = -1;

  constructor(root: HTMLElement) {
    this.el = el('div', 'hd-safe');
    const bar = el('div', 'hd-hud');
    this.hearts = el('div', 'hd-hearts');
    this.dodge = el('div', 'hd-dodge ready');
    this.frameChip = el('button', 'hd-chip');
    this.buildChip = el('button', 'hd-chip', 'BUILD');
    this.buildChip.style.marginLeft = '0';
    this.buildChip.dataset.hd = 'buildChip';
    this.relicChip = el('div', 'hd-chip hd-relic');
    this.relicChip.style.display = 'none';
    this.pauseChip = el('button', 'hd-chip', 'II');
    this.pauseChip.style.marginLeft = '0';
    this.pauseChip.dataset.hd = 'pause';
    bar.append(this.hearts, this.relicChip, this.frameChip, this.buildChip, this.dodge, this.pauseChip);
    this.el.appendChild(bar);
    this.stick = el('div', 'hd-stick');
    this.knob = el('div', 'hd-knob');
    this.stick.appendChild(this.knob);
    root.append(this.el, this.stick);
  }

  setRelic(name: string | null): void {
    this.relicChip.style.display = name ? '' : 'none';
    if (name && this.relicChip.textContent !== name) this.relicChip.textContent = name;
  }

  setFrameName(name: string): void {
    this.frameChip.textContent = name;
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
