/**
 * `?debug`: every FEEL entry as a live number field, plus frame stats. COPY puts the changed values
 * on the clipboard as JSON (to paste into src/sim/constants.ts); RESET restores the defaults.
 */
import { FEEL, feel, resetFeel, type FeelKey } from '../sim/constants';
import { el } from '../ui/dom';

export interface DebugPanel {
  readonly rows: number;
  setStats(text: string): void;
}

export function createDebugPanel(root: HTMLElement, extra: { label: string; run: () => void }[] = []): DebugPanel {
  const box = el('div', 'hd-debug');
  const stats = el('div', 'stat');
  box.appendChild(stats);
  const buttons = el('div', 'row');
  const inputs = new Map<FeelKey, HTMLInputElement>();
  const copy = el('button', '', 'COPY');
  copy.onclick = () => {
    const changed: Record<string, number> = {};
    for (const k of Object.keys(FEEL) as FeelKey[]) if (feel[k] !== FEEL[k]) changed[k] = feel[k];
    void navigator.clipboard?.writeText(JSON.stringify(changed, null, 2)).catch(() => undefined);
  };
  const reset = el('button', '', 'RESET');
  reset.onclick = () => {
    resetFeel();
    for (const [k, inp] of inputs) inp.value = String(feel[k]);
  };
  const hide = el('button', '', 'HIDE');
  hide.onclick = () => {
    const off = box.dataset.hidden === '1';
    box.dataset.hidden = off ? '0' : '1';
    for (const c of Array.from(box.children)) if (c !== buttons) (c as HTMLElement).style.display = off ? '' : 'none';
  };
  buttons.append(copy, reset, hide);
  for (const x of extra) {
    const b = el('button', '', x.label);
    b.onclick = x.run;
    buttons.appendChild(b);
  }
  box.appendChild(buttons);
  for (const k of Object.keys(FEEL) as FeelKey[]) {
    const row = el('label');
    const name = el('span', '', k);
    const inp = el('input');
    inp.type = 'number';
    inp.step = 'any';
    inp.value = String(feel[k]);
    inp.oninput = () => {
      const v = Number(inp.value);
      if (Number.isFinite(v)) feel[k] = v;
    };
    // Keep typing in the panel from steering the player.
    inp.onkeydown = (e) => e.stopPropagation();
    row.append(name, inp);
    box.appendChild(row);
    inputs.set(k, inp);
  }
  box.addEventListener('pointerdown', (e) => e.stopPropagation());
  root.appendChild(box);
  return {
    rows: inputs.size,
    setStats(text) {
      stats.textContent = text;
    },
  };
}
