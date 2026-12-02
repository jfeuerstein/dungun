// Longbow: standing still, the archer shoots the first wave and lands hits; walking stops the shots.
/** @type {import('../lib/route.d.mts').Route} */
export default {
  name: 'fight-longbow',
  params: 'frame=longbow',
  steps: [
    { do: 'wait', ticks: 150 },
    { do: 'expect', label: 'a wave came and arrows flew', test: (s, h) => s.wave >= 1 && h.some((x) => x.events?.includes('shoot')) },
    { do: 'expect', label: 'arrows landed', test: (s, h) => h.some((x) => x.events?.includes('hit')) },
    { do: 'shot', name: 'shooting' },
    { do: 'down', x: 195, y: 700 },
    { do: 'wait', ticks: 2 },
    { do: 'move', x: 240, y: 700 },
    { do: 'wait', ticks: 12 },
    { do: 'expect', label: 'no shots while walking', test: (s) => !(s.events ?? []).includes('shoot') },
    { do: 'wait', ticks: 30 },
    { do: 'expect', label: 'still no shots while walking', test: (s) => !(s.events ?? []).includes('shoot') },
    { do: 'up' },
  ],
};
