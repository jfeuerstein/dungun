/**
 * The run's screens, all one-thumb DOM cards over the game:
 *
 * - DropCard: a picked-up trophy and what it does in each slot; socket it (into any of the four
 *   sockets, showing what is there now), stash it in the satchel, or leave it.
 * - CampfireSheet: heal once, fuse pairs into the next quality, swap satchel trophies into sockets.
 * - Banner: "Fungal Hollows · Floor 2" when a floor starts; short notes ("Doors sealed").
 * - BossBar: the Spore Queen's health across the top.
 * - ChoiceCard: after the boss, surface with the haul or delve deeper.
 * - Summary: the run's end, what came home.
 */
import { FRAMES } from '../content/frames';
import { MONSTERS } from '../content/monsters';
import { QUIRKS } from '../content/quirks';
import { QUALITIES, TROPHIES, type Slot } from '../content/trophies';
import type { Loadout, TrophyItem } from '../sim/combat/loadout';
import type { Drop, RunResult, SocketKey } from '../sim/run';
import { SATCHEL_SIZE } from '../sim/run';
import { el, UI } from './dom';

const hex = (n: number): string => '#' + n.toString(16).padStart(6, '0');
const TIER_COLOR = { white: UI.bone, gold: UI.gold, violet: UI.violet, red: '#d43a6a' } as const;
const SOCKETS: { key: SocketKey; label: string; slot: Slot }[] = [
  { key: 'w0', label: 'Weapon I', slot: 'weapon' },
  { key: 'w1', label: 'Weapon II', slot: 'weapon' },
  { key: 'armor', label: 'Armor', slot: 'armor' },
  { key: 'boots', label: 'Boots', slot: 'boots' },
];

export function itemName(it: TrophyItem): string {
  return `${QUALITIES[it.quality]} ${TROPHIES[it.trophy]?.name ?? it.trophy}`;
}

function socketItem(l: Loadout, key: SocketKey): TrophyItem | null {
  return key === 'w0' ? l.weapon[0] : key === 'w1' ? l.weapon[1] : l[key];
}

function chip(it: TrophyItem | null, empty = 'Empty'): HTMLElement {
  const t = el('div', 'hd-tile-sub');
  if (!it) {
    t.textContent = empty;
    return t;
  }
  const dot = el('span', 'hd-dot');
  dot.style.background = hex(TROPHIES[it.trophy]?.color ?? 0xffffff);
  t.append(dot, document.createTextNode(' ' + itemName(it) + (it.quirks.length ? ` · ${it.quirks.map((q) => QUIRKS[q].name).join(', ')}` : '')));
  return t;
}

export interface DropChoice {
  socket(key: SocketKey): void;
  stash(): boolean;
  leave(): void;
}

export class DropCard {
  readonly el: HTMLElement;
  private readonly sheet: HTMLElement;
  constructor() {
    this.el = el('div', 'hd-sheet-wrap');
    this.sheet = el('div', 'hd-sheet');
    this.el.appendChild(this.sheet);
    this.el.addEventListener('pointerdown', (e) => e.stopPropagation());
  }

  get isOpen(): boolean {
    return this.el.classList.contains('on');
  }

  open(d: Drop, loadout: Loadout, satchelCount: number, isNew: boolean, locked: ReadonlySet<SocketKey>, choose: DropChoice): void {
    const it = d.item;
    const def = TROPHIES[it.trophy];
    const s = this.sheet;
    s.replaceChildren();
    const head = el('div', 'hd-sheet-head');
    const title = el('div', 'hd-sheet-title');
    title.style.color = TIER_COLOR[d.tier];
    title.textContent = d.tier === 'violet' && it.mutation ? `Mutated ${itemName(it)} trophy` : `${itemName(it)} trophy`;
    head.appendChild(title);
    if (isNew) head.appendChild(el('div', 'hd-new', 'NEW'));
    const body = el('div', 'hd-sheet-body');
    body.appendChild(el('div', 'hd-pitch', def ? `${def.trick}.${it.mutation && TROPHIES[it.mutation] ? ` And: ${TROPHIES[it.mutation].trick.toLowerCase()}.` : ''}` : ''));
    for (const q of it.quirks) body.appendChild(el('div', 'hd-pitch', `${QUIRKS[q].name}: ${QUIRKS[q].text}`));
    body.appendChild(el('div', 'hd-sec', 'Socket it'));
    const grid = el('div', 'hd-row wrap');
    for (const sk of SOCKETS) {
      const b = el('button', 'hd-tile socket');
      b.dataset.hd = `socket-${sk.key}`;
      const shut = locked.has(sk.key);
      b.append(el('div', 'hd-tile-name', sk.label), el('div', 'hd-tile-sub hd-effect', def ? def[sk.slot].text : ''), shut ? el('div', 'hd-tile-sub', sk.key === 'armor' ? 'Locked: opens at floor 3' : 'Locked: opens after the Queen') : chip(socketItem(loadout, sk.key), 'Empty socket'));
      if (it.mutation && TROPHIES[it.mutation]) b.insertBefore(el('div', 'hd-tile-sub hd-effect', `+ ${TROPHIES[it.mutation][sk.slot].text}`), b.children[2] ?? null);
      if (shut) b.style.opacity = '0.45';
      b.onclick = () => {
        if (shut) return;
        choose.socket(sk.key);
        this.close();
      };
      grid.appendChild(b);
    }
    body.appendChild(grid);
    const foot = el('div', 'hd-sheet-foot');
    foot.style.gap = '10px';
    const stash = el('button', 'hd-btn', `STASH ${satchelCount}/${SATCHEL_SIZE}`);
    stash.dataset.hd = 'stash';
    stash.disabled = satchelCount >= SATCHEL_SIZE;
    if (stash.disabled) stash.style.opacity = '0.45';
    stash.onclick = () => {
      if (choose.stash()) this.close();
    };
    const leave = el('button', 'hd-btn small', 'LEAVE');
    leave.dataset.hd = 'leave';
    leave.onclick = () => {
      choose.leave();
      this.close();
    };
    foot.append(stash, leave);
    s.append(head, body, foot);
    this.el.classList.add('on');
  }

