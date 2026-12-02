/**
 * The loadout sandbox (feel lab): a bottom sheet to pick a frame, the four sockets, a quality and up to
 * two quirks, or a named build. One thumb: big tiles in rows that scroll sideways. The fight pauses
 * while it is open.
 */
import { BUILDS } from '../content/builds';
import { FRAME_ORDER, FRAMES } from '../content/frames';
import { QUIRKS, QUIRK_ORDER, type QuirkKind } from '../content/quirks';
import { QUALITIES, TROPHIES, TROPHY_ORDER, type Quality, type Slot } from '../content/trophies';
import { item, type Loadout } from '../sim/combat/loadout';
import { decodeBuild, encodeBuild } from '../sim/meta';
import { el, UI } from './dom';

type SocketKey = 'w0' | 'w1' | 'armor' | 'boots';
const SOCKETS: { key: SocketKey; label: string; slot: Slot }[] = [
  { key: 'w0', label: 'Weapon I', slot: 'weapon' },
  { key: 'w1', label: 'Weapon II', slot: 'weapon' },
  { key: 'armor', label: 'Armor', slot: 'armor' },
  { key: 'boots', label: 'Boots', slot: 'boots' },
];

const hex = (n: number): string => '#' + n.toString(16).padStart(6, '0');

export class Sandbox {
  readonly el: HTMLElement;
  private frame = 'longbow';
  private picks: Record<SocketKey, string | null> = { w0: null, w1: null, armor: null, boots: null };
  private quality: Quality = 1;
  private quirks: QuirkKind[] = [];
  private readonly body: HTMLElement;
  private openNow = false;

  constructor(private readonly onApply: (l: Loadout) => void, private readonly onOpenChange: (open: boolean) => void) {
    this.el = el('div', 'hd-sheet-wrap');
    const sheet = el('div', 'hd-sheet');
    const head = el('div', 'hd-sheet-head');
    head.append(el('div', 'hd-sheet-title', 'Loadout sandbox'));
    const close = el('button', 'hd-btn small', 'CLOSE');
    close.onclick = () => this.close();
    head.appendChild(close);
    this.body = el('div', 'hd-sheet-body');
    const foot = el('div', 'hd-sheet-foot');
    const apply = el('button', 'hd-btn gold', 'FIGHT WITH THIS');
    apply.dataset.hd = 'sandboxApply';
    apply.onclick = () => {
      this.onApply(this.loadout());
      this.close();
    };
    foot.appendChild(apply);
    sheet.append(head, this.body, foot);
    this.el.appendChild(sheet);
    this.el.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.el.addEventListener('click', (e) => {
      if (e.target === this.el) this.close();
    });
  }

  get isOpen(): boolean {
    return this.openNow;
  }

  open(current: Loadout): void {
    this.frame = current.frame;
    this.picks = {
      w0: current.weapon[0]?.trophy ?? null,
      w1: current.weapon[1]?.trophy ?? null,
      armor: current.armor?.trophy ?? null,
      boots: current.boots?.trophy ?? null,
    };
    this.quality = current.weapon[0]?.quality ?? current.armor?.quality ?? 1;
    this.quirks = [...(current.weapon[0]?.quirks ?? [])];
    this.render();
    this.openNow = true;
    this.el.classList.add('on');
    this.onOpenChange(true);
  }

  close(): void {
    if (!this.openNow) return;
    this.openNow = false;
    this.el.classList.remove('on');
    this.onOpenChange(false);
  }

  loadout(): Loadout {
    const mk = (t: string | null, withQuirks: boolean) => (t ? item(t, this.quality, withQuirks ? this.quirks : []) : null);
    return { frame: this.frame, weapon: [mk(this.picks.w0, true), mk(this.picks.w1, false)], armor: mk(this.picks.armor, false), boots: mk(this.picks.boots, false) };
  }

