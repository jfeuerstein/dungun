/**
 * Boot and the main loop: a fixed 60 Hz sim stepped from requestAnimationFrame with an accumulator
 * (rendering interpolates, so feel is the same at 30, 60 or 120 Hz), or stepped by the test harness
 * under `?e2e`.
 *
 * Two modes: a run (the game: floors, drops, campfires, the Spore Queen) and the feel lab (endless
 * waves, the frame chip and the loadout sandbox). The title screen picks a weapon and starts a run;
 * FEEL LAB opens the lab. Wires touch and keys into the gesture recogniser, and every overlay: HUD,
 * drop card, campfire, banners, boss bar, the surface-or-delve card, the run summary, the rotate card,
 * the update ticket and the debug panel.
 */
import { createAudio } from '../audio/engine';
import { BUILDS } from '../content/builds';
import { RELICS } from '../content/relics';
import { FRAME_ORDER, FRAMES } from '../content/frames';
import { HOLLOWS_ROSTER } from '../content/monsters';
import { TROPHIES } from '../content/trophies';
import { FEEL_LAB, ROOMS, campRoomFor } from '../content/rooms';
import { Gestures } from '../input/gestures';
import { DT, feel } from '../sim/constants';
import type { Loadout } from '../sim/combat/loadout';
import { beginRun, endRun, unlocks, type SaveData } from '../sim/meta';
import { BOSS_FLOOR, type SocketKey } from '../sim/run';
import type { SimEvent } from '../sim/types';
import { loadModels, modelSource, setForceStandins } from '../render/models';
import { ROOM_MODELS } from '../render/roomView';
import { createView } from '../render/view';
import { el, injectStyles } from '../ui/dom';
import { Hud } from '../ui/hud';
import { RotateCard, rotateShown } from '../ui/rotate';
import { Banner, BossBar, CampfireSheet, ChoiceCard, DropCard, Summary } from '../ui/runUi';
import { Camp } from '../ui/camp';
import { PauseSheet, SettingsSheet } from '../ui/menus';
import { COMFORT } from '../render/look';
import { Sandbox } from '../ui/sandbox';
import { botInput } from './bot';
import { createDebugPanel, type DebugPanel } from './debugPanel';
import { createHaptics } from './haptics';
import { parseParams } from './params';
import { appVersion, createPwa } from './pwa';
import { RunBot } from './runBot';
import { createSaveStore } from './save';
import { FrameWatch, loadSettings, lowerScale, storeSettings, type Settings } from './settings';
import { installHook, type HdPerfStats, type HdTestState } from './testHook';
import { applyViewportFix } from './viewport';
import { createWorld, type World } from './world';

/** At most this many sim steps per rendered frame (a long stall does not fast-forward the game). */
const MAX_STEPS_PER_FRAME = 5;

const MODELS = [
  ...ROOM_MODELS,
  'trophy_drop',
  'player',
  'longbow',
  'dagger',
  'warhammer',
  'gloop',
  'stringer',
  'shellback',
  'wisp',
  'boomtoad',
  'sparkeel',
  'sporequeen',
];

type Mode = 'run' | 'lab' | 'camp';

const STORE_FRAME = 'hd.frame';
const readStore = (k: string): string | null => {
  try {
    return localStorage.getItem(k);
  } catch (_e) {
    return null;
  }
};
const writeStore = (k: string, v: string): void => {
  try {
    localStorage.setItem(k, v);
  } catch (_e) {
    /* private mode: nothing to remember */
  }
};

