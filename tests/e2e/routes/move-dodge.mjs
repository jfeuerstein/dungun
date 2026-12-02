// Drag to walk up and left, lift; then a flick to the right dashes, and a second flick straight away
// is refused by the cooldown.
/** @type {import('../lib/route.d.mts').Route} */
export default {
  name: 'move-dodge',
  steps: [
    { do: 'down', x: 195, y: 700 },
    { do: 'wait', ticks: 2 },
    { do: 'move', x: 175, y: 690 },
    { do: 'wait', ticks: 2 },
    { do: 'move', x: 155, y: 670 },
    { do: 'wait', ticks: 2 },
    { do: 'move', x: 150, y: 650 },
    { do: 'wait', ticks: 40 },
    { do: 'expect', label: 'walked up and left', test: (s, h) => s.x < h[0].x - 1 && s.z < h[0].z - 1 },
    { do: 'shot', name: 'walking' },
    { do: 'up' },
    { do: 'wait', ticks: 12 },
    { do: 'expect', label: 'stopped', test: (s) => Math.hypot(s.vx, s.vz) < 0.01 },
    { do: 'flick', x: 195, y: 650, dx: 1, dy: 0 },
    // A hit-stop from the archer's shots can hold the dodge a few ticks.
    { do: 'wait', ticks: 8 },
    { do: 'expect', label: 'dodging right', test: (s, h) => h.some((x) => x.events?.includes('dodgeStart')) && s.flicks === 1 },
    { do: 'wait', ticks: 20 },
    { do: 'flick', x: 195, y: 650, dx: -1, dy: 0 },
    { do: 'wait', ticks: 8 },
    { do: 'expect', label: 'second dodge refused', test: (s, h) => h.filter((x) => x.events?.includes('dodgeStart')).length === 1 },
    { do: 'shot', name: 'after-dodge' },
  ],
};
