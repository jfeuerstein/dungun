/** Contract between the app and the e2e / perf harness (tests/e2e, tests/perf). */
export interface HdTestState {
  tick: number;
  /** Which screen is up: 'title', 'play', ... */
  screen: string;
  /** 'run' (the game) or 'lab' (the feel lab). */
  mode?: string;
  /** The run, when this is one. */
  run?: { phase: string; stratum: number; floor: number; room: string; kind: string; pending: boolean; card: boolean; satchel: number; drops: number; choice: boolean; result: string; kills: number };
  x: number;
  z: number;
  vx: number;
  vz: number;
  facing: number;
  hp: number;
  /** Weapon frame id. */
  frame: string;
  /** Trophy ids in Weapon I, Weapon II, Armor, Boots ('' = empty). */
  sockets: string[];
  /** The loadout sandbox is open. */
  sandbox: boolean;
  /** Hostile enemies alive. */
  enemies: number;
  /** Live projectiles (both teams). */
  projectiles: number;
  /** Feel-lab wave number. */
  wave: number;
  dodging: boolean;
  dodgeCd: number;
  /** Types of the sim events since the previous state() call, in order. */
  events?: string[];
  /** Flicks the gesture recogniser has fired. */
  flicks?: number;
  stick?: boolean;
  /** Rows in the feel panel (0 when it is not open). */
  feelRows?: number;
  /** Where each loaded model came from. */
  models?: Record<string, 'glb' | 'standin'>;
  audio?: { running: boolean; loaded: number };
  /** The home camp: trophies on the wall, and the stations standing in the scene (comma-separated). */
  camp?: { wall: number; stations: string };
  /** Anything else a screen wants a route to be able to assert on. */
  ui?: Record<string, string | number | boolean>;
}

export interface HdPerfStats {
  frames: number;
  workMs: number[];
  drawCalls: number;
  triangles: number;
  /** Milliseconds of each sim step in those frames, in order. */
  stepMs?: number[];
}

export interface HdHook {
  ready: boolean;
  /** true when opened with ?e2e: the app does not run its own rAF loop */
  manual: boolean;
  /** manual mode only: step the sim `ticks` fixed steps (sampling current input each step), then render exactly one frame */
  advance(ticks: number): void;
  state(): HdTestState;
  stats(): HdPerfStats;
  resetStats(): void;
}

declare global {
  interface Window {
    __hd?: HdHook;
  }
}

export function installHook(hook: HdHook): void {
  window.__hd = hook;
}
