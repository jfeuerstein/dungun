/**
 * Haptics on iPhone, best effort. Safari has no vibration API, but since iOS 18 a checkbox with the
 * `switch` attribute plays the system selection tick when it toggles, and clicking its <label> from
 * script toggles it. Whether the tick is felt outside a direct touch differs between iOS versions,
 * so this is a spike to confirm on the phone (docs/PLAYTEST.md). Elsewhere it uses
 * `navigator.vibrate` where that exists (Android), and is silent otherwise.
 *
 * Ticks are rate-limited: a storm of hits is one tick, not a buzz.
 */

export interface Haptics {
  /** One light tick. `strong` plays two ticks close together (slams, getting hit). */
  tick(strong?: boolean): void;
  readonly kind: 'ios-switch' | 'vibrate' | 'none';
}

const MIN_GAP_MS = 70;

export function createHaptics(enabled: () => boolean): Haptics {
  const ua = navigator.userAgent;
  const iphone = /iPhone|iPod/.test(ua);
  let last = 0;
  const gap = (): boolean => {
    const now = performance.now();
    if (now - last < MIN_GAP_MS) return false;
    last = now;
    return true;
  };
  if (iphone) {
    const label = document.createElement('label');
    label.setAttribute('aria-hidden', 'true');
    label.style.cssText = 'position:fixed;left:-200px;top:0;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.setAttribute('switch', '');
    input.tabIndex = -1;
    label.appendChild(input);
    document.body.appendChild(label);
    return {
      kind: 'ios-switch',
      tick(strong = false) {
        if (!enabled() || !gap()) return;
        label.click();
        if (strong) setTimeout(() => label.click(), 45);
      },
    };
  }
  if (typeof navigator.vibrate === 'function') {
    return {
      kind: 'vibrate',
      tick(strong = false) {
        if (!enabled() || !gap()) return;
        const nav = navigator as Navigator & { userActivation?: { hasBeenActive: boolean } };
        if (nav.userActivation && !nav.userActivation.hasBeenActive) return;
        try {
          navigator.vibrate(strong ? [18, 30, 18] : 10);
        } catch (_e) {
          /* refused without a gesture */
        }
      },
    };
  }
  return { kind: 'none', tick() {} };
}
