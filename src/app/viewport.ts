/**
 * Home-screen layout on iOS. Installed to the home screen (black-translucent status bar,
 * `viewport-fit=cover`), some iOS versions lay the page out a status bar's height shorter than the
 * screen: `100%`, `innerHeight` and `100dvh` stop short of the bottom, which leaves a bare band there,
 * while `100vh` still reaches it; and `env(safe-area-inset-top)` can read 0, so the top of the HUD
 * slides under the status bar or the Dynamic Island (WebKit bugs 237961, 254868, 301994).
 *
 * So in standalone mode the full-screen layers (html, body, the canvas, the overlay) are at least
 * `100vh` tall (index.html, keyed on the `hd-standalone` class), and on iOS the top inset is at least
 * the measured shortfall (`--hd-sat-min`, read by `--hd-sat` in the overlay's stylesheet). Where iOS
 * gets it right the shortfall is 0 and nothing changes; outside standalone mode nothing changes.
 */

export interface ViewportProbe {
  /** iOS home-screen app (`navigator.standalone`). */
  iosStandalone: boolean;
  /** Any installed display mode (standalone or fullscreen). */
  standalone: boolean;
  /** The layout viewport's height, CSS px (`innerHeight`). */
  innerHeight: number;
  /** The height of a `100vh` box, CSS px. */
  fullHeight: number;
  portrait: boolean;
}

export interface ViewportFix {
  /** Stretch the full-screen layers to `max(100%, 100vh)`. */
  standalone: boolean;
  /** Lower bound for the top safe-area inset, CSS px. */
  topInsetMin: number;
}

/** No status bar is taller than this (CSS px); a bigger shortfall is something else, left alone. */
export const MAX_STATUS_BAR_PX = 80;

/** Pure: what to change for a measured viewport. */
export function viewportFix(p: ViewportProbe): ViewportFix {
  const gap = Math.round(p.fullHeight - p.innerHeight);
  const topInsetMin = p.iosStandalone && p.portrait && gap > 0 && gap <= MAX_STATUS_BAR_PX ? gap : 0;
  return { standalone: p.standalone, topInsetMin };
}

let probe: HTMLDivElement | null = null;

/** Measure and apply; call at boot and on every resize, before the canvas is measured. */
export function applyViewportFix(): ViewportFix {
  const nav = navigator as Navigator & { standalone?: boolean };
  const media = (q: string): boolean => window.matchMedia?.(q).matches === true;
  const iosStandalone = nav.standalone === true;
  const standalone = iosStandalone || media('(display-mode: standalone)') || media('(display-mode: fullscreen)');
  if (!probe) {
    probe = document.createElement('div');
    probe.setAttribute('aria-hidden', 'true');
    probe.style.cssText = 'position:fixed;left:0;top:0;width:0;height:100vh;visibility:hidden;pointer-events:none';
    document.body.appendChild(probe);
  }
  const fix = viewportFix({
    iosStandalone,
    standalone,
    innerHeight: window.innerHeight,
    fullHeight: probe.getBoundingClientRect().height,
    portrait: window.innerWidth <= window.innerHeight,
  });
  const root = document.documentElement;
  root.classList.toggle('hd-standalone', fix.standalone);
  root.style.setProperty('--hd-sat-min', `${fix.topInsetMin}px`);
  return fix;
}
