import { describe, expect, it } from 'vitest';
import { MAX_STATUS_BAR_PX, viewportFix } from '../../src/app/viewport';

// An iPhone 16 Pro: 874 px tall, a 62 px status bar.
const PHONE = { innerHeight: 874, fullHeight: 874, portrait: true };

describe('home-screen viewport fix', () => {
  it('home screen, laid out a status bar short: the HUD keeps the status bar clear and the layers stretch', () => {
    const fix = viewportFix({ ...PHONE, iosStandalone: true, standalone: true, innerHeight: 812 });
    expect(fix).toEqual({ standalone: true, topInsetMin: 62 });
  });

  it('home screen, laid out right: the top inset is left to iOS', () => {
    expect(viewportFix({ ...PHONE, iosStandalone: true, standalone: true })).toEqual({ standalone: true, topInsetMin: 0 });
  });

  it('a Safari tab changes nothing, even with its toolbar taking height', () => {
    const fix = viewportFix({ ...PHONE, iosStandalone: false, standalone: false, innerHeight: 760 });
    expect(fix).toEqual({ standalone: false, topInsetMin: 0 });
  });

  it('an installed app on another platform stretches but keeps its own insets', () => {
    const fix = viewportFix({ ...PHONE, iosStandalone: false, standalone: true, innerHeight: 830 });
    expect(fix).toEqual({ standalone: true, topInsetMin: 0 });
  });

  it('sideways, or a shortfall no status bar explains, leaves the inset alone', () => {
    expect(viewportFix({ ...PHONE, iosStandalone: true, standalone: true, innerHeight: 812, portrait: false }).topInsetMin).toBe(0);
    const keyboard = viewportFix({ ...PHONE, iosStandalone: true, standalone: true, innerHeight: 874 - MAX_STATUS_BAR_PX - 1 });
    expect(keyboard.topInsetMin).toBe(0);
  });
});
