// ?debug opens the feel panel with every FEEL entry.
/** @type {import('../lib/route.d.mts').Route} */
export default {
  name: 'debug-panel',
  params: 'debug',
  steps: [
    { do: 'wait', ticks: 10 },
    { do: 'expect', label: 'panel lists the feel table', test: (s) => (s.feelRows ?? 0) >= 30 },
    { do: 'shot', name: 'panel' },
  ],
};
