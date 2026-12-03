/** DOM helpers and the overlay's stylesheet (one place, injected once). */

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

/** Overlay colours: the ink, bone and gold of the look; telegraph red-orange is never used here. */
export const UI = {
  ink: '#16141c',
  ink2: '#2a2630',
  bone: '#efe6d2',
  bone2: '#c9bfb5',
  gold: '#e3b54a',
  teal: '#7fc8b0',
  plum: '#5a5468',
  violet: '#b48ae8',
};

const CSS = `
:root { --hd-sat: max(env(safe-area-inset-top, 0px), var(--hd-sat-min, 0px)); }
.hd-root { position: fixed; inset: 0; pointer-events: none; font-family: ui-rounded, "SF Pro Rounded", system-ui, -apple-system, sans-serif; color: ${UI.bone}; }
.hd-root * { box-sizing: border-box; }
.hd-safe { position: absolute; inset: var(--hd-sat) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left); }
.hd-hud { position: absolute; left: 10px; right: 10px; top: 10px; display: flex; align-items: center; gap: 6px; }
.hd-hearts { display: flex; gap: 4px; margin-right: auto; }
.hd-root.left .hd-hud { flex-direction: row-reverse; }
.hd-root.left .hd-hearts { margin-right: 0; margin-left: auto; }
.hd-root.left .hd-sheet-head { flex-direction: row-reverse; }
.hd-heart { width: 15px; height: 14px; background: ${UI.bone}; border: 2px solid ${UI.ink}; border-radius: 3px 3px 9px 9px; box-shadow: 0 2px 0 ${UI.ink}; }
.hd-heart.empty { background: ${UI.ink2}; }
.hd-chip { white-space: nowrap; pointer-events: auto; background: ${UI.ink}; color: ${UI.bone}; border: 2px solid ${UI.bone2}; border-radius: 9px; padding: 5px 8px; font: inherit; font-weight: 800; font-size: 12px; letter-spacing: 0.05em; box-shadow: 0 2px 0 ${UI.ink}; }
.hd-dodge { flex: 0 0 auto; width: 32px; height: 32px; border-radius: 50%; border: 2px solid ${UI.ink}; background: conic-gradient(${UI.teal} var(--k, 360deg), ${UI.ink2} 0); box-shadow: 0 2px 0 ${UI.ink}; }
.hd-dodge.ready { background: ${UI.teal}; }
.hd-stick { position: absolute; width: 112px; height: 112px; margin: -56px 0 0 -56px; border-radius: 50%; border: 2px solid rgba(239,230,210,0.28); background: rgba(22,20,28,0.18); display: none; }
.hd-stick.on { display: block; }
.hd-knob { position: absolute; left: 50%; top: 50%; width: 44px; height: 44px; margin: -22px 0 0 -22px; border-radius: 50%; background: rgba(239,230,210,0.55); border: 2px solid ${UI.ink}; }
.hd-tag { display: inline-block; background: ${UI.ink}; color: ${UI.bone}; border: 2px solid ${UI.bone}; border-radius: 10px; padding: 8px 14px; font-weight: 800; letter-spacing: 0.04em; box-shadow: 0 3px 0 ${UI.ink}; }
.hd-btn { pointer-events: auto; cursor: pointer; user-select: none; -webkit-user-select: none; background: ${UI.bone}; color: ${UI.ink}; border: 3px solid ${UI.ink}; border-radius: 12px; padding: 12px 22px; font: inherit; font-weight: 900; font-size: 18px; letter-spacing: 0.06em; box-shadow: 0 4px 0 ${UI.ink}; }
.hd-btn:active { transform: translateY(2px); box-shadow: 0 2px 0 ${UI.ink}; }
.hd-btn.gold { background: ${UI.gold}; }
.hd-screen { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 18px; pointer-events: auto; background: radial-gradient(ellipse at 50% 40%, rgba(42,38,48,0.55), rgba(22,20,28,0.92)); text-align: center; padding: 24px; }
.hd-title { font-size: 44px; font-weight: 900; letter-spacing: 0.08em; color: ${UI.bone}; text-shadow: 0 3px 0 ${UI.ink}, 0 0 24px rgba(127,200,176,0.25); }
.hd-sub { font-size: 15px; color: ${UI.bone2}; max-width: 300px; line-height: 1.4; }
.hd-hint { font-size: 13px; color: ${UI.bone2}; opacity: 0.85; }
.hd-rotate { position: absolute; inset: 0; display: none; align-items: center; justify-content: center; background: ${UI.ink}; pointer-events: auto; z-index: 20; }
.hd-rotate.on { display: flex; }
.hd-ticket { position: absolute; left: 50%; bottom: calc(18px + env(safe-area-inset-bottom)); transform: translateX(-50%); pointer-events: auto; display: none; align-items: center; gap: 10px; }
.hd-ticket.on { display: flex; }
.hd-sheet-wrap { position: absolute; inset: 0; display: none; align-items: flex-end; background: rgba(22,20,28,0.55); pointer-events: auto; z-index: 10; }
.hd-sheet-wrap.on { display: flex; }
.hd-sheet { width: 100%; max-height: 82vh; display: flex; flex-direction: column; background: ${UI.ink}; border-top: 3px solid ${UI.bone2}; border-radius: 18px 18px 0 0; padding-bottom: env(safe-area-inset-bottom); }
.hd-sheet-head { display: flex; align-items: center; justify-content: space-between; padding: 12px 14px 6px; }
.hd-sheet-title { font-weight: 900; font-size: 18px; letter-spacing: 0.06em; }
.hd-sheet-body { overflow-y: auto; padding: 0 0 8px; -webkit-overflow-scrolling: touch; touch-action: pan-y; }
.hd-sheet-foot { padding: 10px 14px 12px; display: flex; justify-content: center; }
.hd-sec { font-size: 12px; font-weight: 800; letter-spacing: 0.08em; text-transform: uppercase; color: ${UI.bone2}; padding: 10px 14px 4px; }
.hd-row { display: flex; gap: 8px; overflow-x: auto; padding: 2px 14px 4px; touch-action: pan-x; scrollbar-width: none; }
.hd-row.wrap { flex-wrap: wrap; overflow-x: visible; }
.hd-tile { flex: 0 0 auto; min-width: 74px; background: ${UI.ink2}; color: ${UI.bone}; border: 2px solid ${UI.plum}; border-radius: 12px; padding: 10px 10px; font: inherit; text-align: left; }
.hd-tile.on { border-color: ${UI.gold}; background: #3a3426; }
.hd-tile.wide { min-width: 128px; }
.hd-tile.small { min-width: 0; padding: 7px 9px; }
.hd-tile-name { font-weight: 800; font-size: 14px; display: flex; align-items: center; gap: 6px; }
.hd-tile-sub { font-size: 11px; color: ${UI.bone2}; margin-top: 2px; }
.hd-dot { display: inline-block; width: 10px; height: 10px; border-radius: 50%; border: 1.5px solid ${UI.ink}; }
.hd-pitch { font-size: 12px; color: ${UI.bone2}; padding: 2px 14px 2px; min-height: 16px; line-height: 1.35; }
.hd-btn.small { font-size: 13px; padding: 7px 12px; box-shadow: 0 3px 0 ${UI.ink}; }
.hd-tile.socket { min-width: calc(50% - 4px); flex: 1 1 calc(50% - 4px); }
.hd-effect { color: ${UI.bone}; margin: 3px 0; line-height: 1.3; }
.hd-new { background: ${UI.gold}; color: ${UI.ink}; font-weight: 900; font-size: 12px; border-radius: 6px; padding: 3px 7px; }
.hd-banner { position: absolute; left: 0; right: 0; top: 22%; text-align: center; opacity: 0; transition: opacity 0.35s; pointer-events: none; }
.hd-banner.on { opacity: 1; }
.hd-banner-title { font-size: 26px; font-weight: 900; letter-spacing: 0.08em; text-shadow: 0 3px 0 ${UI.ink}, 0 0 18px rgba(22,20,28,0.9); }
.hd-banner-sub { font-size: 14px; color: ${UI.bone2}; text-shadow: 0 2px 0 ${UI.ink}; margin-top: 4px; }
.hd-bossbar { position: absolute; left: 14px; right: 14px; top: calc(52px + var(--hd-sat)); display: none; }
.hd-bossbar.on { display: block; }
.hd-bossname { font-size: 12px; font-weight: 900; letter-spacing: 0.12em; text-align: center; text-shadow: 0 2px 0 ${UI.ink}; margin-bottom: 3px; }
.hd-bosstrack { height: 10px; background: ${UI.ink}; border: 2px solid ${UI.bone2}; border-radius: 6px; overflow: hidden; }
.hd-bossfill { height: 100%; width: 100%; background: ${UI.violet}; transition: width 0.15s; }
.hd-title.small { font-size: 30px; }
.hd-summary { display: flex; flex-direction: column; align-items: center; gap: 8px; max-width: 360px; }
.hd-rest { position: absolute; left: 50%; bottom: calc(26% + env(safe-area-inset-bottom)); transform: translateX(-50%); display: none; pointer-events: auto; }
.hd-rest.on { display: block; }
.hd-fade { position: absolute; inset: 0; background: ${UI.ink}; opacity: 0; pointer-events: none; transition: opacity 0.28s; }
.hd-fade.on { opacity: 1; transition: none; }
.hd-hintline { position: absolute; left: 16px; right: 16px; bottom: calc(14% + env(safe-area-inset-bottom)); text-align: center; font-size: 15px; font-weight: 800; color: ${UI.bone}; text-shadow: 0 2px 0 ${UI.ink}, 0 0 12px rgba(22,20,28,0.9); opacity: 0; transition: opacity 0.4s; pointer-events: none; }
.hd-hintline.on { opacity: 1; }
.hd-camp { justify-content: flex-start; padding: calc(14px + var(--hd-sat)) 0 0; gap: 6px; background: linear-gradient(to bottom, rgba(22,20,28,0.7), rgba(22,20,28,0) 16%, rgba(22,20,28,0) 100%); }
.hd-camphead { display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 0 14px; text-shadow: 0 2px 0 ${UI.ink}, 0 0 10px ${UI.ink}; }
.hd-camphead .hd-sub { font-size: 13px; max-width: 340px; }
.hd-camppanel { margin-top: auto; width: 100%; max-width: 520px; max-height: 63%; display: flex; flex-direction: column; gap: 4px; background: rgba(22,20,28,0.95); border-top: 3px solid ${UI.bone2}; border-radius: 18px 18px 0 0; padding: 10px 0 calc(10px + env(safe-area-inset-bottom)); }
.hd-camptabs { justify-content: center; flex: 0 0 auto; }
.hd-campbody { flex: 1 1 auto; min-height: 0; width: 100%; overflow-y: auto; -webkit-overflow-scrolling: touch; touch-action: pan-y; text-align: left; }
.hd-campfoot { display: flex; gap: 10px; align-items: center; justify-content: center; padding-top: 8px; flex: 0 0 auto; }
.hd-codex { margin: 6px 14px; padding: 10px; background: ${UI.ink2}; border: 2px solid ${UI.plum}; border-radius: 12px; display: flex; flex-direction: column; gap: 3px; }
.hd-relic { pointer-events: none; color: #f0b8c8; border-color: #d43a6a; }
.hd-setrow { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 6px 14px; font-weight: 700; }
.hd-setrow input[type=range] { flex: 0 0 55%; accent-color: ${UI.gold}; }
.hd-pause { z-index: 12; }
.hd-installhint { font-size: 13px; color: ${UI.gold}; text-align: center; padding: 0 18px; }
.hd-debug { position: absolute; right: 6px; top: 50px; width: 230px; max-height: 70vh; overflow: auto; pointer-events: auto; background: rgba(22,20,28,0.92); border: 1px solid ${UI.plum}; border-radius: 8px; font: 11px ui-monospace, Menlo, monospace; padding: 6px; touch-action: pan-y; }
.hd-debug label { display: grid; grid-template-columns: 1fr 70px; gap: 4px; align-items: center; margin: 2px 0; }
.hd-debug input { width: 70px; font: inherit; background: ${UI.ink2}; color: ${UI.bone}; border: 1px solid ${UI.plum}; border-radius: 3px; }
.hd-debug .row { display: flex; gap: 4px; flex-wrap: wrap; margin: 4px 0; }
.hd-debug button { font: inherit; background: ${UI.plum}; color: ${UI.bone}; border: 0; border-radius: 3px; padding: 4px 6px; }
.hd-debug .stat { color: ${UI.teal}; white-space: pre; }
`;

let injected = false;
export function injectStyles(): void {
  if (injected) return;
  injected = true;
  const s = document.createElement('style');
  s.textContent = CSS;
  document.head.appendChild(s);
}
