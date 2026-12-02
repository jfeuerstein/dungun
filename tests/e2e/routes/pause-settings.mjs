// Pause in the feel lab: the fight stops; settings open from the pause menu; the playing thumb moves the
// pause button; resume.
/** @type {import('../lib/route.d.mts').Route} */
export default {
  name: 'pause-settings',
  steps: [
    { do: 'wait', ticks: 10 },
    { do: 'tap', sel: '[data-hd=pause]' },
    { do: 'wait', ticks: 20 },
    { do: 'expect', label: 'paused: no ticks pass', test: (s, h) => s.ui?.paused === true && s.tick === h[h.length - 2].tick },
    { do: 'tap', sel: '[data-hd=openSettings]' },
    { do: 'wait', ticks: 2 },
    { do: 'expect', label: 'settings open', test: (s) => s.ui?.settings === true },
    { do: 'shot', name: 'settings' },
  { do: 'tap', sel: '[data-hd=set-hand-left]' }, { do: 'wait', ticks: 2 },
  { do: 'expect', label: 'left thumb: the pause button moves left', test: (s) => s.ui?.pauseSide === 'left' }, { do: 'shot', name: 'left-thumb' },
  { do: 'tap', sel: '[data-hd=set-hand-right]' }, { do: 'wait', ticks: 2 },
  { do: 'expect', label: 'right thumb: back on the right', test: (s) => s.ui?.pauseSide === 'right' },
    { do: 'tap', sel: '[data-hd=settingsDone]' },
    { do: 'wait', ticks: 2 },
    { do: 'expect', label: 'back on the pause menu', test: (s) => s.ui?.paused === true && s.ui?.settings === false },
    { do: 'tap', sel: '[data-hd=resume]' },
    { do: 'wait', ticks: 10 },
    { do: 'expect', label: 'running again', test: (s, h) => s.ui?.paused === false && s.tick > h[h.length - 2].tick },
  ],
};