  close(): void {
    this.el.classList.remove('on');
  }
}

export interface CampfireActions {
  heal(): boolean;
  healed(): boolean;
  fusable(): [TrophyItem, TrophyItem][];
  fuse(a: TrophyItem, b: TrophyItem): void;
  swap(satchelIndex: number, key: SocketKey): void;
  loadout(): Loadout;
  satchel(): readonly (TrophyItem | null)[];
  hp(): [number, number];
}

export class CampfireSheet {
  readonly el: HTMLElement;
  private readonly sheet: HTMLElement;
  private picked: number | null = null;
  private act: CampfireActions | null = null;
  constructor(private readonly onClose: () => void) {
    this.el = el('div', 'hd-sheet-wrap');
    this.sheet = el('div', 'hd-sheet');
    this.el.appendChild(this.sheet);
    this.el.addEventListener('pointerdown', (e) => e.stopPropagation());
  }

  get isOpen(): boolean {
    return this.el.classList.contains('on');
  }

  open(act: CampfireActions): void {
    this.act = act;
    this.picked = null;
    this.render();
    this.el.classList.add('on');
  }

  close(): void {
    if (!this.isOpen) return;
    this.el.classList.remove('on');
    this.onClose();
  }

  private render(): void {
    const act = this.act;
    if (!act) return;
    const s = this.sheet;
    s.replaceChildren();
    const head = el('div', 'hd-sheet-head');
    head.appendChild(el('div', 'hd-sheet-title', 'Campfire'));
    const close = el('button', 'hd-btn small', 'ONWARD');
    close.dataset.hd = 'campfireClose';
    close.onclick = () => this.close();
    head.appendChild(close);
    const body = el('div', 'hd-sheet-body');
    // Heal.
    const [hp, max] = act.hp();
    const heal = el('button', 'hd-btn gold', act.healed() ? 'RESTED' : `REST · HEAL ${hp}/${max} → ${max}`);
    heal.dataset.hd = 'heal';
    heal.disabled = act.healed();
    heal.style.margin = '6px 14px';
    if (heal.disabled) heal.style.opacity = '0.5';
    heal.onclick = () => {
      act.heal();
      this.render();
    };
    body.appendChild(heal);
    // Sockets and satchel: tap a satchel trophy, then a socket, to swap them.
    body.appendChild(el('div', 'hd-sec', this.picked === null ? 'Sockets (tap a satchel trophy, then a socket)' : 'Now tap a socket to swap it in'));
    const sockets = el('div', 'hd-row wrap');
    const l = act.loadout();
    for (const sk of SOCKETS) {
      const b = el('button', 'hd-tile socket');
      b.append(el('div', 'hd-tile-name', sk.label), chip(socketItem(l, sk.key), 'Empty socket'));
      b.onclick = () => {
        if (this.picked === null) return;
        act.swap(this.picked, sk.key);
        this.picked = null;
        this.render();
      };
      sockets.appendChild(b);
    }
    body.appendChild(sockets);
    body.appendChild(el('div', 'hd-sec', `Satchel`));
    const bag = el('div', 'hd-row wrap');
    act.satchel().forEach((it, i) => {
      const b = el('button', 'hd-tile socket' + (this.picked === i ? ' on' : ''));
      b.append(chip(it, 'Empty'));
      b.onclick = () => {
        this.picked = this.picked === i ? null : i;
        this.render();
      };
      bag.appendChild(b);
    });
    body.appendChild(bag);
    // Fuse.
    const pairs = act.fusable();
    body.appendChild(el('div', 'hd-sec', pairs.length ? 'Fuse two of a kind into the next quality' : 'Nothing to fuse (two of the same trophy and quality)'));
    const fuse = el('div', 'hd-row wrap');
    for (const [a, b] of pairs) {
      const t = el('button', 'hd-tile');
      t.append(el('div', 'hd-tile-name', `${itemName(a)} ×2`), el('div', 'hd-tile-sub', `→ ${QUALITIES[Math.min(2, a.quality + 1)]}`));
      t.onclick = () => {
        act.fuse(a, b);
        this.render();
      };
      fuse.appendChild(t);
    }
    body.appendChild(fuse);
    s.append(head, body);
  }
}

