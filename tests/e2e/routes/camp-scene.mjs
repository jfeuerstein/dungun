// The camp after some progress: the forge, codex and Rift Gate stand in the camp, and the best trophies
// hang on the wall. The save comes in as a code (?save=), so this needs no runs.
const item = (uid, trophy, quality, extra = {}) => ({ uid, trophy, quality, quirks: [], ...extra });
const save = {
  version: 1,
  wall: [
    item(1, 'gloop', 2), item(2, 'stringer', 1), item(3, 'shellback', 2), item(4, 'wisp', 1),
    item(5, 'boomtoad', 0), item(6, 'sparkeel', 2), item(7, 'gloop', 1, { mutation: 'sparkeel' }), item(8, 'wisp', 0),
  ],
  nextUid: 9,
  camp: { frame: 'daggers', w0: null, w1: null, armor: null, boots: null, relic: null },
  relics: ['crown'],
  codex: {},
  deepest: { stratum: 2, floor: 2 },
  runs: 5,
  surfaced: 2,
  bossKills: 1,
  presets: [],
};
const code = 'HDSAVE1:' + Buffer.from(JSON.stringify(save), 'utf8').toString('base64');

/** @type {import('../lib/route.d.mts').Route} */
export default {
  name: 'camp-scene',
  params: `title&save=${encodeURIComponent(code)}`,
  steps: [
    { do: 'wait', ticks: 20 },
    { do: 'expect', label: 'on the camp, with the progressed save', test: (s) => s.screen === 'title' && s.camp?.wall === 8 && s.camp?.stations === 'forge,codex,riftGate' },
    { do: 'shot', name: 'camp' },
  ],
};
