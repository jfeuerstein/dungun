/**
 * Hand-made room layouts (2 m cells, far row first). Codes are listed in src/sim/room.ts CELL_CODES.
 * Rooms are 5 cells (10 m) wide and taller than wide, to suit a portrait screen. Every room has a door
 * in the near wall (where you come in) and one in the far wall (the way on). `e` marks where enemies
 * can emerge; `@` is where you stand when the doors seal.
 */
import type { RoomDef } from '../sim/room';

/** The feel lab: dummies near the top, open floor for kiting, a couple of pillars to dodge around. */
export const FEEL_LAB: RoomDef = {
  id: 'feel_lab',
  doorFar: true,
  doorNear: true,
  grid: [
    'M.d.m', //
    '.d.d.',
    '.....',
    'P...P',
    '..e..',
    '.....',
    '.e.e.',
    'R...X',
    '.....',
    '..@..',
    'm...M',
  ],
};

const room = (id: string, grid: string[]): RoomDef => ({ id, doorFar: true, doorNear: true, grid });

/** Fungal Hollows fight rooms. */
export const HOLLOWS_ROOMS: readonly RoomDef[] = [
  room('h_hall', [
    'm.e.M', //
    '.....',
    'e...e',
    '..P..',
    '.....',
    'e...e',
    '.....',
    'X...m',
    '..@..',
  ]),
  room('h_pillars', [
    'M.e.m', //
    '.P.P.',
    'e...e',
    '.....',
    '.P.P.',
    '..e..',
    '.....',
    'm.@.R',
  ]),
  room('h_crossroads', [
    '..e..', //
    'm.;.M',
    'e;P;e',
    '..;..',
    '.....',
    'R.e.X',
    '.....',
    '.....',
    'M.@.m',
  ]),
  room('h_long', [
    'M.e.m', //
    '.....',
    'R.e.X',
    '.....',
    'e...e',
    '..M..',
    'e...e',
    '.....',
    'X.e.R',
    '.....',
    '..@..',
  ]),
  room('h_ring', [
    'm.e.M', //
    '.P.P.',
    'e...e',
    '.....',
    'P.M.P',
    '.....',
    'e...e',
    '.P.P.',
    '..@..',
  ]),
  room('h_grove', [
    'MmemM', //
    '.....',
    'e.M.e',
    '.m.m.',
    '..e..',
    'M...M',
    '.....',
    '..@..',
  ]),
  room('h_rubble', [
    'R.e.R', //
    '.X.X.',
    'e...e',
    'R.,.R',
    '..e..',
    ',...,',
    'X...X',
    '..@..',
  ]),
  room('h_gallery', [
    'e.e.e', //
    '.....',
    'P.P.P',
    '.....',
    '.....',
    'P.P.P',
    '.e.e.',
    '.....',
    'm.@.m',
  ]),
  room('h_narrows', [
    'M.e.M', //
    'R...X',
    'e...e',
    'X.P.R',
    '.....',
    'R...X',
    'e...e',
    '.....',
    'M.@.M',
  ]),
  room('h_chamber', [
    'M.e.M', //
    '.;.;.',
    'e.;.e',
    '.....',
    '..e..',
    '.....',
    'm.@.m',
  ]),
];

/** Rest between floors: the campfire, no enemies. */
export const CAMPFIRE_ROOM: RoomDef = room('h_campfire', [
  'M...M', //
  '.....',
  'm.F.m',
  '.....',
  'R...X',
  '..@..',
]);

/**
 * Home: the camp behind the title screen. The trophy wall, the tent and the Rift Gate stand along the
 * back, the forge and the codex lectern either side of the fire; the camp screen's panel covers the
 * near half, so everything worth seeing is in the far half.
 */
export const CAMP_ROOM: RoomDef = {
  // No far door: the trophy wall stands where it would be.
  ...room('camp', [
    'T.W.O', //
    '.....',
    'H.F.K',
    'm.@.m',
    '.....',
    'M...M',
  ]),
  doorFar: false,
};

/** The camp with only the stations you have opened (the forge at floor 3, the codex after a run, the gate after the Queen). */
export function campRoomFor(open: { forge: boolean; codex: boolean; riftGate: boolean }): RoomDef {
  const shut = (open.forge ? '' : 'H') + (open.codex ? '' : 'K') + (open.riftGate ? '' : 'O');
  if (!shut) return CAMP_ROOM;
  const re = new RegExp(`[${shut}]`, 'g');
  return { ...CAMP_ROOM, grid: CAMP_ROOM.grid.map((row) => row.replace(re, '.')) };
}

/** The Spore Queen's chamber: wide open, a few mushrooms to hide behind, room to dodge. */
export const BOSS_ROOM: RoomDef = room('h_queen', [
  'M...M', //
  '..e..',
  '.....',
  'm...m',
  '.....',
  '.M.M.',
  '.....',
  '.....',
  '.....',
  'm.@.m',
]);

export const ROOMS: readonly RoomDef[] = [FEEL_LAB, ...HOLLOWS_ROOMS, CAMPFIRE_ROOM, BOSS_ROOM, CAMP_ROOM];
