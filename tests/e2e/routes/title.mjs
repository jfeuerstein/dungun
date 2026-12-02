// Without ?play the title screen shows first; the sim does not run behind it.
/** @type {import('../lib/route.d.mts').Route} */
export default {
  name: 'title',
  params: 'title',
  steps: [
    { do: 'wait', ticks: 30 },
    { do: 'expect', label: 'on the title', test: (s) => s.screen === 'title' && s.tick === 0 },
    { do: 'shot', name: 'title' },
  ],
};
