/**
 * Boot and the main loop: a fixed 60 Hz sim stepped from requestAnimationFrame with an accumulator
 * (rendering interpolates, so feel is the same at 30, 60 or 120 Hz), or stepped by the test harness
 * under `?e2e`. Wires touch and keys into the gesture recogniser, the title screen, the rotate card,
 * the update ticket and the debug panel.
 */
import { createAudio } from '../audio/engine';
import { FRAME_ORDER, FRAMES } from '../content/frames';
import { FEEL_LAB, ROOMS } from '../content/rooms';
import { Gestures } from '../input/gestures';
import { DT, feel } from '../sim/constants';
import { loadModels, modelSource, setForceStandins } from '../render/models';
import { ROOM_MODELS } from '../render/roomView';
import { createView } from '../render/view';
import { el, injectStyles } from '../ui/dom';
import { Hud } from '../ui/hud';
import { RotateCard, rotateShown } from '../ui/rotate';
import { Sandbox } from '../ui/sandbox';
import { BUILDS } from '../content/builds';
import { HOLLOWS_ROSTER } from '../content/monsters';
import { botInput } from './bot';
import { createHaptics } from './haptics';
import { createDebugPanel, type DebugPanel } from './debugPanel';
import { parseParams } from './params';
import { appVersion, createPwa } from './pwa';
import { installHook, type HdPerfStats } from './testHook';
import { createWorld, type World } from './world';

/** At most this many sim steps per rendered frame (a long stall does not fast-forward the game). */
const MAX_STEPS_PER_FRAME = 5;

const MODELS = [...ROOM_MODELS, 'player', 'longbow', 'dagger', 'warhammer', 'gloop', 'stringer', 'shellback', 'wisp', 'boomtoad', 'sparkeel'];

