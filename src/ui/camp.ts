/**
 * The camp: the title screen once you have a save. Three stations as tabs (LOADOUT, FORGE, CODEX; the
 * forge and codex open with depth), DELVE, and the feel lab.
 *
 * - LOADOUT: the frame, the sockets (locked ones say when they open), the relic slot, and the trophy
 *   wall. Tap a socket, then a trophy on the wall, to socket it (tap the socket again to empty it).
 *   Build codes copy out; presets keep three builds.
 * - FORGE: fuse two of a kind into the next quality; move a quirk from one trophy to another (the donor
 *   is consumed); reroll a quirk, feeding the forge another trophy of the same kind.
 * - CODEX: every monster's page fills in as you kill it and find its trophy's effect in each slot,
 *   its quirks and its mutations. Unfound things are silhouettes.
 */
import { FRAME_ORDER, FRAMES } from '../content/frames';
import { HOLLOWS_ROSTER, MONSTERS } from '../content/monsters';
import { QUIRKS, type QuirkKind } from '../content/quirks';
import { RELICS } from '../content/relics';
import { QUALITIES, TROPHIES, type Slot } from '../content/trophies';
import type { TrophyItem } from '../sim/combat/loadout';
import { campLoadout, codexCompletion, encodeBuild, forgeFuse, forgeReroll, forgeTransfer, setCampSocket, unlocks, wallItem, type SaveData } from '../sim/meta';
import type { SocketKey } from '../sim/run';
import { el, UI } from './dom';
import { itemName } from './runUi';

const hex = (n: number): string => '#' + n.toString(16).padStart(6, '0');
const SOCKETS: { key: SocketKey; label: string; slot: Slot; opens: string }[] = [
  { key: 'w0', label: 'Weapon I', slot: 'weapon', opens: '' },
  { key: 'w1', label: 'Weapon II', slot: 'weapon', opens: 'Opens after you beat the Queen' },
  { key: 'armor', label: 'Armor', slot: 'armor', opens: 'Opens once you reach floor 3' },
  { key: 'boots', label: 'Boots', slot: 'boots', opens: '' },
];

type Tab = 'loadout' | 'forge' | 'codex';

export interface CampHooks {
  delve(): void;
  lab(): void;
  changed(): void;
  exportSave(): string;
  importSave(code: string): boolean;
}

function token(it: TrophyItem, on = false): HTMLButtonElement {
  const t = el('button', 'hd-tile small' + (on ? ' on' : ''));
  const name = el('div', 'hd-tile-name');
  const dot = el('span', 'hd-dot');
  dot.style.background = hex(TROPHIES[it.trophy]?.color ?? 0xffffff);
  name.append(dot, document.createTextNode(itemName(it) + (it.mutation ? ` + ${TROPHIES[it.mutation]?.name ?? ''}` : '')));
  t.appendChild(name);
  if (it.quirks.length) t.appendChild(el('div', 'hd-tile-sub', it.quirks.map((q) => QUIRKS[q].name).join(', ')));
  if (it.mutation) t.style.borderColor = UI.violet;
  return t;
}

export class Camp {
  readonly el: HTMLElement;
  private tab: Tab = 'loadout';
  private pickedSocket: SocketKey | null = null;
  private forgePick: number[] = [];
  private forgeMode: 'fuse' | 'move' | 'reroll' = 'fuse';
  private forgeQuirk: QuirkKind | null = null;
  private note = '';
  private readonly body: HTMLElement;
  private readonly head: HTMLElement;
  private readonly tabs: HTMLElement;
  /** The bottom panel (tabs, the open tab, the buttons); the camp scene shows above it. */
  readonly panel: HTMLElement;
  /** The row of main buttons at the panel's foot. */
  readonly foot: HTMLElement;

  constructor(private readonly save: () => SaveData, private readonly hooks: CampHooks) {
    this.el = el('div', 'hd-screen hd-camp');
    this.head = el('div', 'hd-camphead');
    this.panel = el('div', 'hd-camppanel');
    this.tabs = el('div', 'hd-row hd-camptabs');
    this.body = el('div', 'hd-campbody');
    const foot = el('div', 'hd-campfoot');
    this.foot = foot;
    const delve = el('button', 'hd-btn gold', 'DELVE');
    delve.dataset.hd = 'delveStart';
    delve.onclick = () => hooks.delve();
    const lab = el('button', 'hd-btn small', 'FEEL LAB');
    lab.dataset.hd = 'labStart';
    lab.onclick = () => hooks.lab();
    foot.append(delve, lab);
    this.panel.append(this.tabs, this.body, foot);
    this.el.append(this.head, this.panel);
    this.el.addEventListener('pointerdown', (e) => e.stopPropagation());
  }

