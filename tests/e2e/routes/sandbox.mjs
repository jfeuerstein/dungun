// The loadout sandbox: BUILD opens it (the fight pauses), a build tile fills the sockets, FIGHT WITH
// THIS applies it and the fight resumes with that loadout.
/** @type {import('../lib/route.d.mts').Route} */
export default {
  name: 'sandbox',
  steps: [
    { do: 'wait', ticks: 10 },
    { do: 'tap', sel: '[data-hd=buildChip]' },
    { do: 'wait', ticks: 2 },
    { do: 'expect', label: 'sandbox open, fight paused', test: (s) => s.sandbox === true },
    { do: 'wait', ticks: 30 },
    { do: 'expect', label: 'no ticks pass while open', test: (s, h) => s.tick === h[h.length - 2].tick },
    { do: 'shot', name: 'sheet' },
    { do: 'tap', sel: '[data-hd=pick-w0-sparkeel]' },
    { do: 'tap', sel: '[data-hd=pick-boots-gloop]' },
    { do: 'tap', sel: '[data-hd=sandboxApply]' },
    { do: 'wait', ticks: 4 },
    { do: 'expect', label: 'loadout applied', test: (s) => !s.sandbox && s.sockets[0] === 'sparkeel' && s.sockets[3] === 'gloop' },
  ],
};