async function boot(): Promise<void> {
  const params = parseParams(location.search);
  injectStyles();
  const canvas = document.getElementById('game') as HTMLCanvasElement;
  const uiRoot = document.getElementById('ui') as HTMLElement;
  uiRoot.classList.add('hd-root');

  const view = createView(canvas);
  view.ink.enabled = !params.noink;
  const audio = createAudio({ muted: params.mute });
  // Starts as soon as the first touch unlocks audio and the loop has decoded.
  audio.music('hollows_explore');
  const haptics = createHaptics(() => !params.nohaptics && !params.e2e);
  setForceStandins(params.standins);
  await loadModels(MODELS);

  const roomDef = ROOMS.find((r) => r.id === params.room) ?? FEEL_LAB;
  let frameId = params.frame && FRAMES[params.frame] ? params.frame : 'longbow';
  const startBuild = params.build ? BUILDS.find((b) => b.id === params.build) : undefined;
  if (startBuild) frameId = startBuild.loadout.frame;
  // The perf run plays the busiest build there is.
  const perfBuild = BUILDS.find((b) => b.id === 'pinball');
  const roster = params.roster ? params.roster.split(',').filter((k) => HOLLOWS_ROSTER.includes(k as (typeof HOLLOWS_ROSTER)[number])) : [...HOLLOWS_ROSTER];
  const makeWorld = (): World =>
    createWorld(view, audio, haptics, uiRoot, {
      seed: params.seed,
      room: roomDef,
      frame: frameId,
      loadout: params.perf ? perfBuild?.loadout : startBuild?.loadout,
      waves: true,
      roster: roster.length ? roster : [...HOLLOWS_ROSTER],
      perf: params.perf,
    });
  let world: World = makeWorld();

  const gestures = new Gestures();
  const hud = new Hud(uiRoot);
  const showFrameName = (): void => hud.setFrameName(params.blind ? 'SWAP' : (FRAMES[frameId].name.split(' ').pop() ?? '').toUpperCase());
  showFrameName();
  hud.frameChip.addEventListener('click', (e) => {
    e.stopPropagation();
    const i = FRAME_ORDER.indexOf(frameId as (typeof FRAME_ORDER)[number]);
    // Blind test: a random other frame, so the tester cannot count taps.
    const step = params.blind ? 1 + Math.floor(Math.random() * (FRAME_ORDER.length - 1)) : 1;
    frameId = FRAME_ORDER[(i + step) % FRAME_ORDER.length];
    world.setFrame(frameId);
    showFrameName();
  });
  hud.frameChip.addEventListener('pointerdown', (e) => e.stopPropagation());
  let sandboxOpen = false;
  const sandbox = new Sandbox(
    (l) => {
      frameId = l.frame;
      world.setLoadout(l);
      showFrameName();
    },
    (open) => {
      sandboxOpen = open;
      if (open) gestures.cancel();
    },
  );
  uiRoot.appendChild(sandbox.el);
  hud.buildChip.addEventListener('click', (e) => {
    e.stopPropagation();
    sandbox.open(world.sim.combat.loadout);
  });
  hud.buildChip.addEventListener('pointerdown', (e) => e.stopPropagation());
  const rotate = new RotateCard();
  uiRoot.appendChild(rotate.el);
  let screen: 'title' | 'play' = params.play ? 'play' : 'title';
  let paused = false;

  // --- Title screen ---
  const title = el('div', 'hd-screen');
  title.append(
    el('div', 'hd-title', 'HOLLOWDELVE'),
    el('div', 'hd-sub', 'Kill it, take its trick, become something nobody else has built.'),
  );
  const start = el('button', 'hd-btn gold', 'DELVE');
  title.append(start, el('div', 'hd-hint', 'Drag to move · flick to dodge'), el('div', 'hd-hint', `v${appVersion()}`));
  uiRoot.appendChild(title);
  const showScreen = (s: typeof screen): void => {
    screen = s;
    title.style.display = s === 'title' ? '' : 'none';
    hud.visible = s === 'play';
  };
  start.addEventListener('click', () => {
    audio.unlock();
    showScreen('play');
  });
  showScreen(screen);

  // --- Update ticket ---
  const ticket = el('div', 'hd-ticket');
  const reload = el('button', 'hd-btn', 'NEW VERSION · RELOAD');
  reload.dataset.hd = 'updateReload';
  ticket.appendChild(reload);
  uiRoot.appendChild(ticket);
  const pwa = createPwa({
    e2e: params.e2e,
    sw: params.sw,
    onChange: () => ticket.classList.toggle('on', pwa.updateReady),
  });
  reload.addEventListener('click', () => pwa.applyUpdate());

  // --- Debug panel ---
  let debug: DebugPanel | null = null;
  if (params.debug) {
    debug = createDebugPanel(uiRoot, [
      {
        label: 'ROOM',
        run: () => {
          world.dispose();
          world = makeWorld();
        },
      },
    ]);
  }

  // --- Input ---
  const toCss = (e: PointerEvent): { x: number; y: number } => {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  window.addEventListener('pointerdown', (e) => {
    audio.unlock();
    if (screen !== 'play') return;
    const p = toCss(e);
    gestures.down(e.pointerId, p.x, p.y);
  });
  window.addEventListener('pointermove', (e) => {
    const p = toCss(e);
    gestures.move(e.pointerId, p.x, p.y);
  });
  const lift = (e: PointerEvent): void => {
    const p = toCss(e);
    gestures.up(e.pointerId, p.x, p.y);
  };
  window.addEventListener('pointerup', lift);
  window.addEventListener('pointercancel', lift);
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
    if (screen === 'title' && (e.code === 'Space' || e.code === 'Enter')) {
      audio.unlock();
      showScreen('play');
      return;
    }
    gestures.key(e.code, true);
  });
  window.addEventListener('keyup', (e) => gestures.key(e.code, false));
  // iOS: no long-press callouts, no double-tap zoom, no rubber-band scroll.
  for (const ev of ['touchstart', 'touchmove', 'gesturestart', 'dblclick', 'contextmenu']) {
    document.addEventListener(ev, (e) => {
      if ((e.target as HTMLElement | null)?.closest?.('.hd-debug, button')) return;
      e.preventDefault();
    }, { passive: false });
  }

  const coarse = window.matchMedia?.('(pointer: coarse)').matches === true;
  const onResize = (): void => {
    view.resize();
    gestures.setViewport(view.width, view.height);
    const sideways = rotateShown(view.width, view.height, coarse);
    rotate.shown = sideways;
    paused = sideways;
  };
  window.addEventListener('resize', onResize);
  window.addEventListener('orientationchange', onResize);
  onResize();
  document.addEventListener('visibilitychange', () => {
    const hidden = document.visibilityState !== 'visible';
    audio.setHidden(hidden);
    if (hidden) gestures.cancel();
  });

  // --- Loop ---
  const stats: HdPerfStats = { frames: 0, workMs: [], drawCalls: 0, triangles: 0, stepMs: [] };
  const eventLog: string[] = [];
  const stepOnce = (): void => {
    let input = gestures.sample();
    if (params.bot) input = botInput(world.sim.tick, input);
    const t0 = performance.now();
    if (screen === 'play' && !paused && !sandboxOpen) world.step(input);
    stats.stepMs?.push(performance.now() - t0);
    for (const e of world.sim.events) eventLog.push(e.type);
  };
  const renderFrame = (alpha: number, dt: number): void => {
    const p = world.sim.player;
    hud.update(p.hp, p.maxHp, 1 - p.dodgeCd / feel.DODGE_COOLDOWN, gestures.stick, feel.STICK_RADIUS_PX);
    world.render(alpha, dt);
    const info = view.info();
    stats.drawCalls = info.calls;
    stats.triangles = info.triangles;
    if (debug) {
      const pl = world.sim.player;
      debug.setStats(`tick ${world.sim.tick}  calls ${info.calls}  tris ${info.triangles}\npos ${pl.x.toFixed(2)}, ${pl.z.toFixed(2)}  flicks ${gestures.flicks}\nshots ${world.sim.combat.liveProjectiles}  wave ${world.sim.wave}`);
    }
  };

  let acc = 0;
  let last = performance.now();
  const frame = (now: number): void => {
    const t0 = performance.now();
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    acc += dt;
    let steps = 0;
    while (acc >= DT && steps < MAX_STEPS_PER_FRAME) {
      stepOnce();
      acc -= DT;
      steps++;
    }
    if (steps === MAX_STEPS_PER_FRAME) acc = 0;
    renderFrame(acc / DT, dt);
    stats.frames++;
    stats.workMs.push(performance.now() - t0);
    requestAnimationFrame(frame);
  };

  installHook({
    ready: true,
    manual: params.e2e,
    advance(ticks) {
      for (let i = 0; i < ticks; i++) stepOnce();
      renderFrame(1, ticks * DT);
    },
    state() {
      const p = world.sim.player;
      const models: Record<string, 'glb' | 'standin'> = {};
      for (const [k, v] of modelSource) models[k] = v;
      const out = {
        tick: world.sim.tick,
        screen,
        x: p.x,
        z: p.z,
        vx: p.vx,
        vz: p.vz,
        facing: p.facing,
        hp: p.hp,
        frame: world.sim.combat.frame.id,
        sockets: [world.sim.combat.loadout.weapon[0], world.sim.combat.loadout.weapon[1], world.sim.combat.loadout.armor, world.sim.combat.loadout.boots].map((x) => x?.trophy ?? ''),
        sandbox: sandboxOpen,
        enemies: world.sim.combat.enemies.filter((e) => e.alive && !e.dummy).length,
        projectiles: world.sim.combat.liveProjectiles,
        wave: world.sim.wave,
        dodging: p.dodgeT > 0,
        dodgeCd: p.dodgeCd,
        events: eventLog.splice(0),
        flicks: gestures.flicks,
        stick: gestures.stick.active,
        feelRows: debug?.rows ?? 0,
        models,
        audio: { running: audio.running, loaded: audio.loaded },
        ui: { updateOffered: pwa.updateReady, swState: pwa.swState },
      };
      return out;
    },
    stats() {
      return stats;
    },
    resetStats() {
      stats.frames = 0;
      stats.workMs.length = 0;
      if (stats.stepMs) stats.stepMs.length = 0;
    },
  });

  if (!params.e2e) requestAnimationFrame(frame);
  else renderFrame(1, 0);
}

boot().catch((e: unknown) => {
  const msg = e instanceof Error ? e.message : String(e);
  const box = document.createElement('pre');
  box.style.cssText = 'position:fixed;inset:0;margin:0;padding:24px;color:#efe6d2;background:#16141c;white-space:pre-wrap;font:14px monospace';
  box.textContent = `Hollowdelve failed to start:\n${msg}`;
  document.body.appendChild(box);
});
