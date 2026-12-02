// The title screen: pick the Twin daggers, DELVE, and a run starts on floor 1 with them.
/** @type {import('../lib/route.d.mts').Route} */
export default {
  name: 'run-start',
  params: 'title',
  steps: [
    { do: 'tap', sel: '[data-hd=title-daggers]' },
    { do: 'tap', sel: '[data-hd=delveStart]' },
    { do: 'wait', ticks: 12 },
    { do: 'expect', label: 'a run on floor 1 with the daggers', test: (s) => s.mode === 'run' && s.frame === 'daggers' && s.run?.floor === 1 && s.screen === 'play' },
    { do: 'shot', name: 'first-room' },
  ],
};