  set shown(on: boolean) {
    this.el.style.display = on ? '' : 'none';
    if (on) this.render();
  }

  render(): void {
    const s = this.save();
    const u = unlocks(s);
    this.head.replaceChildren(el('div', 'hd-title small', 'HOLLOWDELVE'));
    const deep = s.deepest.stratum > 1 ? `depth ${s.deepest.stratum}` : `floor ${Math.min(6, s.deepest.floor)}`;
    this.head.appendChild(el('div', 'hd-sub', s.runs ? `Deepest: ${deep} · ${s.runs} runs · ${s.wall.length} trophies · codex ${Math.round(codexCompletion(s) * 100)}%` : 'Kill it, take its trick, become something nobody else has built.'));
    const tabs = this.tabs;
    tabs.replaceChildren();
    for (const t of ['loadout', 'forge', 'codex'] as const) {
      const open = t === 'loadout' || (t === 'forge' ? u.forge : u.codex);
      const b = el('button', 'hd-tile small' + (this.tab === t ? ' on' : ''));
      b.dataset.hd = `tab-${t}`;
      b.append(el('div', 'hd-tile-name', t.toUpperCase()));
      if (!open) {
        b.style.opacity = '0.45';
        b.title = t === 'forge' ? 'Opens once you reach floor 3' : 'Opens after your first run';
      }
      b.onclick = () => {
        if (!open) {
          this.note = t === 'forge' ? 'The forge opens once you reach floor 3.' : 'The codex opens after your first run.';
          this.render();
          return;
        }
        this.tab = t;
        this.note = '';
        this.render();
      };
      tabs.appendChild(b);
    }
    const b = this.body;
    b.replaceChildren();
    if (u.riftGate && this.tab === 'loadout') b.appendChild(el('div', 'hd-pitch', 'The Rift Gate hums. It is sealed, for now.'));
    if (this.note) b.appendChild(el('div', 'hd-pitch', this.note));
    if (this.tab === 'loadout') this.renderLoadout(s);
    else if (this.tab === 'forge') this.renderForge(s);
    else this.renderCodex(s);
  }

