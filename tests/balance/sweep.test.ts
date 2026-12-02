/**
 * Balance sweep: the run bot plays whole runs (mortal, no god mode) across seeds and frames and prints
 * where runs end, how long floors take, and what hurts. The bot is a naive player: it does not dodge
 * telegraphs on purpose, so its numbers are a floor for a human's, useful to compare before and after a
 * tuning change. Env: FRAMES=longbow,daggers  SEEDS=12  DELVE=1 (go on after the Queen).
 */
import { it } from 'vitest';
import { RunBot } from '../../src/app/runBot';
import { FEEL_LAB } from '../../src/content/rooms';
import { Sim } from '../../src/sim/sim';
import { emptyInput } from '../../src/sim/types';

declare const process: { env: Record<string, string | undefined> };

const FRAMES = (process.env.FRAMES ?? 'longbow,daggers,warhammer').split(',');
const SEEDS = Number(process.env.SEEDS ?? 12);
const DELVE = process.env.DELVE === '1';

interface Outcome {
  frame: string;
  seed: number;
  result: string;
  stratum: number;
  floor: number;
  time: number;
  kills: number;
  drops: number;
  hurtBy: Record<string, number>;
  floorSecs: number[];
}

function playRun(frame: string, seed: number): Outcome {
  const s = new Sim({ seed, room: FEEL_LAB, frame, run: true });
  const bot = new RunBot({ afterBoss: DELVE ? 'delve' : 'surface' });
  const f = emptyInput();
  const hurtBy: Record<string, number> = {};
  const floorStart: number[] = [0];
  let drops = 0;
  let lastFloor = 1;
  for (let t = 0; t < 60 * 60 * 40; t++) {
    bot.decide(s);
    bot.input(s, f);
    s.step(f);
    for (const e of s.events) {
      if (e.type === 'drop') drops++;
      if (e.type === 'hurt') hurtBy[e.by || 'unknown'] = (hurtBy[e.by || 'unknown'] ?? 0) + 1;
    }
    const fl = s.run?.floor ?? 0;
    if (fl !== lastFloor) {
      floorStart.push(s.tick);
      lastFloor = fl;
    }
    if (s.run?.phase === 'over') break;
  }
  const r = s.run;
  const floorSecs = floorStart.map((t, i) => ((floorStart[i + 1] ?? s.tick) - t) / 60);
  return { frame, seed, result: r?.result?.result ?? 'timeout', stratum: r?.stratum ?? 0, floor: r?.floor ?? 0, time: s.tick / 60, kills: r?.kills ?? 0, drops, hurtBy, floorSecs };
}

it('balance sweep', () => {
  const all: Outcome[] = [];
  for (const frame of FRAMES) {
    for (let seed = 1; seed <= SEEDS; seed++) {
      const o = playRun(frame, seed);
      all.push(o);
      console.log(`[run] ${frame.padEnd(9)} seed ${String(seed).padStart(2)}  ${o.result.padEnd(8)} s${o.stratum} f${o.floor}  ${o.time.toFixed(0).padStart(4)} s  kills ${String(o.kills).padStart(3)}  drops ${String(o.drops).padStart(2)}  floors ${o.floorSecs.map((x) => x.toFixed(0)).join('/')}`);
    }
  }
  for (const frame of FRAMES) {
    const rs = all.filter((o) => o.frame === frame);
    const floors = rs.map((o) => (o.stratum - 1) * 6 + o.floor).sort((a, b) => a - b);
    const wins = rs.filter((o) => o.result === 'surfaced' || o.stratum > 1).length;
    const hurt: Record<string, number> = {};
    for (const o of rs) for (const [k, v] of Object.entries(o.hurtBy)) hurt[k] = (hurt[k] ?? 0) + v;
    const top = Object.entries(hurt).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', ');
    const median = floors[Math.floor(floors.length / 2)];
    console.log(`[summary] ${frame}: beat the Queen ${wins}/${rs.length}; floor reached median ${median}, min ${floors[0]}, max ${floors[floors.length - 1]}; mean run ${(rs.reduce((a, o) => a + o.time, 0) / rs.length / 60).toFixed(1)} min; hurt by ${top}`);
  }
});
