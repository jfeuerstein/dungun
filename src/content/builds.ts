/**
 * Named builds: the doc's example builds that v1's frames can make, plus two more, as presets for the
 * loadout sandbox and the "combos read" playtest. (Patient Ray and Web Boss need the Beam staff and
 * the Bell, which come after v1.)
 */
import { item, type Loadout } from '../sim/combat/loadout';

export interface BuildDef {
  id: string;
  name: string;
  /** How it should play, in a sentence (the playtest asks whether it does). */
  pitch: string;
  loadout: Loadout;
}

export const BUILDS: readonly BuildDef[] = [
  {
    id: 'pinball',
    name: 'Pinball Storm',
    pitch: 'Plant your feet and the room fills with arrows that bounce, split and bounce again. Blink between safe spots.',
    loadout: { frame: 'longbow', weapon: [item('shellback'), item('gloop')], armor: null, boots: item('wisp') },
  },
  {
    id: 'juggernaut',
    name: 'Juggernaut',
    pitch: 'Slow, heavy and loud. Every slam freezes the frame; shots bounce off you while you stand; you hop in shockwaves.',
    loadout: { frame: 'warhammer', weapon: [item('boomtoad'), item('shellback')], armor: item('shellback'), boots: item('boomtoad') },
  },
  {
    id: 'livewire',
    name: 'Live Wire',
    pitch: 'Never stop moving. Your dodge paints goo, your daggers electrify it, and the floor becomes a crackling circuit.',
    loadout: { frame: 'daggers', weapon: [item('sparkeel'), item('gloop')], armor: item('sparkeel'), boots: item('gloop') },
  },
  {
    id: 'cocoon',
    name: 'Cocoon',
    pitch: 'Tie the room into one web and pop it with the bow: every arrow hurts everything it is strung to. Yank away when they close in.',
    loadout: { frame: 'longbow', weapon: [item('stringer'), item('wisp')], armor: item('stringer'), boots: item('stringer') },
  },
  {
    id: 'toadrain',
    name: 'Toad Rain',
    pitch: 'Every slam bursts and sprays bursting shards; getting hit is just another explosion.',
    loadout: { frame: 'warhammer', weapon: [item('boomtoad'), item('gloop')], armor: item('boomtoad'), boots: item('shellback') },
  },
];