async function boot(): Promise<void> {
  const params = parseParams(location.search);
  injectStyles();
  applyViewportFix();
  const canvas = document.getElementById('game') as HTMLCanvasElement;
  const uiRoot = document.getElementById('ui') as HTMLElement;
  uiRoot.classList.add('hd-root');

  let settings: Settings = loadSettings();
  const view = createView(canvas, params.e2e ? 2 : settings.scale);
  const audio = createAudio({ muted: params.mute });
  // Starts as soon as the first touch unlocks audio and the loop has decoded. The home camp has its
  // own tune; the feel lab plays the Hollows; a run's rooms choose theirs (world.ts).
  const modeMusic = (m: string): void => {
    if (m === 'camp') audio.music('camp');
    else if (m === 'lab') audio.music('hollows_explore');
  };
  modeMusic(params.run ? 'run' : params.play ? 'lab' : 'camp');
  const haptics = createHaptics(() => settings.haptics && !params.nohaptics && !params.e2e);
  const applySettings = (): void => {
    view.ink.enabled = settings.ink && !params.noink;
    view.cam.shakeScale = settings.shake;
    COMFORT.flash = settings.flash;
    audio.setVolumes(settings.sfx, settings.music);
    if (!params.e2e) view.setMaxPixelRatio(settings.scale);
    uiRoot.classList.toggle('left', settings.hand === 'left');
  };
  applySettings();
  const frameWatch = new FrameWatch();
  setForceStandins(params.standins);
  const store = createSaveStore({ memoryOnly: params.e2e });
  let save: SaveData = await store.load();
  if (params.e2e && params.save) save = store.importCode(params.save) ?? save;
  await loadModels(MODELS);

  const labRoom = ROOMS.find((r) => r.id === params.room) ?? FEEL_LAB;
  const stored = readStore(STORE_FRAME);
  let frameId = params.frame && FRAMES[params.frame] ? params.frame : stored && FRAMES[stored] ? stored : save.camp.frame;
  save.camp.frame = frameId;
  const startBuild = params.build ? BUILDS.find((b) => b.id === params.build) : undefined;
  if (startBuild) frameId = startBuild.loadout.frame;
  // The perf run plays the busiest build there is.
  const perfBuild = BUILDS.find((b) => b.id === 'pinball');
  const rosterParam = params.roster ? params.roster.split(',').filter((k) => HOLLOWS_ROSTER.includes(k as (typeof HOLLOWS_ROSTER)[number])) : [];
  const roster = rosterParam.length ? rosterParam : [...HOLLOWS_ROSTER];
  // ?play (and ?e2e without ?title) goes straight to the feel lab; otherwise the camp is the title.
  let mode: Mode = params.run ? 'run' : params.play ? 'lab' : 'camp';
  let runSeed = params.seed;
  /** The loadout a run starts with (taken from the camp). */
  let runLoadout: Loadout | undefined;
  const lockedSockets = (): SocketKey[] => (['w0', 'w1', 'armor', 'boots'] as const).filter((k) => !unlocks(save).sockets.includes(k));

  // UI pieces that react to sim events.
  const banner = new Banner();
  const fade = el('div', 'hd-fade');
  const hintLine = el('div', 'hd-hintline');
  /** First-run hints, in order; each clears when the player has done it. */
  const HINTS_DONE = 'hd.hints';
  let hintStage = readStore(HINTS_DONE) === '1' ? 99 : 0;
  const onEvent = (e: SimEvent): void => {
    if (e.type === 'roomEnter') {
      // A quick ink fade between rooms: the new room is built, then revealed.
      fade.classList.add('on');
      requestAnimationFrame(() => requestAnimationFrame(() => fade.classList.remove('on')));
    }
    if (hintStage === 2 && e.type === 'telegraph') hintStage = 3;
    if (hintStage === 3 && e.type === 'dodgeStart') {
      hintStage = 99;
      writeStore(HINTS_DONE, '1');
    }
    if (hintStage === 1 && e.type === 'hit') hintStage = 2;
    if (e.type === 'floor') {
      if (e.floor === BOSS_FLOOR) banner.show("THE QUEEN'S CHAMBER", e.stratum > 1 ? `Depth ${e.stratum}` : 'Fungal Hollows');
      else banner.show('FUNGAL HOLLOWS', `${e.stratum > 1 ? `Depth ${e.stratum} · ` : ''}Floor ${e.floor}`);
    } else if (e.type === 'roomClear' && world.sim.run?.room.kind === 'fight') {
      banner.show('THE WAY IS OPEN', '', 1.3);
    } else if (e.type === 'relic') {
      banner.show(RELICS[e.relic]?.name.toUpperCase() ?? 'A RELIC', RELICS[e.relic]?.text ?? '', 3.2);
    } else if (e.type === 'roomEnter' && e.kind === 'campfire') {
      banner.show('A CAMPFIRE', 'Rest, fuse, re-socket', 1.8);
    }
  };

  /** The camp wall shows your best trophies (quality, then two-trick ones first). */
  const wallColors = (): number[] =>
    [...save.wall]
      .sort((a, b) => b.quality - a.quality || Number(b.mutation !== undefined) - Number(a.mutation !== undefined))
      .map((it) => TROPHIES[it.trophy]?.color ?? 0xe4dccb);
  const makeWorld = (): World =>
    createWorld(view, audio, haptics, uiRoot, {
      seed: mode === 'run' ? runSeed : params.seed,
      room: mode === 'camp' ? campRoomFor(unlocks(save)) : labRoom,
      frame: frameId,
      loadout: mode === 'lab' ? (params.perf ? perfBuild?.loadout : startBuild?.loadout) : mode === 'run' ? runLoadout : undefined,
      waves: mode === 'lab',
      roster,
      perf: mode === 'lab' && params.perf,
      run: mode === 'run',
      runOptions: mode === 'run' ? { locked: lockedSockets(), relics: save.relics } : undefined,
      onEvent,
      wall: mode === 'camp' ? wallColors() : undefined,
    });
  let world: World = makeWorld();
  /** The camp panel covers the lower part of the screen: the camp is drawn higher. */
  const CAMP_SHIFT = 0.06;
  view.cam.setShiftUp(mode === 'camp' ? CAMP_SHIFT : 0);

  const gestures = new Gestures();
  const hud = new Hud(uiRoot);
  const showFrameName = (): void => hud.setFrameName(params.blind ? 'SWAP' : (FRAMES[frameId].name.split(' ').pop() ?? '').toUpperCase());
  showFrameName();
  hud.frameChip.addEventListener('click', (e) => {
    e.stopPropagation();
    if (mode !== 'lab') return;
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

  // --- Run overlays ---
  const bossBar = new BossBar();
  const dropCard = new DropCard();
  const campfire = new CampfireSheet(() => undefined);
  const rest = el('button', 'hd-btn gold hd-rest', 'REST');
  rest.dataset.hd = 'rest';
  rest.addEventListener('pointerdown', (e) => e.stopPropagation());
  const choice = new ChoiceCard(
    () => {
      const s = world.sim;
      s.run?.surface(s);
    },
    () => {
      const s = world.sim;
      s.run?.delve(s);
    },
  );
  choice.shown = false;
  const summary = new Summary(
    () => startRun(),
    () => {
      restart('camp');
      showScreen('title');
    },
  );
  uiRoot.append(fade, banner.el, hintLine, bossBar.el, rest, dropCard.el, campfire.el, choice.el, summary.el);
  rest.addEventListener('click', () => {
    const s = world.sim;
    const run = s.run;
    if (!run) return;
    gestures.cancel();
    campfire.open({
      heal: () => run.heal(s),
      healed: () => run.healedHere,
      fusable: () => run.fusable(s),
      fuse: (a, b) => {
        run.fuse(s, a, b);
      },
      swap: (i, k) => run.swap(s, i, k),
      loadout: () => s.combat.loadout,
      satchel: () => run.satchel,
      hp: () => [s.player.hp, s.player.maxHp],
    });
  });

  const rotate = new RotateCard();
  uiRoot.appendChild(rotate.el);
  let screen: 'title' | 'play' = params.play || params.run ? 'play' : 'title';
  let paused = false;
  let summaryShown = false;

  // --- Camp (the title screen): loadout, forge, codex, DELVE, the feel lab. ---
  const camp = new Camp(() => save, {
    delve: () => startRun(),
    lab: () => {
      restart('lab');
      audio.unlock();
      showScreen('play');
    },
    changed: () => {
      frameId = save.camp.frame;
      writeStore(STORE_FRAME, frameId);
      store.save(save);
    },
    exportSave: () => store.exportCode(save),
    importSave: (code) => {
      const next = store.importCode(code);
      if (!next) return false;
      save = next;
      store.save(save);
      return true;
    },
  });
  camp.panel.appendChild(el('div', 'hd-hint', `v${appVersion()} · drag to move · flick to dodge`));
  const gear = el('button', 'hd-btn small', 'SETTINGS');
  gear.dataset.hd = 'campSettings';
  camp.foot.appendChild(gear);
  uiRoot.appendChild(camp.el);
  const settingsSheet = new SettingsSheet(
    () => settings,
    (next) => {
      settings = next;
      storeSettings(settings);
      applySettings();
    },
    // Opened from the pause menu mid-game: back to it when done.
    () => {
      if (screen === 'play') pause.show(world.sim.run !== null);
    },
  );
  gear.addEventListener('click', () => settingsSheet.open());
  const pause = new PauseSheet(
    () => pause.hide(),
    () => {
      pause.hide();
      settingsSheet.open();
    },
    () => {
      pause.hide();
      const s = world.sim;
      if (s.run) s.run.abandon(s);
      else {
        restart('camp');
        showScreen('title');
      }
    },
  );
  uiRoot.append(pause.el, settingsSheet.el);
  hud.pauseChip.addEventListener('pointerdown', (e) => e.stopPropagation());
  hud.pauseChip.addEventListener('click', (e) => {
    e.stopPropagation();
    gestures.cancel();
    pause.show(world.sim.run !== null);
  });

  const showScreen = (s: typeof screen): void => {
    screen = s;
    camp.shown = s === 'title';
    hud.visible = s === 'play';
    if (s === 'title') {
      summary.shown = false;
      choice.shown = false;
      bossBar.set(null);
    }
  };
  const restart = (m: Mode): void => {
    mode = m;
    world.dispose();
    world = makeWorld();
    modeMusic(m);
    view.cam.setShiftUp(m === 'camp' ? CAMP_SHIFT : 0);
    summaryShown = false;
    summary.shown = false;
    choice.shown = false;
    dropCard.close();
    showFrameName();
  };
  const startRun = (): void => {
    runSeed = (Math.imul(runSeed, 1103515245) + 12345) >>> 0;
    frameId = save.camp.frame;
    runLoadout = beginRun(save);
    store.save(save);
    restart('run');
    audio.unlock();
    showScreen('play');
  };
  if (params.run) {
    runLoadout = beginRun(save);
    restart('run');
  }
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
  if (pwa.iosHint) {
    const hint = el('div', 'hd-installhint', 'On iPhone: tap Share, then Add to Home Screen, to play full screen and offline.');
    camp.panel.insertBefore(hint, camp.foot);
  }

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
  const overlayOpen = (): boolean => sandboxOpen || dropCard.isOpen || campfire.isOpen || pause.isOpen || settingsSheet.isOpen;
  window.addEventListener('pointerdown', (e) => {
    audio.unlock();
    if (screen !== 'play' || overlayOpen()) return;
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
    if (screen === 'title' && e.code === 'Enter') {
      startRun();
      return;
    }
    gestures.key(e.code, true);
  });
  window.addEventListener('keyup', (e) => gestures.key(e.code, false));
  // iOS: no long-press callouts, no double-tap zoom, no rubber-band scroll.
  for (const ev of ['touchstart', 'touchmove', 'gesturestart', 'dblclick', 'contextmenu']) {
    document.addEventListener(
      ev,
      (e) => {
        if ((e.target as HTMLElement | null)?.closest?.('.hd-debug, button, .hd-sheet-body, .hd-row')) return;
        e.preventDefault();
      },
      { passive: false },
    );
  }

  const coarse = window.matchMedia?.('(pointer: coarse)').matches === true;
  const onResize = (): void => {
    applyViewportFix();
    view.resize();
    gestures.setViewport(view.width, view.height);
    const sideways = rotateShown(view.width, view.height, coarse);
    rotate.shown = sideways;
    paused = sideways;
  };
  window.addEventListener('resize', onResize);
  window.addEventListener('orientationchange', onResize);
  window.visualViewport?.addEventListener('resize', onResize);
  onResize();
  document.addEventListener('visibilitychange', () => {
    const hidden = document.visibilityState !== 'visible';
    audio.setHidden(hidden);
    if (hidden) {
      gestures.cancel();
      void store.flush();
      // Coming back to a fight mid-swing is no fun: pause runs when the app is hidden.
      if (screen === 'play' && world.sim.run && world.sim.run.phase !== 'over') pause.show(true);
    }
  });

  // --- Run overlays, per frame ---
  const runBot = params.bot && mode === 'run' ? new RunBot() : null;
  const ATTACK_HINT: Record<string, string> = { longbow: 'Stand still to shoot', daggers: 'Keep moving to strike', warhammer: 'Stand still: the hammer charges, then slams' };
  const updateRunUi = (dt: number): void => {
    banner.update(dt);
    const s = world.sim;
    const run = s.run;
    // First-run hints (runs only, until each is done once).
    if (run && screen === 'play' && hintStage < 99) {
      if (hintStage === 0 && s.player.moveTime > 0.6) hintStage = 1;
      const text = hintStage === 0 ? 'Drag anywhere in the lower screen to move' : hintStage === 1 ? ATTACK_HINT[s.combat.frame.id] ?? '' : hintStage === 2 ? 'Red-orange means an attack is coming' : 'Flick to dodge through it';
      if (hintLine.textContent !== text) hintLine.textContent = text;
      hintLine.classList.toggle('on', !dropCard.isOpen && run.phase !== 'over');
    } else {
      hintLine.classList.remove('on');
    }
    hud.frameChip.style.display = mode === 'lab' ? '' : 'none';
    hud.buildChip.style.display = mode === 'lab' ? '' : 'none';
    const relic = s.combat.loadout.relic;
    hud.setRelic(relic && mode === 'run' ? (RELICS[relic]?.name.split(' ').pop() ?? '').toUpperCase() : null);
    if (!run || screen !== 'play') {
      bossBar.set(null);
      rest.classList.remove('on');
      return;
    }
    if (runBot && !params.botcards) runBot.decide(s);
    if (run.pending && !dropCard.isOpen) {
      gestures.cancel();
      const d = run.pending;
      dropCard.open(d, s.combat.loadout, run.satchelCount, run.firstSight(d.item.trophy), run.locked, {
        socket: (k) => run.socketPending(s, k),
        stash: () => run.stashPending(),
        leave: () => run.leavePending(),
      });
    }
    choice.shown = run.choiceReady;
    if (run.phase === 'over' && run.result && !summaryShown) {
      summaryShown = true;
      const r = run.result;
      endRun(save, { result: r.result, stratum: r.stratum, floor: r.floor, banked: r.banked, socketed: r.socketed, relicsFound: r.relicsFound, discoveries: r.discoveries });
      store.save(save);
      summary.show(r, s.combat.frame.id);
    }
    const boss = s.combat.enemies.find((e) => e.alive && e.kind === 'sporequeen');
    bossBar.set(boss && boss.spawnT <= 0 ? boss.hp / boss.maxHp : null);
    // REST appears beside the campfire.
    const fire = run.room.kind === 'campfire' ? s.room.props.find((p) => p.kind === 'campfire') : undefined;
    const near = fire ? Math.hypot(fire.x - s.player.x, fire.z - s.player.z) < 2.4 : false;
    rest.classList.toggle('on', near && !campfire.isOpen && !dropCard.isOpen);
  };

  // --- Loop ---
  const stats: HdPerfStats = { frames: 0, workMs: [], drawCalls: 0, triangles: 0, stepMs: [] };
  const eventLog: string[] = [];
  const stepOnce = (): void => {
    let input = gestures.sample();
    if (params.bot) input = runBot ? runBot.input(world.sim, input) : botInput(world.sim.tick, input);
    const t0 = performance.now();
    if (screen === 'play' && !paused && !overlayOpen()) world.step(input);
    stats.stepMs?.push(performance.now() - t0);
    for (const e of world.sim.events) eventLog.push(e.type);
  };
  const renderFrame = (alpha: number, dt: number): void => {
    const p = world.sim.player;
    hud.update(p.hp, p.maxHp, 1 - p.dodgeCd / feel.DODGE_COOLDOWN, gestures.stick, feel.STICK_RADIUS_PX);
    world.render(alpha, dt);
    updateRunUi(dt);
    const info = view.info();
    stats.drawCalls = info.calls;
    stats.triangles = info.triangles;
    if (debug) {
      const pl = world.sim.player;
      const r = world.sim.run;
      debug.setStats(
        `tick ${world.sim.tick}  calls ${info.calls}  tris ${info.triangles}\npos ${pl.x.toFixed(2)}, ${pl.z.toFixed(2)}  flicks ${gestures.flicks}\nshots ${world.sim.combat.liveProjectiles}  wave ${world.sim.wave}` +
          (r ? `\nfloor ${r.stratum}-${r.floor} room ${r.roomIndex + 1}/${r.plan.length} ${r.phase} kills ${r.kills}` : ''),
      );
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
    if (settings.autoQuality && !params.bot && screen === 'play' && frameWatch.frame(dt)) {
      const next = lowerScale(settings.scale);
      if (next !== null) {
        settings = { ...settings, scale: next };
        storeSettings(settings);
        applySettings();
      }
    }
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
      const s = world.sim;
      const p = s.player;
      const run = s.run;
      const models: Record<string, 'glb' | 'standin'> = {};
      for (const [k, v] of modelSource) models[k] = v;
      const l = s.combat.loadout;
      const out: HdTestState = {
        tick: s.tick,
        screen,
        mode,
        x: p.x,
        z: p.z,
        vx: p.vx,
        vz: p.vz,
        facing: p.facing,
        hp: p.hp,
        frame: s.combat.frame.id,
        sockets: [l.weapon[0], l.weapon[1], l.armor, l.boots].map((x) => x?.trophy ?? ''),
        sandbox: sandboxOpen,
        enemies: s.combat.enemies.filter((e) => e.alive && !e.dummy).length,
        projectiles: s.combat.liveProjectiles,
        wave: s.wave,
        dodging: p.dodgeT > 0,
        dodgeCd: p.dodgeCd,
        events: eventLog.splice(0),
        flicks: gestures.flicks,
        stick: gestures.stick.active,
        feelRows: debug?.rows ?? 0,
        models,
        audio: { running: audio.running, loaded: audio.loaded },
        run: run
          ? {
              phase: run.phase,
              stratum: run.stratum,
              floor: run.floor,
              room: run.room.def.id,
              kind: run.room.kind,
              pending: run.pending !== null,
              card: dropCard.isOpen,
              satchel: run.satchelCount,
              drops: run.drops.length,
              choice: run.choiceReady,
              result: run.result?.result ?? '',
              kills: run.kills,
            }
          : undefined,
        camp:
          mode === 'camp'
            ? {
                wall: save.wall.length,
                // Stations standing in the camp scene.
                stations: ([['forge', 'forge'], ['codex_lectern', 'codex'], ['rift_gate', 'riftGate']] as const)
                  .filter(([kind]) => world.sim.room.props.some((p) => p.kind === kind))
                  .map(([, name]) => name)
                  .join(','),
              }
            : undefined,
        ui: { updateOffered: pwa.updateReady, swState: pwa.swState, rest: rest.classList.contains('on'), campfire: campfire.isOpen, paused: pause.isOpen, settings: settingsSheet.isOpen, shake: settings.shake, pauseSide: hud.pauseChip.getBoundingClientRect().left < window.innerWidth / 2 ? 'left' : 'right' },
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
