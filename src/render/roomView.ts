/**
 * Draws a room from the kit: floor tiles, the far and side walls full height, the near wall low,
 * corners, doors and props. Static pieces are merged into one mesh per material, so a whole room
 * costs a handful of draw calls. Pieces that move (chest lids, dummies) stay separate.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CELL, WALL_THICK, cellCentre, type Prop, type Room } from '../sim/room';
import { paletteMaterial, type PaletteEntry } from './look';
import { makeModel } from './models';

/** Every model a room can use. */
export const ROOM_MODELS = [
  'floor_2m',
  'floor_2m_b',
  'floor_2m_c',
  'wall_2m',
  'wall_low_2m',
  'wall_corner',
  'door_2m',
  'door_sealed_2m',
  'pillar',
  'stairs_down',
  'mushroom_tall',
  'mushroom_cluster',
  'rubble',
  'crate',
  'campfire',
  'chest',
  'dummy',
  'trophy_wall',
  'forge',
  'codex_lectern',
  'rift_gate',
  'camp_tent',
] as const;

const FLOORS = ['floor_2m', 'floor_2m_b', 'floor_2m_c'];
/** Props that animate or change, kept out of the merged static mesh. */
const DYNAMIC: ReadonlySet<string> = new Set(['chest']);
/** Props the sim turns into actors (drawn by the enemy view). */
const ACTORS: ReadonlySet<string> = new Set(['dummy']);

export interface RoomView {
  group: THREE.Group;
  /** Live props by index into room.props (only the dynamic ones). */
  dynamic: Map<number, THREE.Object3D>;
  /** Swap the far door between open and sealed. */
  setFarDoorSealed(sealed: boolean): void;
  dispose(): void;
}

interface Placement {
  name: string;
  x: number;
  y: number;
  z: number;
  rot: number;
  sy?: number;
}

/** Where trophies hang on the camp's trophy wall: its peg sockets (model space, rows from the top). */
const WALL_PEGS: readonly (readonly [number, number, number])[] = [2.023, 1.463, 0.903].flatMap((y) => [-1.14, -0.38, 0.38, 1.14].map((x) => [x, y, 0.14] as const));
/** Height of a trophy token: it hangs with its top at the peg. */
const TOKEN_HEIGHT = 0.501;

/** Pull every non-glow colour of a palette material toward `hex` by `k`. */
function tint(o: THREE.Object3D, hex: number, k: number): void {
  const t = new THREE.Color(hex);
  o.traverse((c) => {
    const m = (c as THREE.Mesh).material as THREE.ShaderMaterial | undefined;
    const pal = m?.uniforms?.uPalette?.value as THREE.Color[] | undefined;
    const glows = m?.uniforms?.uGlows?.value as number[] | undefined;
    if (!pal) return;
    pal.forEach((col, i) => {
      if (!glows || glows[i] < 0.5) col.lerp(t, k);
    });
  });
}

export interface RoomViewOptions {
  /** Colours of the trophies to hang on a trophy wall, best first (twelve pegs). */
  wall?: readonly number[];
}

