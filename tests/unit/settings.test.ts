import { describe, expect, it } from 'vitest';
import { cleanSettings, DEFAULT_SETTINGS, FrameWatch, lowerScale } from '../../src/app/settings';

describe('settings', () => {
  it('cleans anything into valid settings', () => {
    expect(cleanSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(cleanSettings({ shake: 5, flash: -1, sfx: 'loud', scale: 3, haptics: 'yes' })).toEqual({ ...DEFAULT_SETTINGS, shake: 1, flash: 0 });
    expect(cleanSettings({ shake: 0.3, scale: 1.25, ink: false }).scale).toBe(1.25);
    expect(cleanSettings({ hand: 'left' }).hand).toBe('left');
    expect(cleanSettings({ hand: 'up' }).hand).toBe('right');
  });

  it('steps the render scale down to a floor', () => {
    expect(lowerScale(2)).toBe(1.5);
    expect(lowerScale(1.5)).toBe(1.25);
    expect(lowerScale(1.25)).toBeNull();
  });

  it('asks for less sharpness only after seconds of long frames, then waits', () => {
    const w = new FrameWatch(24, 3);
    let asked = 0;
    for (let i = 0; i < 60 * 10; i++) if (w.frame(1 / 60)) asked++;
    expect(asked).toBe(0);
    for (let i = 0; i < 30 * 8; i++) if (w.frame(1 / 30)) asked++;
    expect(asked).toBe(1);
  });
});