  private render(): void {
    const b = this.body;
    b.replaceChildren();
    // Builds.
    b.appendChild(el('div', 'hd-sec', 'Builds'));
    const builds = el('div', 'hd-row');
    for (const bd of BUILDS) {
      const t = el('button', 'hd-tile wide');
      t.append(el('div', 'hd-tile-name', bd.name), el('div', 'hd-tile-sub', FRAMES[bd.loadout.frame].name));
      t.title = bd.pitch;
      t.onclick = () => {
        this.frame = bd.loadout.frame;
        this.picks = { w0: bd.loadout.weapon[0]?.trophy ?? null, w1: bd.loadout.weapon[1]?.trophy ?? null, armor: bd.loadout.armor?.trophy ?? null, boots: bd.loadout.boots?.trophy ?? null };
        this.quirks = [];
        this.render();
        const note = this.body.querySelector('.hd-pitch');
        if (note) note.textContent = bd.pitch;
      };
      builds.appendChild(t);
    }
    // A build code (from someone's camp): paste it to try that build here.
    const code = el('button', 'hd-tile wide');
    code.dataset.hd = 'pasteCode';
    code.append(el('div', 'hd-tile-name', 'Paste a code'), el('div', 'hd-tile-sub', encodeBuild(this.loadout())));
    code.onclick = () => {
      const c = window.prompt('Paste a build code (HD1....)');
      const l = c ? decodeBuild(c) : null;
      const note = this.body.querySelector('.hd-pitch');
      if (!l) {
        if (note && c) note.textContent = 'That is not a build code.';
        return;
      }
      this.frame = l.frame;
      this.picks = { w0: l.weapon[0]?.trophy ?? null, w1: l.weapon[1]?.trophy ?? null, armor: l.armor?.trophy ?? null, boots: l.boots?.trophy ?? null };
      this.quality = l.weapon[0]?.quality ?? 1;
      this.quirks = [...(l.weapon[0]?.quirks ?? [])];
      this.render();
    };
    builds.appendChild(code);
    b.append(builds, el('div', 'hd-pitch', ''));
    // Frame.
    b.appendChild(el('div', 'hd-sec', 'Frame'));
    const frames = el('div', 'hd-row');
    for (const id of FRAME_ORDER) {
      const t = el('button', 'hd-tile' + (this.frame === id ? ' on' : ''));
      t.append(el('div', 'hd-tile-name', FRAMES[id].name));
      t.onclick = () => {
        this.frame = id;
        this.render();
      };
      frames.appendChild(t);
    }
    b.appendChild(frames);
    // Sockets.
    for (const s of SOCKETS) {
      b.appendChild(el('div', 'hd-sec', s.label));
      const row = el('div', 'hd-row');
      const none = el('button', 'hd-tile' + (this.picks[s.key] === null ? ' on' : ''));
      none.append(el('div', 'hd-tile-name', '—'));
      none.onclick = () => {
        this.picks[s.key] = null;
        this.render();
      };
      row.appendChild(none);
      for (const id of TROPHY_ORDER) {
        const def = TROPHIES[id];
        const t = el('button', 'hd-tile' + (this.picks[s.key] === id ? ' on' : ''));
        t.dataset.hd = `pick-${s.key}-${id}`;
        const dot = el('span', 'hd-dot');
        dot.style.background = hex(def.color);
        const name = el('div', 'hd-tile-name');
        name.append(dot, document.createTextNode(def.name));
        t.appendChild(name);
        t.onclick = () => {
          this.picks[s.key] = id;
          this.render();
        };
        row.appendChild(t);
      }
      b.appendChild(row);
      const picked = this.picks[s.key];
      b.appendChild(el('div', 'hd-pitch', picked ? TROPHIES[picked][s.slot].text : 'Empty socket'));
    }
    // Quality.
    b.appendChild(el('div', 'hd-sec', 'Quality'));
    const q = el('div', 'hd-row');
    QUALITIES.forEach((name, i) => {
      const t = el('button', 'hd-tile' + (this.quality === i ? ' on' : ''));
      t.append(el('div', 'hd-tile-name', name));
      t.onclick = () => {
        this.quality = i as Quality;
        this.render();
      };
      q.appendChild(t);
    });
    b.appendChild(q);
    // Quirks (on Weapon I's trophy, up to two).
    b.appendChild(el('div', 'hd-sec', 'Quirks (on Weapon I, up to two)'));
    const qr = el('div', 'hd-row wrap');
    for (const id of QUIRK_ORDER) {
      const def = QUIRKS[id];
      const on = this.quirks.includes(id);
      const t = el('button', 'hd-tile small' + (on ? ' on' : ''));
      t.append(el('div', 'hd-tile-name', def.name));
      t.title = def.text;
      t.onclick = () => {
        if (on) this.quirks = this.quirks.filter((x) => x !== id);
        else if (this.quirks.length < 2) this.quirks.push(id);
        this.render();
        const note = this.body.querySelector('.hd-quirknote');
        if (note) note.textContent = def.text;
      };
      qr.appendChild(t);
    }
    b.append(qr, el('div', 'hd-pitch hd-quirknote', this.quirks.map((x) => QUIRKS[x].text).join(' · ')));
    void UI;
  }
}