export function buildRoomView(room: Room, opts: RoomViewOptions = {}): RoomView {
  const group = new THREE.Group();
  group.name = `room:${room.id}`;
  const placements: Placement[] = [];
  const hw = room.width / 2;
  const hd = room.depth / 2;
  const centreCol = (room.cols - 1) / 2;

  // The stairs piece is its own floor tile with a hole in it: no plain tile under it.
  const holes = new Set<string>();
  for (const p of room.props) if (p.kind === 'stairs_down') holes.add(`${p.x.toFixed(2)},${p.z.toFixed(2)}`);
  for (let r = 0; r < room.rows; r++) {
    for (let c = 0; c < room.cols; c++) {
      const at = cellCentre(room, c, r);
      if (holes.has(`${at.x.toFixed(2)},${at.z.toFixed(2)}`)) continue;
      const v = room.tiles[r * room.cols + c];
      placements.push({ name: FLOORS[v], x: at.x, y: 0, z: at.z, rot: ((r * 7 + c * 3) % 4) * (Math.PI / 2) });
    }
  }
  const zFar = -hd - WALL_THICK / 2;
  const zNear = hd + WALL_THICK / 2;
  for (let c = 0; c < room.cols; c++) {
    const x = cellCentre(room, c, 0).x;
    if (!(room.doorFar && c === centreCol)) placements.push({ name: 'wall_2m', x, y: 0, z: zFar, rot: 0 });
    if (room.doorNear && c === centreCol) {
      // The way you came in: an open gap with a floor tile beyond the threshold.
      placements.push({ name: 'floor_2m', x, y: 0, z: hd + CELL / 2, rot: 0 });
    } else {
      placements.push({ name: 'wall_low_2m', x, y: 0, z: zNear, rot: Math.PI });
    }
  }
  const xL = -hw - WALL_THICK / 2;
  const xR = hw + WALL_THICK / 2;
  for (let r = 0; r < room.rows; r++) {
    const z = cellCentre(room, 0, r).z;
    placements.push({ name: 'wall_2m', x: xL, y: 0, z, rot: Math.PI / 2 });
    placements.push({ name: 'wall_2m', x: xR, y: 0, z, rot: -Math.PI / 2 });
  }
  placements.push({ name: 'wall_corner', x: xL, y: 0, z: zFar, rot: 0 });
  placements.push({ name: 'wall_corner', x: xR, y: 0, z: zFar, rot: 0 });
  placements.push({ name: 'wall_corner', x: xL, y: 0, z: zNear, rot: 0, sy: 0.25 });
  placements.push({ name: 'wall_corner', x: xR, y: 0, z: zNear, rot: 0, sy: 0.25 });

  const dynamic = new Map<number, THREE.Object3D>();
  room.props.forEach((p: Prop, i) => {
    if (ACTORS.has(p.kind)) return;
    if (DYNAMIC.has(p.kind)) {
      const o = makeModel(p.kind, true);
      o.position.set(p.x, 0, p.z);
      o.rotation.y = p.rot;
      group.add(o);
      dynamic.set(i, o);
    } else {
      placements.push({ name: p.kind, x: p.x, y: 0, z: p.z, rot: p.rot });
    }
  });

  // Merge every static piece into one mesh with one room palette: each piece's role indices are
  // remapped into the room's palette (kit pieces share colours), so the whole room is one draw call.
  const entries: PaletteEntry[] = [];
  const keyIndex = new Map<string, number>();
  const geos: THREE.BufferGeometry[] = [];
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  for (const pl of placements) {
    const o = makeModel(pl.name);
    q.setFromAxisAngle(up, pl.rot);
    m4.compose(new THREE.Vector3(pl.x, pl.y, pl.z), q, new THREE.Vector3(1, pl.sy ?? 1, 1));
    o.applyMatrix4(m4);
    o.updateMatrixWorld(true);
    o.traverse((c) => {
      const mesh = c as THREE.Mesh;
      if (!mesh.isMesh || Array.isArray(mesh.material)) return;
      const palette = (mesh.material.userData.palette as PaletteEntry[] | undefined) ?? [];
      const g = mesh.geometry.clone();
      g.applyMatrix4(mesh.matrixWorld);
      const role = g.getAttribute('role');
      if (role) {
        for (let i = 0; i < role.count; i++) {
          const e = palette[Math.round(role.getX(i))];
          const key = e ? `${e.hex}|${e.glow ? 1 : 0}|${e.ink}` : 'none';
          let idx = keyIndex.get(key);
          if (idx === undefined) {
            idx = entries.length;
            keyIndex.set(key, idx);
            entries.push(e ?? { hex: '#ff00ff', glow: false, ink: 1 });
          }
          role.setX(i, idx);
        }
      }
      geos.push(g);
    });
  }
  const merged: THREE.Mesh[] = [];
  const g = mergeGeometries(geos, false);
  for (const x of geos) x.dispose();
  if (g) {
    const mesh = new THREE.Mesh(g, paletteMaterial(entries));
    mesh.name = 'room-static';
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
    merged.push(mesh);
  }

  // The far door is its own piece so it can seal and open.
  let farDoor: THREE.Object3D | null = null;
  const setFarDoorSealed = (sealed: boolean): void => {
    if (!room.doorFar) return;
    if (farDoor) group.remove(farDoor);
    farDoor = makeModel(sealed ? 'door_sealed_2m' : 'door_2m');
    farDoor.position.set(0, 0, zFar);
    group.add(farDoor);
  };
  setFarDoorSealed(false);

  // The camp's trophy wall shows what you have brought home.
  const wallProp = room.props.find((p) => p.kind === 'trophy_wall');
  if (wallProp && opts.wall?.length) {
    const c = Math.cos(wallProp.rot);
    const s = Math.sin(wallProp.rot);
    opts.wall.slice(0, WALL_PEGS.length).forEach((hex, i) => {
      const [px, py, pz] = WALL_PEGS[i];
      const token = makeModel('trophy_drop', true);
      tint(token, hex, 0.7);
      token.position.set(wallProp.x + px * c + pz * s, py - TOKEN_HEIGHT, wallProp.z - px * s + pz * c);
      token.rotation.y = wallProp.rot;
      group.add(token);
    });
  }

  return {
    group,
    dynamic,
    setFarDoorSealed,
    dispose() {
      for (const m of merged) m.geometry.dispose();
    },
  };
}
