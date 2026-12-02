// Pinball Storm: plant your feet and the room fills with arrows that bounce and split.
/** @type {import('../lib/route.d.mts').Route} */
export default {
  name: 'build-pinball',
  params: 'build=pinball&roster=gloop,shellback',
  steps: [
    { do: 'wait', ticks: 200 },
    { do: 'expect', label: 'shots split and bounce', test: (s, h) => h.some((x) => x.events?.includes('split')) && h.some((x) => x.events?.includes('bounce')) },
    { do: 'shot', name: 'storm' },
  ],
};
