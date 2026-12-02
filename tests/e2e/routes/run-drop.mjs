// A run (the bot fights, cards wait for a tap): the first kill that drops a trophy, walked onto, opens
// the drop card and holds the world still; socketing it into Weapon I closes the card and fills it.
/** @type {import('../lib/route.d.mts').Route} */
export default {
  name: 'run-drop',
  params: 'run&bot&botcards&seed=17',
  steps: [
    { do: 'waitFor', label: 'the drop card opens', test: (s) => s.run?.card === true, max: 3600 },
    { do: 'expect', label: 'the world holds while it is open', test: (s) => s.run?.pending === true },
    { do: 'shot', name: 'card' },
    { do: 'tap', sel: '[data-hd=socket-w0]' },
    { do: 'wait', ticks: 3 },
    { do: 'expect', label: 'socketed into Weapon I', test: (s) => s.sockets[0] !== '' && s.run?.card === false },
  ],
};
