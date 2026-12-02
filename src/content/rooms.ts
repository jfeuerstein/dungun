/**
 * Hand-made room layouts (2 m cells, far row first). Codes are listed in src/sim/room.ts CELL_CODES.
 * Rooms are 5 cells (10 m) wide and taller than wide, to suit a portrait screen.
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

export const ROOMS: readonly RoomDef[] = [FEEL_LAB];
