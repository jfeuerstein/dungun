/**
 * The reserved colour: enemy telegraphs own red-orange (hue 0°–35° at HSL saturation above 0.5,
 * docs/ART.md). No player effect, trophy, quirk, UI accent or model palette role may use it, so a
 * chaotic build never looks like danger and danger never hides in a build.
 */
import { describe, expect, it } from 'vitest';
import { QUIRKS } from '../../src/content/quirks';
import { TROPHIES } from '../../src/content/trophies';
import { FX, TELEGRAPH_COLOR } from '../../src/render/fxView';
import { UI } from '../../src/ui/dom';

const load = async <T>(spec: string): Promise<T> => (await import(/* @vite-ignore */ spec)) as T;
const fs = await load<{ readFileSync(p: URL, enc: 'utf8'): string; readdirSync(p: URL): string[] }>('node:' + 'fs');

function hsl(hex: number): { h: number; s: number; l: number } {
  const r = ((hex >> 16) & 255) / 255;
  const g = ((hex >> 8) & 255) / 255;
  const b = (hex & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h *= 60;
  return { h, s, l };
}

export function isReserved(hex: number): boolean {
  const { h, s } = hsl(hex);
  return (h <= 35 || h >= 355) && s > 0.5;
}

const parse = (c: string): number => parseInt(c.replace('#', ''), 16);

describe('the reserved telegraph colour', () => {
  it('is itself red-orange', () => {
    expect(isReserved(TELEGRAPH_COLOR)).toBe(true);
  });

  it('is used by no player effect colour', () => {
    for (const [k, c] of Object.entries(FX)) expect(isReserved(c), `FX.${k}`).toBe(false);
  });

  it('is used by no trophy or quirk', () => {
    for (const t of Object.values(TROPHIES)) expect(isReserved(t.color), t.id).toBe(false);
    for (const q of Object.values(QUIRKS)) expect(isReserved(q.accent), q.id).toBe(false);
  });

  it('is used by no UI colour', () => {
    for (const [k, c] of Object.entries(UI)) expect(isReserved(parse(c)), `UI.${k}`).toBe(false);
  });

  it('is used by no model palette role', () => {
    const dir = new URL('../../assets/models/', import.meta.url);
    const manifests = fs.readdirSync(dir).filter((f) => f.startsWith('manifest.') && f.endsWith('.json'));
    expect(manifests.length).toBeGreaterThan(0);
    for (const f of manifests) {
      const list = JSON.parse(fs.readFileSync(new URL(f, dir), 'utf8')) as { name: string; roles: Record<string, string> }[];
      for (const m of list) for (const [role, c] of Object.entries(m.roles)) expect(isReserved(parse(c)), `${m.name}.${role}`).toBe(false);
    }
  });
});
