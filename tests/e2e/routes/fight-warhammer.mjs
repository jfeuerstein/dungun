// Warhammer: plant your feet near the dummies; the hammer charges and slams.
/** @type {import('../lib/route.d.mts').Route} */
export default {
  name: 'fight-warhammer',
  params: 'frame=warhammer',
  steps: [
    { do: 'down', x: 195, y: 700 },
    { do: 'wait', ticks: 2 },
    { do: 'move', x: 195, y: 640 },
    { do: 'wait', ticks: 170 },
    { do: 'up' },
    { do: 'wait', ticks: 40 },
    { do: 'shot', name: 'charging' },
    { do: 'wait', ticks: 50 },
    { do: 'expect', label: 'the hammer slammed', test: (s, h) => h.some((x) => x.events?.includes('slam')) },
    { do: 'shot', name: 'after-slam' },
  ],
};
