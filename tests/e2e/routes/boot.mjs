// The game boots straight into the feel lab under ?e2e, draws the room, and every model is either a
// Blender GLB or its stand-in.
/** @type {import('../lib/route.d.mts').Route} */
export default {
  name: 'boot',
  steps: [
    { do: 'wait', ticks: 6 },
    { do: 'expect', label: 'playing', test: (s) => s.screen === 'play' && s.hp > 0 },
    { do: 'expect', label: 'models loaded', test: (s) => Object.keys(s.models ?? {}).length >= 20 },
    { do: 'shot', name: 'room' },
  ],
};
