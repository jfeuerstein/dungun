/**
 * Rooms: hand-made layouts on a 2 m grid, authored as text, turned into collision shapes and a list
 * of pieces for the renderer.
 *
 * World axes: x right, z toward the camera (bottom of the screen), y up. A room's interior spans
 * x in [-width/2, width/2] and z in [-depth/2, depth/2]; row 0 of the grid is the far (top) row.
 * The far and side walls are full height; the near wall is low so it never hides the player.
 */

export const CELL = 2;
export const WALL_THICK = 0.6;

/** Axis-aligned box on the floor plane. */
export interface Box {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

export type PropKind =
  | 'pillar'
  | 'rubble'
  | 'crate'
  | 'mushroom_tall'
  | 'mushroom_cluster'
  | 'campfire'
  | 'chest'
  | 'stairs_down'
  | 'dummy'
  // Camp stations (the home camp only).
  | 'trophy_wall'
  | 'forge'
  | 'codex_lectern'
  | 'rift_gate'
  | 'camp_tent';

export interface Prop {
  kind: PropKind;
  x: number;
  z: number;
  /** Yaw, radians. */
  rot: number;
  /** Blocks movement and shots. */
  solid: boolean;
}

export interface RoomDef {
  id: string;
  /** One string per row, far row first; every row has the same length. See CELL_CODES. */
  grid: readonly string[];
  /** A door in the far wall's centre (leads deeper). */
  doorFar?: boolean;
  /** A door in the near wall's centre (where you came in). */
  doorNear?: boolean;
}

export interface Room {
  id: string;
  cols: number;
  rows: number;
  width: number;
  depth: number;
  /** Floor tile variant per cell, row-major: 0 plain, 1 cracked, 2 root-veined. */
  tiles: number[];
  props: Prop[];
  /** Movement and shot blockers inside the room (props); the walls are the interior bounds. */
  solids: Box[];
  spawn: { x: number; z: number };
  enemySpawns: { x: number; z: number }[];
  doorFar: boolean;
  doorNear: boolean;
}

/** Footprint half-sizes of solid props, m. */
const SOLID_HALF: Partial<Record<PropKind, number>> = {
  pillar: 0.4,
  rubble: 0.45,
  crate: 0.45,
  mushroom_tall: 0.35,
  campfire: 0.55,
  chest: 0.4,
  dummy: 0.3,
};

/**
 * Camp stations stand square to the camera (or turned toward the room's middle), nudged from their cell
 * centre, with a rectangular footprint: [yaw, dx, dz, half width, half depth].
 */
const STATION: Partial<Record<PropKind, readonly [number, number, number, number, number]>> = {
  trophy_wall: [0, 0, -0.55, 1.8, 0.3],
  rift_gate: [-0.25, 0.1, -0.2, 1.1, 0.45],
  camp_tent: [0.35, 0.2, 0, 1.1, 0.95],
  forge: [0.45, 0.3, 0, 0.75, 0.6],
  codex_lectern: [-0.45, -0.3, 0, 0.45, 0.35],
};

/**
 * Cell codes: `.` floor, `,` cracked floor, `;` root-veined floor, `P` pillar, `R` rubble, `X` crate,
 * `M` tall mushroom, `m` mushroom cluster (walk-through), `F` campfire, `C` chest, `S` stairs down,
 * `@` player spawn, `e` enemy spawn, `d` training dummy; camp stations: `W` trophy wall, `H` forge
 * (hearth), `K` codex lectern, `O` rift gate, `T` tent.
 */
export const CELL_CODES = '.,;PRXMmFCS@edWHKOT';

const PROP_FOR: Record<string, PropKind | undefined> = {
  P: 'pillar',
  R: 'rubble',
  X: 'crate',
  M: 'mushroom_tall',
  m: 'mushroom_cluster',
  F: 'campfire',
  C: 'chest',
  S: 'stairs_down',
  d: 'dummy',
  W: 'trophy_wall',
  H: 'forge',
  K: 'codex_lectern',
  O: 'rift_gate',
  T: 'camp_tent',
};

/** Centre of grid cell (col, row) in room coordinates. */
export function cellCentre(room: { width: number; depth: number }, col: number, row: number): { x: number; z: number } {
  return { x: -room.width / 2 + CELL / 2 + col * CELL, z: -room.depth / 2 + CELL / 2 + row * CELL };
}

/** Problems with a room definition; empty means valid. */
export function validateRoomDef(def: RoomDef): string[] {
  const errs: string[] = [];
  if (def.grid.length < 3) errs.push(`${def.id}: needs at least 3 rows`);
  const cols = def.grid[0]?.length ?? 0;
  if (cols < 3) errs.push(`${def.id}: needs at least 3 columns`);
  let spawns = 0;
  def.grid.forEach((row, r) => {
    if (row.length !== cols) errs.push(`${def.id}: row ${r} has ${row.length} cells, expected ${cols}`);
    for (const ch of row) {
      if (!CELL_CODES.includes(ch)) errs.push(`${def.id}: unknown cell '${ch}' in row ${r}`);
      if (ch === '@') spawns++;
    }
  });
  if (spawns !== 1) errs.push(`${def.id}: needs exactly one '@' spawn, found ${spawns}`);
  if ((def.doorFar || def.doorNear) && cols % 2 === 0) errs.push(`${def.id}: doors need an odd column count`);
  return errs;
}

/** Build a room from its definition. Deterministic; `variantSeed` picks plain floor tile variants. */
export function buildRoom(def: RoomDef, variantSeed = 0): Room {
  const errs = validateRoomDef(def);
  if (errs.length) throw new Error(errs.join('\n'));
  const rows = def.grid.length;
  const cols = def.grid[0].length;
  const room: Room = {
    id: def.id,
    cols,
    rows,
    width: cols * CELL,
    depth: rows * CELL,
    tiles: [],
    props: [],
    solids: [],
    spawn: { x: 0, z: 0 },
    enemySpawns: [],
    doorFar: def.doorFar === true,
    doorNear: def.doorNear === true,
  };
  let h = (variantSeed ^ 0x9e3779b9) >>> 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const ch = def.grid[r][c];
      const at = cellCentre(room, c, r);
      // A cheap hash per cell gives an occasional cracked or veined tile on plain floor.
      h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
      h = (h + 0x6d2b79f5) >>> 0;
      const roll = (h >>> 8) % 100;
      room.tiles.push(ch === ',' ? 1 : ch === ';' ? 2 : roll < 12 ? 1 : roll < 20 ? 2 : 0);
      if (ch === '@') room.spawn = at;
      if (ch === 'e') room.enemySpawns.push(at);
      const kind = PROP_FOR[ch];
      if (!kind) continue;
      const st = STATION[kind];
      if (st) {
        const [rot, dx, dz, hw, hd] = st;
        const x = at.x + dx;
        const z = at.z + dz;
        room.props.push({ kind, x, z, rot, solid: true });
        room.solids.push({ x0: x - hw, z0: z - hd, x1: x + hw, z1: z + hd });
        continue;
      }
      const half = SOLID_HALF[kind];
      const solid = half !== undefined;
      room.props.push({ kind, x: at.x, z: at.z, rot: ((h >>> 4) % 4) * (Math.PI / 2), solid });
      if (solid) room.solids.push({ x0: at.x - half, z0: at.z - half, x1: at.x + half, z1: at.z + half });
    }
  }
  return room;
}

