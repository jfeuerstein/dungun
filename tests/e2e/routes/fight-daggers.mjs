// Twin daggers: walking in tight circles into the first wave, the daggers strike while moving.
/** @type {import('../lib/route.d.mts').Route} */
const circle = [];
for (let i = 0; i < 40; i++) {
  const a = i * 0.45;
  circle.push({ do: 'move', x: 195 + Math.cos(a) * 40, y: 640 + Math.sin(a) * 40 - 30 }, { do: 'wait', ticks: 6 });
}
export default {
  name: 'fight-daggers',
  params: 'frame=daggers',
  steps: [
    { do: 'wait', ticks: 70 },
    { do: 'down', x: 195, y: 680 },
    { do: 'wait', ticks: 2 },
    { do: 'move', x: 195, y: 620 },
    { do: 'wait', ticks: 40 },
    ...circle,
    { do: 'expect', label: 'the daggers struck', test: (s, h) => h.some((x) => x.events?.includes('strike')) },
    { do: 'shot', name: 'striking' },
    { do: 'up' },
  ],
};
