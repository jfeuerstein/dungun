/**
 * The pause sheet (resume, settings, abandon the run / leave the lab) and the settings sheet (shake and
 * flash sliders, haptics, playing thumb, volumes, ink lines, render scale, automatic quality).
 */
import type { Settings } from '../app/settings';
import { el } from './dom';

export class SettingsSheet {
  readonly el: HTMLElement;
  private readonly body: HTMLElement;
  constructor(private readonly get: () => Settings, private readonly set: (s: Settings) => void, private readonly onClose: () => void) {
    this.el = el('div', 'hd-sheet-wrap');
    const sheet = el('div', 'hd-sheet');
    const head = el('div', 'hd-sheet-head');
    head.appendChild(el('div', 'hd-sheet-title', 'Settings'));
    const done = el('button', 'hd-btn small', 'DONE');
    done.dataset.hd = 'settingsDone';
    done.onclick = () => this.close();
    head.appendChild(done);
    this.body = el('div', 'hd-sheet-body');
    sheet.append(head, this.body);
    this.el.appendChild(sheet);
    this.el.addEventListener('pointerdown', (e) => e.stopPropagation());
  }

  get isOpen(): boolean {
    return this.el.classList.contains('on');
  }

  open(): void {
    this.render();
    this.el.classList.add('on');
  }

  close(): void {
    if (!this.isOpen) return;
    this.el.classList.remove('on');
    this.onClose();
  }

  private render(): void {
    const s = this.get();
    const b = this.body;
    b.replaceChildren();
    const slider = (label: string, key: 'shake' | 'flash' | 'sfx' | 'music'): void => {
      const row = el('label', 'hd-setrow');
      const name = el('span', '', label);
      const inp = el('input');
      inp.type = 'range';
      inp.min = '0';
      inp.max = '100';
      inp.value = String(Math.round(s[key] * 100));
      inp.dataset.hd = `set-${key}`;
      inp.oninput = () => this.set({ ...this.get(), [key]: Number(inp.value) / 100 });
      row.append(name, inp);
      b.appendChild(row);
    };
    const toggle = (label: string, key: 'haptics' | 'ink' | 'autoQuality', note = ''): void => {
      const row = el('div', 'hd-setrow');
      const t = el('button', 'hd-tile small' + (s[key] ? ' on' : ''));
      t.dataset.hd = `set-${key}`;
      t.append(el('div', 'hd-tile-name', s[key] ? 'ON' : 'OFF'));
      t.onclick = () => {
        this.set({ ...this.get(), [key]: !this.get()[key] });
        this.render();
      };
      const name = el('span', '', label);
      row.append(name, t);
      b.appendChild(row);
      if (note) b.appendChild(el('div', 'hd-pitch', note));
    };
    b.appendChild(el('div', 'hd-sec', 'Comfort'));
    slider('Screen shake', 'shake');
    slider('Hit flashes', 'flash');
    toggle('Haptic ticks', 'haptics', 'Best effort on iPhone (iOS 18 or later).');
    const hand = el('div', 'hd-setrow');
    hand.appendChild(el('span', '', 'Playing thumb'));
    const hands = el('div', 'hd-row');
    for (const [v, label] of [
      ['left', 'LEFT'],
      ['right', 'RIGHT'],
    ] as const) {
      const t = el('button', 'hd-tile small' + (s.hand === v ? ' on' : ''));
      t.dataset.hd = `set-hand-${v}`;
      t.append(el('div', 'hd-tile-name', label));
      t.onclick = () => {
        this.set({ ...this.get(), hand: v });
        this.render();
      };
      hands.appendChild(t);
    }
    hand.appendChild(hands);
    b.appendChild(hand);
    b.appendChild(el('div', 'hd-sec', 'Sound'));
    slider('Effects', 'sfx');
    slider('Music', 'music');
    b.appendChild(el('div', 'hd-sec', 'Look and speed'));
    toggle('Ink lines', 'ink');
    const row = el('div', 'hd-setrow');
    row.appendChild(el('span', '', 'Sharpness'));
    const opts = el('div', 'hd-row');
    for (const [v, label] of [
      [2, 'SHARP'],
      [1.5, 'BALANCED'],
      [1.25, 'FAST'],
    ] as const) {
      const t = el('button', 'hd-tile small' + (s.scale === v ? ' on' : ''));
      t.append(el('div', 'hd-tile-name', label));
      t.onclick = () => {
        this.set({ ...this.get(), scale: v });
        this.render();
      };
      opts.appendChild(t);
    }
    row.appendChild(opts);
    b.appendChild(row);
    toggle('Lower sharpness automatically when slow', 'autoQuality');
  }
}

export class PauseSheet {
  readonly el: HTMLElement;
  private readonly leave: HTMLButtonElement;
  constructor(onResume: () => void, onSettings: () => void, onLeave: () => void) {
    this.el = el('div', 'hd-screen hd-pause');
    this.el.style.display = 'none';
    this.el.appendChild(el('div', 'hd-title small', 'PAUSED'));
    const resume = el('button', 'hd-btn gold', 'RESUME');
    resume.dataset.hd = 'resume';
    resume.onclick = onResume;
    const settings = el('button', 'hd-btn', 'SETTINGS');
    settings.dataset.hd = 'openSettings';
    settings.onclick = onSettings;
    this.leave = el('button', 'hd-btn small', 'ABANDON RUN');
    this.leave.dataset.hd = 'abandon';
    this.leave.onclick = onLeave;
    this.el.append(resume, settings, this.leave);
    this.el.addEventListener('pointerdown', (e) => e.stopPropagation());
  }
  show(inRun: boolean): void {
    this.leave.textContent = inRun ? 'ABANDON RUN' : 'LEAVE THE LAB';
    this.el.style.display = '';
  }
  hide(): void {
    this.el.style.display = 'none';
  }
  get isOpen(): boolean {
    return this.el.style.display !== 'none';
  }
}