/**
 * Push a circle (x, z, r) out of the room walls and every solid. Returns the corrected position in
 * `out` and whether anything was hit.
 */
export function collideCircle(room: Room, x: number, z: number, r: number, out: { x: number; z: number }): boolean {
  let hit = false;
  const hx = room.width / 2 - r;
  const hz = room.depth / 2 - r;
  if (x < -hx) {
    x = -hx;
    hit = true;
  } else if (x > hx) {
    x = hx;
    hit = true;
  }
  if (z < -hz) {
    z = -hz;
    hit = true;
  } else if (z > hz) {
    z = hz;
    hit = true;
  }
  for (const b of room.solids) {
    const cx = x < b.x0 ? b.x0 : x > b.x1 ? b.x1 : x;
    const cz = z < b.z0 ? b.z0 : z > b.z1 ? b.z1 : z;
    const dx = x - cx;
    const dz = z - cz;
    const d2 = dx * dx + dz * dz;
    if (d2 >= r * r) continue;
    hit = true;
    if (d2 > 1e-12) {
      const d = Math.sqrt(d2);
      x = cx + (dx / d) * r;
      z = cz + (dz / d) * r;
    } else {
      // Centre inside the box: leave by the nearest face.
      const l = x - b.x0;
      const rr = b.x1 - x;
      const t = z - b.z0;
      const bt = b.z1 - z;
      const m = Math.min(l, rr, t, bt);
      if (m === l) x = b.x0 - r;
      else if (m === rr) x = b.x1 + r;
      else if (m === t) z = b.z0 - r;
      else z = b.z1 + r;
    }
  }
  out.x = x;
  out.z = z;
  return hit;
}