export class Banner {
  readonly el: HTMLElement;
  private t = 0;
  constructor() {
    this.el = el('div', 'hd-banner');
  }
  show(title: string, sub = '', seconds = 2.2): void {
    this.el.replaceChildren(el('div', 'hd-banner-title', title), ...(sub ? [el('div', 'hd-banner-sub', sub)] : []));
    this.el.classList.add('on');
    this.t = seconds;
  }
  update(dt: number): void {
    if (this.t <= 0) return;
    this.t -= dt;
    if (this.t <= 0) this.el.classList.remove('on');
  }
}

export class BossBar {
  readonly el: HTMLElement;
  private readonly fill: HTMLElement;
  constructor() {
    this.el = el('div', 'hd-bossbar');
    const name = el('div', 'hd-bossname', 'THE SPORE QUEEN');
    const track = el('div', 'hd-bosstrack');
    this.fill = el('div', 'hd-bossfill');
    track.appendChild(this.fill);
    this.el.append(name, track);
  }
  set(k: number | null): void {
    this.el.classList.toggle('on', k !== null);
    if (k !== null) this.fill.style.width = `${Math.max(0, Math.min(1, k)) * 100}%`;
  }
}

export class ChoiceCard {
  readonly el: HTMLElement;
  constructor(onSurface: () => void, onDelve: () => void) {
    this.el = el('div', 'hd-screen hd-choice');
    this.el.append(el('div', 'hd-title small', 'THE QUEEN FALLS'), el('div', 'hd-sub', 'Surface now and everything in your satchel comes home. Delve deeper and the monsters grow stranger, but die down there and the satchel is lost.'));
    const surface = el('button', 'hd-btn gold', 'SURFACE');
    surface.dataset.hd = 'surface';
    surface.onclick = onSurface;
    const delve = el('button', 'hd-btn', 'DELVE DEEPER');
    delve.dataset.hd = 'delve';
    delve.onclick = onDelve;
    this.el.append(surface, delve);
    this.el.addEventListener('pointerdown', (e) => e.stopPropagation());
  }
  set shown(on: boolean) {
    this.el.style.display = on ? '' : 'none';
  }
}

export class Summary {
  readonly el: HTMLElement;
  private readonly body: HTMLElement;
  constructor(onAgain: () => void, onTitle: () => void) {
    this.el = el('div', 'hd-screen');
    this.body = el('div', 'hd-summary');
    const again = el('button', 'hd-btn gold', 'DELVE AGAIN');
    again.dataset.hd = 'again';
    again.onclick = onAgain;
    const title = el('button', 'hd-btn small', 'CAMP');
    title.onclick = onTitle;
    this.el.append(this.body, again, title);
    this.el.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.shown = false;
  }
  set shown(on: boolean) {
    this.el.style.display = on ? '' : 'none';
  }
  show(r: RunResult, frame: string): void {
    const b = this.body;
    b.replaceChildren();
    b.append(el('div', 'hd-title small', r.result === 'surfaced' ? 'SURFACED' : 'FALLEN'));
    const killer = MONSTERS[r.felledBy];
    if (killer) b.append(el('div', 'hd-hint', `Felled by ${killer.archetype === 'boss' ? 'the' : /^[AEIOU]/.test(killer.name) ? 'an' : 'a'} ${killer.name}`));
    const mins = Math.floor(r.time / 60);
    const secs = Math.floor(r.time % 60);
    b.append(el('div', 'hd-sub', `Stratum ${r.stratum}, floor ${Math.min(r.floor, 6)} · ${r.kills} kills · ${mins}:${String(secs).padStart(2, '0')} · ${FRAMES[frame]?.name ?? frame}`));
    b.append(el('div', 'hd-sec', r.result === 'surfaced' ? 'Brought home' : 'Socketed trophies came home; the satchel was lost'));
    const list = el('div', 'hd-row wrap');
    list.style.justifyContent = 'center';
    for (const it of r.banked) {
      const t = el('div', 'hd-tile');
      t.appendChild(chip(it));
      list.appendChild(t);
    }
    if (!r.banked.length) list.appendChild(el('div', 'hd-pitch', 'Nothing this time.'));
    b.appendChild(list);
    this.shown = true;
  }
}
