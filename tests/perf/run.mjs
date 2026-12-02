// perf runner: checks against tests/perf/budgets.json and writes artifacts/perf.json.
//
// 1. Frame work: the real rAF loop on /?mute&play&bot&perf in headless Chromium at 4x CPU throttle.
//    The autopilot (src/app/bot.ts) walks, stops and dodges; `perf` fills the room with the busiest
//    fight the game can make (src/app/main.ts). After a warm-up, every frame's work (sim steps,
//    scene update and render submit) is timed. Headless Chromium rasterises in software, so the
//    figures are a regression guard, not a phone measurement: real-device frame time is the first
//    item on docs/PLAYTEST.md.
// 2. Draw calls and triangles of the busiest frame seen.
// 3. Bundle: gzipped JS, and the whole dist/ (models and audio included).
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { DIST, ROOT, newPhoneContext, waitForReady, withAppAndBrowser } from '../e2e/lib/browser.mjs';

const CPU_THROTTLE = 4;
const WARMUP_MS = 4000;
const RUN_MS = 20000;
const MIN_FRAMES = 60;

const budgets = JSON.parse(readFileSync(join(ROOT, 'tests', 'perf', 'budgets.json'), 'utf8'));

function walk(dir) {
  let out = [];
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) out = out.concat(walk(p));
    else out.push(p);
  }
  return out;
}

function bundleGzipKb() {
  let bytes = 0;
  for (const f of walk(join(DIST, 'assets'))) if (f.endsWith('.js')) bytes += gzipSync(readFileSync(f), { level: 9 }).length;
  return bytes / 1000;
}

function distMb() {
  return walk(DIST).reduce((s, f) => s + statSync(f).size, 0) / 1e6;
}

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[i];
}

function summarise(values) {
  const s = values.slice().sort((a, b) => a - b);
  const mean = s.length ? s.reduce((a, v) => a + v, 0) / s.length : 0;
  return { n: s.length, mean, p50: percentile(s, 50), p95: percentile(s, 95), max: s.length ? s[s.length - 1] : 0 };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const result = await withAppAndBrowser(async ({ url, browser }) => {
    const context = await newPhoneContext(browser);
    const page = await context.newPage();
    const problems = [];
    page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
    page.on('console', (m) => {
      if (m.type() === 'error') problems.push(`console error: ${m.text()}`);
    });
    const cdp = await context.newCDPSession(page);
    await page.goto(url + '/?mute&play&bot&perf');
    await waitForReady(page, 60000);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU_THROTTLE });
    await sleep(WARMUP_MS);
    await page.evaluate(() => window.__hd.resetStats());
    let peakCalls = 0;
    let peakTris = 0;
    const t0 = Date.now();
    while (Date.now() - t0 < RUN_MS) {
      await sleep(500);
      const s = await page.evaluate(() => ({ c: window.__hd.stats().drawCalls, t: window.__hd.stats().triangles }));
      peakCalls = Math.max(peakCalls, s.c);
      peakTris = Math.max(peakTris, s.t);
    }
    const stats = await page.evaluate(() => window.__hd.stats());
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    await context.close();
    return { stats, peakCalls, peakTris, problems };
  });

  const work = summarise(result.stats.workMs);
  const step = summarise(result.stats.stepMs ?? []);
  const report = {
    frames: result.stats.frames,
    workMeanMs: work.mean,
    workP95Ms: work.p95,
    stepMeanMs: step.mean,
    stepP95Ms: step.p95,
    drawCalls: result.peakCalls,
    triangles: result.peakTris,
    bundleGzipKb: bundleGzipKb(),
    distMb: distMb(),
  };
  const problems = [...result.problems];
  if (report.frames < MIN_FRAMES) problems.push(`only ${report.frames} frames timed (need ${MIN_FRAMES})`);
  for (const [k, limit] of Object.entries(budgets)) {
    if (typeof report[k] === 'number' && report[k] > limit) problems.push(`${k} ${report[k].toFixed(2)} over budget ${limit}`);
  }
  mkdirSync(join(ROOT, 'artifacts'), { recursive: true });
  writeFileSync(join(ROOT, 'artifacts', 'perf.json'), JSON.stringify({ report, budgets, problems }, null, 2));
  console.log('\nperf');
  for (const [k, v] of Object.entries(report)) {
    const b = budgets[k];
    console.log(`  ${k.padEnd(14)} ${typeof v === 'number' ? v.toFixed(2).padStart(9) : v}${b !== undefined ? `   (budget ${b})` : ''}`);
  }
  for (const p of problems) console.log(`  - ${p}`);
  console.log(problems.length ? '\nperf: FAIL' : '\nperf: PASS');
  process.exitCode = problems.length ? 1 : 0;
}

main().catch((e) => {
  console.error(e instanceof Error ? (e.stack ?? e.message) : e);
  process.exitCode = 1;
});