  private renderLoadout(s: SaveData): void {
    const b = this.body;
    const u = unlocks(s);
    b.appendChild(el('div', 'hd-sec', 'Frame'));
    const frames = el('div', 'hd-row');
    for (const id of FRAME_ORDER) {
      const t = el('button', 'hd-tile' + (s.camp.frame === id ? ' on' : ''));
      t.dataset.hd = `title-${id}`;
      t.append(el('div', 'hd-tile-name', FRAMES[id].name), el('div', 'hd-tile-sub', id === 'longbow' ? 'stand to shoot' : id === 'daggers' ? 'move to strike' : 'stand to slam'));
      t.onclick = () => {
        s.camp.frame = id;
        this.hooks.changed();
        this.render();
      };
      frames.appendChild(t);
    }
    b.appendChild(frames);
    b.appendChild(el('div', 'hd-sec', this.pickedSocket ? 'Now tap a trophy on the wall (or the socket again to empty it)' : 'Sockets'));
    const grid = el('div', 'hd-row wrap');
    for (const sk of SOCKETS) {
      const open = u.sockets.includes(sk.key);
      const it = wallItem(s, s.camp[sk.key]);
      const t = el('button', 'hd-tile socket' + (this.pickedSocket === sk.key ? ' on' : ''));
      t.dataset.hd = `camp-${sk.key}`;
      t.append(el('div', 'hd-tile-name', sk.label));
      if (!open) {
        t.style.opacity = '0.45';
        t.appendChild(el('div', 'hd-tile-sub', sk.opens));
      } else if (it) {
        t.appendChild(el('div', 'hd-tile-sub hd-effect', TROPHIES[it.trophy][sk.slot].text));
        t.appendChild(el('div', 'hd-tile-sub', itemName(it)));
      } else t.appendChild(el('div', 'hd-tile-sub', 'Empty'));
      t.onclick = () => {
        if (!open) return;
        if (this.pickedSocket === sk.key) {
          setCampSocket(s, sk.key, null);
          this.pickedSocket = null;
          this.hooks.changed();
        } else this.pickedSocket = sk.key;
        this.render();
      };
      grid.appendChild(t);
    }
    b.appendChild(grid);
    if (s.relics.length) {
      b.appendChild(el('div', 'hd-sec', 'Relic'));
      const rr = el('div', 'hd-row wrap');
      for (const r of [null, ...s.relics]) {
        const t = el('button', 'hd-tile small' + (s.camp.relic === r ? ' on' : ''));
        t.append(el('div', 'hd-tile-name', r ? RELICS[r].name : '—'));
        if (r) t.appendChild(el('div', 'hd-tile-sub', RELICS[r].text));
        t.onclick = () => {
          s.camp.relic = r;
          this.hooks.changed();
          this.render();
        };
        rr.appendChild(t);
      }
      b.appendChild(rr);
    }
    b.appendChild(el('div', 'hd-sec', `Trophy wall (${s.wall.length})`));
    const wall = el('div', 'hd-row wrap');
    const inUse = new Set([s.camp.w0, s.camp.w1, s.camp.armor, s.camp.boots]);
    const sorted = [...s.wall].sort((a, z) => a.trophy.localeCompare(z.trophy) || z.quality - a.quality);
    for (const it of sorted) {
      const t = token(it, inUse.has(it.uid));
      t.dataset.hd = `wall-${it.uid}`;
      t.onclick = () => {
        if (!this.pickedSocket) {
          this.note = 'Tap a socket first, then a trophy.';
          this.render();
          return;
        }
        setCampSocket(s, this.pickedSocket, it.uid);
        this.pickedSocket = null;
        this.note = '';
        this.hooks.changed();
        this.render();
      };
      wall.appendChild(t);
    }
    if (!s.wall.length) wall.appendChild(el('div', 'hd-pitch', 'Empty. Trophies you bring home hang here.'));
    b.appendChild(wall);
    // Codes and presets.
    b.appendChild(el('div', 'hd-sec', 'Build code and presets'));
    const codes = el('div', 'hd-row wrap');
    const code = encodeBuild(campLoadout(s));
    const copy = el('button', 'hd-tile small');
    copy.append(el('div', 'hd-tile-name', 'COPY CODE'), el('div', 'hd-tile-sub', code));
    copy.onclick = () => {
      void navigator.clipboard?.writeText(code).catch(() => undefined);
      this.note = `Copied ${code}. Try it in the feel lab's sandbox.`;
      this.render();
    };
    codes.appendChild(copy);
    const keep = el('button', 'hd-tile small');
    keep.append(el('div', 'hd-tile-name', 'SAVE PRESET'));
    keep.onclick = () => {
      s.presets.unshift({ name: `${FRAMES[s.camp.frame].name} ${new Date().toLocaleDateString()}`, code });
      s.presets = s.presets.slice(0, 3);
      this.hooks.changed();
      this.render();
    };
    codes.appendChild(keep);
    for (const p of s.presets) {
      const t = el('button', 'hd-tile small');
      t.append(el('div', 'hd-tile-name', p.name), el('div', 'hd-tile-sub', p.code));
      t.onclick = () => {
        void navigator.clipboard?.writeText(p.code).catch(() => undefined);
        this.note = `Copied ${p.code}.`;
        this.render();
      };
      codes.appendChild(t);
    }
    b.appendChild(codes);
    // Save backup.
    const backup = el('div', 'hd-row wrap');
    const exp = el('button', 'hd-tile small');
    exp.append(el('div', 'hd-tile-name', 'BACK UP SAVE'));
    exp.onclick = () => {
      const c = this.hooks.exportSave();
      void navigator.clipboard?.writeText(c).catch(() => undefined);
      this.note = 'Your save is on the clipboard as a code. Keep it somewhere safe.';
      this.render();
    };
    const imp = el('button', 'hd-tile small');
    imp.append(el('div', 'hd-tile-name', 'RESTORE SAVE'));
    imp.onclick = () => {
      const c = window.prompt('Paste a save code (HDSAVE1:...)');
      if (!c) return;
      this.note = this.hooks.importSave(c) ? 'Save restored.' : 'That is not a save code.';
      this.render();
    };
    backup.append(exp, imp);
    b.appendChild(backup);
  }

