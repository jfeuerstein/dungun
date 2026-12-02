import { describe, expect, it } from 'vitest';
import { ROOMS } from '../../src/content/rooms';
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
