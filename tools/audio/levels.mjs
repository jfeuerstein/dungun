// Measures the mean level (dBFS, ffmpeg volumedetect) of every sound effect in assets/audio and writes
// assets/audio/levels.json. src/audio/mix.ts levels each file to its family's target from these numbers,
// so random variants sound alike and the whole mix is set in one table. Rerun after `process.sh build`.
//   node tools/audio/levels.mjs
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const AUDIO = resolve(dirname(fileURLToPath(import.meta.url)), '../../assets/audio');
const manifest = JSON.parse(readFileSync(join(AUDIO, 'manifest.json'), 'utf8'));
const out = {};
for (const files of Object.values(manifest.sfx)) {
  for (const f of files) {
    const r = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', join(AUDIO, f), '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' });
    const m = /mean_volume:\s*(-?[\d.]+) dB/.exec(r.stderr ?? '');
    if (!m) throw new Error(`no level for ${f}: ${r.stderr}`);
    out[f] = Number(m[1]);
  }
}
const sorted = Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)));
writeFileSync(join(AUDIO, 'levels.json'), JSON.stringify(sorted, null, 2) + '\n');
console.log(`[levels] ${Object.keys(sorted).length} files -> assets/audio/levels.json`);