  private renderForge(s: SaveData): void {
    const b = this.body;
    const modes = el('div', 'hd-row');
    for (const [m, label] of [
      ['fuse', 'FUSE'],
      ['move', 'MOVE A QUIRK'],
      ['reroll', 'REROLL A QUIRK'],
    ] as const) {
      const t = el('button', 'hd-tile small' + (this.forgeMode === m ? ' on' : ''));
      t.append(el('div', 'hd-tile-name', label));
      t.onclick = () => {
        this.forgeMode = m;
        this.forgePick = [];
        this.forgeQuirk = null;
        this.render();
      };
      modes.appendChild(t);
    }
    b.appendChild(modes);
    const help =
      this.forgeMode === 'fuse'
        ? 'Tap two of the same trophy and quality: they become one of the next quality, keeping up to two quirks.'
        : this.forgeMode === 'move'
          ? this.forgePick.length === 0
            ? 'Tap the trophy to take a quirk from (it will be consumed).'
            : this.forgeQuirk === null
              ? 'Tap the quirk to move.'
              : 'Tap the trophy to give it to (it needs a free quirk slot).'
          : this.forgePick.length === 0
            ? 'Tap the trophy whose quirk to reroll.'
            : this.forgeQuirk === null
              ? 'Tap the quirk to reroll.'
              : 'Tap another trophy of the same kind to feed the forge.';
    b.appendChild(el('div', 'hd-pitch', help));
    if (this.forgeMode !== 'fuse' && this.forgePick.length === 1 && this.forgeQuirk === null) {
      const it = wallItem(s, this.forgePick[0]);
      const qr = el('div', 'hd-row wrap');
      for (const q of it?.quirks ?? []) {
        const t = el('button', 'hd-tile small');
        t.append(el('div', 'hd-tile-name', QUIRKS[q].name), el('div', 'hd-tile-sub', QUIRKS[q].text));
        t.onclick = () => {
          this.forgeQuirk = q;
          this.render();
        };
        qr.appendChild(t);
      }
      b.appendChild(qr);
    }
    const wall = el('div', 'hd-row wrap');
    const sorted = [...s.wall].sort((a, z) => a.trophy.localeCompare(z.trophy) || a.quality - z.quality);
    for (const it of sorted) {
      const t = token(it, this.forgePick.includes(it.uid));
      t.onclick = () => this.forgeTap(s, it);
      wall.appendChild(t);
    }
    if (!s.wall.length) wall.appendChild(el('div', 'hd-pitch', 'No trophies yet.'));
    b.appendChild(wall);
  }

  private forgeTap(s: SaveData, it: TrophyItem): void {
    if (this.forgeMode === 'fuse') {
      if (this.forgePick.length === 0) this.forgePick = [it.uid];
      else {
        const made = forgeFuse(s, this.forgePick[0], it.uid);
        this.note = made ? `Forged a ${itemName(made)}.` : 'Those two cannot fuse: they must be the same trophy and quality, below Pristine.';
        this.forgePick = [];
        if (made) this.hooks.changed();
      }
    } else if (this.forgePick.length === 0) {
      if (!it.quirks.length) this.note = 'That one has no quirks.';
      else this.forgePick = [it.uid];
    } else if (this.forgeQuirk) {
      if (this.forgeMode === 'move') {
        const ok = forgeTransfer(s, this.forgePick[0], it.uid, this.forgeQuirk);
        this.note = ok ? `Moved ${QUIRKS[this.forgeQuirk].name}.` : 'It cannot take that quirk (it is full, or already has it).';
        if (ok) this.hooks.changed();
      } else {
        const q = forgeReroll(s, this.forgePick[0], wallItem(s, this.forgePick[0])?.quirks.indexOf(this.forgeQuirk) ?? -1, it.uid, s.nextUid * 7 + s.runs);
        this.note = q ? `Rerolled into ${QUIRKS[q].name}.` : 'The forge needs another trophy of the same kind.';
        if (q) this.hooks.changed();
      }
      this.forgePick = [];
      this.forgeQuirk = null;
    }
    this.render();
  }

  private renderCodex(s: SaveData): void {
    const b = this.body;
    for (const id of [...HOLLOWS_ROSTER, 'sporequeen']) {
      const e = s.codex[id];
      const def = MONSTERS[id];
      const page = el('div', 'hd-codex');
      const seen = (e?.kills ?? 0) > 0;
      page.appendChild(el('div', 'hd-tile-name', seen ? `${def.name} · ${e?.kills ?? 0} slain` : '??? (not yet met)'));
      const tro = TROPHIES[id];
      if (seen && tro) {
        page.appendChild(el('div', 'hd-tile-sub', tro.trick));
        for (const slot of ['weapon', 'armor', 'boots'] as const) {
          const known = e?.slots.includes(slot);
          page.appendChild(el('div', 'hd-tile-sub', `${slot[0].toUpperCase() + slot.slice(1)}: ${known ? tro[slot].text : '??? (socket it there to learn)'}`));
        }
        page.appendChild(el('div', 'hd-tile-sub', `Quirks found: ${e?.quirks.length ? e.quirks.map((q) => QUIRKS[q].name).join(', ') : 'none'}`));
        page.appendChild(el('div', 'hd-tile-sub', `Mutations found: ${e?.mutations.length ? e.mutations.map((m) => TROPHIES[m]?.name ?? m).join(', ') : 'none (deeper down)'}`));
      } else if (seen) {
        page.appendChild(el('div', 'hd-tile-sub', 'The matriarch of the Hollows. Her fall opens the second weapon socket.'));
      }
      if (!seen) page.style.opacity = '0.55';
      b.appendChild(page);
    }
    void QUALITIES;
  }
}
