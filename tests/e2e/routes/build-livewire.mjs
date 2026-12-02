// Live Wire: dodges paint goo, the daggers' lightning electrifies it.
/** @type {import('../lib/route.d.mts').Route} */
const circle = [];
for (let i = 0; i < 30; i++) {
  const a = i * 0.5;
  circle.push({ do: 'move', x: 195 + Math.cos(a) * 45, y: 600 + Math.sin(a) * 45 }, { do: 'wait', ticks: 5 });
}
export default {
  name: 'build-livewire',
  params: 'build=livewire&roster=gloop,stringer',
  steps: [
    { do: 'wait', ticks: 60 },
    { do: 'down', x: 195, y: 680 },
    { do: 'wait', ticks: 2 },
    { do: 'move', x: 195, y: 600 },
    { do: 'wait', ticks: 50 },
    ...circle,
    { do: 'up' },
    { do: 'flick', x: 195, y: 650, dx: -1, dy: 0 },
    { do: 'wait', ticks: 10 },
    { do: 'expect', label: 'a goo trail was laid', test: (s, h) => h.some((x) => x.events?.includes('dodgeStart')) },
    { do: 'expect', label: 'lightning arced', test: (s, h) => h.some((x) => x.events?.includes('arc')) },
    { do: 'shot', name: 'circuit' },
  ],
};
