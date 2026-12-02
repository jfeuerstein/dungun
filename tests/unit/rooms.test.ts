import { describe, expect, it } from 'vitest';
import { CAMP_ROOM, ROOMS, campRoomFor } from '../../src/content/rooms';
import { buildRoom, collideCircle, validateRoomDef } from '../../src/sim/room';

describe('room definitions', () => {
  it.each(ROOMS.map((r) => [r.id, r] as const))('%s is valid and portrait', (_id, def) => {
    expect(validateRoomDef(def)).toEqual([]);
    const room = buildRoom(def);
    expect(room.depth).toBeGreaterThan(room.width);
  });

  it('rejects ragged rows, unknown cells and a missing spawn', () => {
    expect(validateRoomDef({ id: 'a', grid: ['...', '..', '.@.'] })).not.toEqual([]);
    expect(validateRoomDef({ id: 'b', grid: ['...', '.Z.', '.@.'] })).not.toEqual([]);
    expect(validateRoomDef({ id: 'c', grid: ['...', '...', '...'] })).not.toEqual([]);
  });

  it('turns solid props into collision boxes', () => {
    const room = buildRoom({ id: 'd', grid: ['P.X', '...', 'm@.'] });
    expect(room.props.map((p) => p.kind)).toEqual(['pillar', 'crate', 'mushroom_cluster']);
    expect(room.solids).toHaveLength(2);
  });
});

describe('the camp', () => {
  const kinds = (open: { forge: boolean; codex: boolean; riftGate: boolean }): string[] => buildRoom(campRoomFor(open)).props.map((p) => p.kind);

  it('shows only the stations you have opened', () => {
    const first = kinds({ forge: false, codex: false, riftGate: false });
    expect(first).toEqual(expect.arrayContaining(['trophy_wall', 'camp_tent', 'campfire']));
    for (const k of ['forge', 'codex_lectern', 'rift_gate']) expect(first).not.toContain(k);
    expect(kinds({ forge: true, codex: true, riftGate: true })).toEqual(expect.arrayContaining(['forge', 'codex_lectern', 'rift_gate']));
    expect(kinds({ forge: true, codex: false, riftGate: false })).toContain('forge');
  });

  it('stands its stations square to the camera inside the walls, and you can walk round the fire', () => {
    const room = buildRoom(CAMP_ROOM);
    for (const p of room.props) {
      if (p.kind === 'trophy_wall') expect(p.rot).toBe(0);
    }
    for (const b of room.solids) {
      expect(b.x0).toBeGreaterThanOrEqual(-room.width / 2 - 0.25);
      expect(b.x1).toBeLessThanOrEqual(room.width / 2 + 0.25);
      expect(b.z0).toBeGreaterThanOrEqual(-room.depth / 2 - 0.25);
    }
    // The spawn is free, and the wall's footprint is wide (one solid, not a 1 m square).
    const out = { x: 0, z: 0 };
    expect(collideCircle(room, room.spawn.x, room.spawn.z, 0.3, out)).toBe(false);
    const wall = room.solids.find((b) => b.x1 - b.x0 > 3);
    expect(wall).toBeDefined();
  });
});

describe('circle collision', () => {
  const room = buildRoom({ id: 'e', grid: ['...', '.P.', '.@.'] });
  const out = { x: 0, z: 0 };

  it('clamps to the walls', () => {
    expect(collideCircle(room, 99, 0, 0.5, out)).toBe(true);
    expect(out.x).toBeCloseTo(room.width / 2 - 0.5);
  });

  it('pushes out of a box along the shortest way', () => {
    const b = room.solids[0];
    expect(collideCircle(room, b.x1 + 0.2, (b.z0 + b.z1) / 2, 0.5, out)).toBe(true);
    expect(out.x).toBeCloseTo(b.x1 + 0.5);
  });

  it('leaves free space alone', () => {
    expect(collideCircle(room, 0, room.depth / 2 - 1, 0.3, out)).toBe(false);
  });
});
