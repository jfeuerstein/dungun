/**
 * Primitive stand-ins for every model in docs/ART.md, with the same names, sizes, parts, sockets and
 * colour roles, so the game runs and reads before (or without) the Blender models.
 *
 * Coordinates are three.js model space: metres, Y up, the model faces +Z, origin at the base centre.
 */

export type Shape =
  | { kind: 'box'; w: number; h: number; d: number }
  | { kind: 'cyl'; rTop: number; rBottom: number; h: number; segs?: number }
  | { kind: 'sphere'; r: number; sx?: number; sy?: number; sz?: number }
  | { kind: 'cone'; r: number; h: number; segs?: number };

export interface StandinPart {
  name: string;
  parent?: string;
  /** Joint position in the parent's space. */
  pivot: [number, number, number];
  /** Geometry centre relative to the joint. */
  at: [number, number, number];
  shape: Shape;
  role: string;
  /** Extra pieces of geometry in the same part (same pivot), each with its own offset and role. */
  extra?: { at: [number, number, number]; shape: Shape; role: string }[];
}

export interface StandinSpec {
  roles: Record<string, string>;
  parts: StandinPart[];
  sockets?: { name: string; parent: string; at: [number, number, number] }[];
}

const box = (w: number, h: number, d: number): Shape => ({ kind: 'box', w, h, d });
const cyl = (rTop: number, rBottom: number, h: number, segs = 8): Shape => ({ kind: 'cyl', rTop, rBottom, h, segs });
const sph = (r: number, sx = 1, sy = 1, sz = 1): Shape => ({ kind: 'sphere', r, sx, sy, sz });
const cone = (r: number, h: number, segs = 8): Shape => ({ kind: 'cone', r, h, segs });

const FLOOR_ROLES = { pal_floor: '#3d4a4f', pal_floor_alt: '#46555a', pal_dark: '#2a2630', pal_glow: '#7fc8b0' };
const WALL_ROLES = { pal_wall: '#5a5468', pal_wall_top: '#7a6f86', pal_stone: '#8c7b5e', pal_dark: '#2a2630', pal_wood: '#6a5a48' };

const floor = (variant: number): StandinSpec => ({
  roles: FLOOR_ROLES,
  parts: [
    {
      name: 'tile',
      pivot: [0, 0, 0],
      at: [0, -0.1, 0],
      shape: box(1.96, 0.2, 1.96),
      role: variant === 0 ? 'pal_floor' : 'pal_floor_alt',
      extra:
        variant === 1
          ? [{ at: [0.2, 0.005, -0.1], shape: box(1.1, 0.01, 0.08), role: 'pal_dark' }]
          : variant === 2
            ? [{ at: [-0.3, 0.02, 0.2], shape: box(0.12, 0.04, 1.4), role: 'pal_dark' }]
            : undefined,
    },
  ],
});

const wall = (h: number): StandinSpec => ({
  roles: WALL_ROLES,
  parts: [
    {
      name: 'wall',
      pivot: [0, 0, 0],
      at: [0, h / 2, 0],
      shape: box(2, h, 0.6),
      role: 'pal_wall',
      extra: [{ at: [0, h + 0.06, 0], shape: box(2, 0.12, 0.66), role: 'pal_wall_top' }],
    },
  ],
});

const door = (sealed: boolean): StandinSpec => ({
  roles: WALL_ROLES,
  parts: [
    {
      name: 'arch',
      pivot: [0, 0, 0],
      at: [-0.85, 1.2, 0],
      shape: box(0.3, 2.4, 0.6),
      role: 'pal_wall',
      extra: [
        { at: [0.85, 1.2, 0], shape: box(0.3, 2.4, 0.6), role: 'pal_wall' },
        { at: [0, 2.2, 0], shape: box(1.4, 0.4, 0.6), role: 'pal_stone' },
        { at: [0, 2.46, 0], shape: box(2, 0.12, 0.66), role: 'pal_wall_top' },
        ...(sealed
          ? [-0.45, -0.15, 0.15, 0.45].map((x) => ({ at: [x, 1.0, 0.1] as [number, number, number], shape: box(0.08, 2.0, 0.08), role: 'pal_wood' }))
          : []),
      ],
    },
  ],
});

export const STANDINS: Record<string, StandinSpec> = {
  player: {
    roles: { pal_cloth: '#2f6f7a', pal_tunic: '#d8c8a0', pal_mask: '#efe6d2', pal_trim: '#e3b54a', pal_glove: '#6b5a4a', pal_dark: '#2a2630' },
    parts: [
      { name: 'body', pivot: [0, 0.45, 0], at: [0, 0.24, 0], shape: box(0.5, 0.48, 0.34), role: 'pal_tunic', extra: [{ at: [0, 0.02, 0], shape: box(0.52, 0.08, 0.36), role: 'pal_trim' }] },
      { name: 'head', parent: 'body', pivot: [0, 0.48, 0], at: [0, 0.18, 0], shape: box(0.4, 0.36, 0.38), role: 'pal_cloth', extra: [{ at: [0, 0.17, 0.17], shape: box(0.3, 0.26, 0.08), role: 'pal_mask' }] },
      { name: 'cape', parent: 'body', pivot: [0, 0.46, -0.17], at: [0, -0.26, -0.03], shape: box(0.5, 0.56, 0.06), role: 'pal_cloth' },
      { name: 'arm_L', parent: 'body', pivot: [-0.31, 0.42, 0], at: [0, -0.2, 0], shape: box(0.13, 0.42, 0.15), role: 'pal_cloth', extra: [{ at: [0, -0.43, 0], shape: box(0.15, 0.1, 0.16), role: 'pal_glove' }] },
      { name: 'arm_R', parent: 'body', pivot: [0.31, 0.42, 0], at: [0, -0.2, 0], shape: box(0.13, 0.42, 0.15), role: 'pal_cloth', extra: [{ at: [0, -0.43, 0], shape: box(0.15, 0.1, 0.16), role: 'pal_glove' }] },
      { name: 'leg_L', pivot: [-0.12, 0.45, 0], at: [0, -0.22, 0.02], shape: box(0.17, 0.45, 0.2), role: 'pal_dark' },
      { name: 'leg_R', pivot: [0.12, 0.45, 0], at: [0, -0.22, 0.02], shape: box(0.17, 0.45, 0.2), role: 'pal_dark' },
    ],
    sockets: [
      { name: 'socket_hand_R', parent: 'arm_R', at: [0, -0.44, 0.04] },
      { name: 'socket_hand_L', parent: 'arm_L', at: [0, -0.44, 0.04] },
      { name: 'socket_back', parent: 'body', at: [0, 0.3, -0.22] },
    ],
  },
  longbow: {
    roles: { pal_wood: '#8c6f4a', pal_trim: '#e3b54a', pal_dark: '#2a2630' },
    parts: [
      { name: 'bow', pivot: [0, 0, 0], at: [0, 0, -0.08], shape: box(0.05, 1.3, 0.06), role: 'pal_wood', extra: [{ at: [0, 0, -0.06], shape: box(0.07, 0.16, 0.08), role: 'pal_trim' }] },
      { name: 'string', pivot: [0, 0, 0], at: [0, 0, 0.06], shape: box(0.012, 1.24, 0.012), role: 'pal_dark' },
    ],
  },
  dagger: {
    roles: { pal_metal: '#c9ccd1', pal_glove: '#6b5a4a', pal_trim: '#e3b54a' },
    parts: [
      { name: 'blade', pivot: [0, 0, 0], at: [0, 0.24, 0], shape: box(0.06, 0.32, 0.02), role: 'pal_metal', extra: [{ at: [0, 0.05, 0], shape: box(0.12, 0.03, 0.04), role: 'pal_trim' }, { at: [0, -0.03, 0], shape: box(0.035, 0.12, 0.035), role: 'pal_glove' }] },
    ],
  },
  warhammer: {
    roles: { pal_stone: '#9a9284', pal_wood: '#6a5a48', pal_trim: '#e3b54a' },
    parts: [
      { name: 'haft', pivot: [0, 0, 0], at: [0, 0.35, 0], shape: cyl(0.03, 0.035, 1.0, 6), role: 'pal_wood' },
      { name: 'head', pivot: [0, 0.95, 0], at: [0, 0, 0], shape: box(0.48, 0.24, 0.28), role: 'pal_stone', extra: [{ at: [0, 0, 0], shape: box(0.12, 0.26, 0.3), role: 'pal_trim' }] },
    ],
  },
  gloop: {
    roles: { pal_body: '#7cc47a', pal_core: '#4f9a5a', pal_eye: '#1d1a24' },
    parts: [
      { name: 'body', pivot: [0, 0, 0], at: [0, 0.28, 0], shape: sph(0.4, 1, 0.72, 1), role: 'pal_body', extra: [{ at: [0, 0.22, 0], shape: sph(0.16), role: 'pal_core' }] },
      { name: 'eye_L', parent: 'body', pivot: [-0.13, 0.4, 0.3], at: [0, 0, 0], shape: sph(0.07), role: 'pal_eye' },
      { name: 'eye_R', parent: 'body', pivot: [0.13, 0.4, 0.3], at: [0, 0, 0], shape: sph(0.07), role: 'pal_eye' },
    ],
  },
  shellback: {
    roles: { pal_shell: '#2f4f6f', pal_shine: '#6f9fb0', pal_body: '#3a3240', pal_dark: '#2a2630' },
    parts: [
      { name: 'body', pivot: [0, 0, 0], at: [0, 0.18, 0], shape: box(0.6, 0.2, 0.8), role: 'pal_body' },
      { name: 'shell', parent: 'body', pivot: [0, 0.18, 0], at: [0, 0.12, -0.02], shape: sph(0.48, 1, 0.55, 1.15), role: 'pal_shell', extra: [{ at: [0, 0.3, 0.05], shape: box(0.08, 0.06, 0.7), role: 'pal_shine' }] },
      { name: 'head', parent: 'body', pivot: [0, 0.16, 0.42], at: [0, 0, 0.08], shape: box(0.3, 0.16, 0.18), role: 'pal_dark' },
      ...[0, 1, 2].flatMap((i) => [
        { name: `leg_L${i}`, parent: 'body', pivot: [-0.3, 0.12, 0.25 - i * 0.25] as [number, number, number], at: [-0.08, -0.06, 0] as [number, number, number], shape: box(0.16, 0.06, 0.06), role: 'pal_dark' },
        { name: `leg_R${i}`, parent: 'body', pivot: [0.3, 0.12, 0.25 - i * 0.25] as [number, number, number], at: [0.08, -0.06, 0] as [number, number, number], shape: box(0.16, 0.06, 0.06), role: 'pal_dark' },
      ]),
    ],
  },
  wisp: {
    roles: { pal_body: '#bcd8e0', pal_mask: '#efe6d2', pal_glow: '#9fe8f0' },
    parts: [
      { name: 'body', pivot: [0, 0.45, 0], at: [0, 0.4, 0], shape: cone(0.3, 0.8, 7), role: 'pal_body' },
      { name: 'tail', parent: 'body', pivot: [0, 0, 0], at: [0, -0.22, -0.05], shape: { kind: 'cyl', rTop: 0.2, rBottom: 0.01, h: 0.45, segs: 7 }, role: 'pal_body' },
      { name: 'mask', parent: 'body', pivot: [0, 0.55, 0.17], at: [0, 0, 0], shape: box(0.24, 0.28, 0.06), role: 'pal_mask', extra: [{ at: [-0.06, 0.03, 0.035], shape: box(0.05, 0.05, 0.01), role: 'pal_glow' }, { at: [0.06, 0.03, 0.035], shape: box(0.05, 0.05, 0.01), role: 'pal_glow' }] },
      { name: 'arm_L', parent: 'body', pivot: [-0.22, 0.45, 0], at: [-0.12, -0.15, 0.05], shape: cone(0.07, 0.35, 5), role: 'pal_body' },
      { name: 'arm_R', parent: 'body', pivot: [0.22, 0.45, 0], at: [0.12, -0.15, 0.05], shape: cone(0.07, 0.35, 5), role: 'pal_body' },
    ],
  },
  boomtoad: {
    roles: { pal_body: '#8a7a3a', pal_spot: '#e8d06a', pal_belly: '#d8c890', pal_eye: '#1d1a24' },
    parts: [
      { name: 'body', pivot: [0, 0.1, 0], at: [0, 0.25, -0.05], shape: sph(0.42, 1, 0.7, 1), role: 'pal_body', extra: [{ at: [0.18, 0.45, 0], shape: sph(0.07), role: 'pal_spot' }, { at: [-0.2, 0.42, -0.15], shape: sph(0.06), role: 'pal_spot' }, { at: [0.02, 0.5, -0.25], shape: sph(0.06), role: 'pal_spot' }] },
      { name: 'sac', parent: 'body', pivot: [0, 0.16, 0.3], at: [0, 0, 0], shape: sph(0.17, 1, 0.8, 0.9), role: 'pal_belly' },
      { name: 'eye_L', parent: 'body', pivot: [-0.16, 0.5, 0.18], at: [0, 0, 0], shape: sph(0.08), role: 'pal_eye' },
      { name: 'eye_R', parent: 'body', pivot: [0.16, 0.5, 0.18], at: [0, 0, 0], shape: sph(0.08), role: 'pal_eye' },
      { name: 'leg_FL', parent: 'body', pivot: [-0.28, 0.0, 0.2], at: [0, 0, 0], shape: box(0.14, 0.12, 0.18), role: 'pal_body' },
      { name: 'leg_FR', parent: 'body', pivot: [0.28, 0.0, 0.2], at: [0, 0, 0], shape: box(0.14, 0.12, 0.18), role: 'pal_body' },
      { name: 'leg_BL', parent: 'body', pivot: [-0.32, 0.0, -0.25], at: [0, 0, 0], shape: box(0.18, 0.14, 0.26), role: 'pal_body' },
      { name: 'leg_BR', parent: 'body', pivot: [0.32, 0.0, -0.25], at: [0, 0, 0], shape: box(0.18, 0.14, 0.26), role: 'pal_body' },
    ],
  },
  stringer: {
    roles: { pal_body: '#4a3a5a', pal_mark: '#c8b8e0', pal_eye: '#e8f0a0' },
    parts: [
      { name: 'body', pivot: [0, 0.3, 0], at: [0, 0, 0.12], shape: sph(0.18, 1, 0.8, 1), role: 'pal_body', extra: [{ at: [-0.06, 0.06, 0.28], shape: sph(0.04), role: 'pal_eye' }, { at: [0.06, 0.06, 0.28], shape: sph(0.04), role: 'pal_eye' }] },
      { name: 'abdomen', parent: 'body', pivot: [0, 0.02, -0.05], at: [0, 0.04, -0.25], shape: sph(0.26, 1, 0.8, 1.2), role: 'pal_body', extra: [{ at: [0, 0.22, -0.25], shape: box(0.1, 0.03, 0.3), role: 'pal_mark' }] },
      ...[0, 1, 2, 3].flatMap((i) => [
        { name: `leg_L${i}`, parent: 'body', pivot: [-0.12, 0, 0.2 - i * 0.11] as [number, number, number], at: [-0.28, -0.12, 0] as [number, number, number], shape: box(0.55, 0.04, 0.04), role: 'pal_body' },
        { name: `leg_R${i}`, parent: 'body', pivot: [0.12, 0, 0.2 - i * 0.11] as [number, number, number], at: [0.28, -0.12, 0] as [number, number, number], shape: box(0.55, 0.04, 0.04), role: 'pal_body' },
      ]),
    ],
  },
  sparkeel: {
    roles: { pal_body: '#2a5a8a', pal_belly: '#9ad0e0', pal_fin: '#f0e060' },
    parts: [
      ...[0, 1, 2, 3, 4, 5].map((i) => ({
        name: `seg${i}`,
        parent: i === 0 ? undefined : `seg${i - 1}`,
        pivot: (i === 0 ? [0, 0.35, 0.6] : [0, 0, -0.24]) as [number, number, number],
        at: [0, 0, -0.1] as [number, number, number],
        shape: box(0.26 - i * 0.03, 0.22 - i * 0.025, 0.24),
        role: i === 0 ? 'pal_belly' : 'pal_body',
      })),
      { name: 'fin_L', parent: 'seg1', pivot: [-0.12, 0.05, 0], at: [-0.1, 0.06, 0], shape: box(0.18, 0.04, 0.12), role: 'pal_fin' },
      { name: 'fin_R', parent: 'seg1', pivot: [0.12, 0.05, 0], at: [0.1, 0.06, 0], shape: box(0.18, 0.04, 0.12), role: 'pal_fin' },
    ],
  },
  sporequeen: {
    roles: { pal_cap: '#8a5a8a', pal_gill: '#e0c8a0', pal_stem: '#d8d0b8', pal_spore: '#a0d8a0', pal_glow: '#c8f0b0' },
    parts: [
      { name: 'stem', pivot: [0, 0, 0], at: [0, 0.9, 0], shape: cyl(0.45, 0.65, 1.8, 9), role: 'pal_stem' },
      { name: 'cap', parent: 'stem', pivot: [0, 1.8, 0], at: [0, 0.35, 0], shape: cone(1.3, 0.8, 10), role: 'pal_cap', extra: [{ at: [0, -0.02, 0], shape: cyl(1.25, 1.25, 0.08, 10), role: 'pal_gill' }] },
      { name: 'crown', parent: 'cap', pivot: [0, 0.75, 0], at: [0, 0.15, 0], shape: cyl(0.3, 0.22, 0.3, 6), role: 'pal_gill' },
      { name: 'arm_L', parent: 'stem', pivot: [-0.5, 1.3, 0.1], at: [-0.3, -0.3, 0.1], shape: box(0.2, 0.8, 0.2), role: 'pal_stem' },
      { name: 'arm_R', parent: 'stem', pivot: [0.5, 1.3, 0.1], at: [0.3, -0.3, 0.1], shape: box(0.2, 0.8, 0.2), role: 'pal_stem' },
      ...[0, 1, 2, 3].map((i) => ({ name: `sac_${i}`, parent: 'stem', pivot: [[-0.55, 0.55, -0.5, 0.5][i], 0.5, [0.3, 0.3, -0.35, -0.35][i]] as [number, number, number], at: [0, 0, 0] as [number, number, number], shape: sph(0.22), role: 'pal_spore' })),
    ],
  },
  floor_2m: floor(0),
  floor_2m_b: floor(1),
  floor_2m_c: floor(2),
  wall_2m: wall(2.4),
  wall_low_2m: wall(0.6),
  wall_corner: {
    roles: WALL_ROLES,
    parts: [{ name: 'corner', pivot: [0, 0, 0], at: [0, 1.2, 0], shape: box(0.6, 2.4, 0.6), role: 'pal_wall', extra: [{ at: [0, 2.46, 0], shape: box(0.66, 0.12, 0.66), role: 'pal_wall_top' }] }],
  },
  door_2m: door(false),
  door_sealed_2m: door(true),
  pillar: {
    roles: WALL_ROLES,
    parts: [{ name: 'pillar', pivot: [0, 0, 0], at: [0, 1.2, 0], shape: box(0.7, 2.4, 0.7), role: 'pal_wall', extra: [{ at: [0, 0.12, 0], shape: box(0.82, 0.24, 0.82), role: 'pal_stone' }, { at: [0, 2.34, 0], shape: box(0.82, 0.12, 0.82), role: 'pal_wall_top' }] }],
  },
  stairs_down: {
    roles: { ...FLOOR_ROLES, pal_stone: '#8c7b5e' },
    parts: [{ name: 'stairs', pivot: [0, 0, 0], at: [0, -0.1, 0], shape: box(1.96, 0.2, 1.96), role: 'pal_stone', extra: [{ at: [0, 0.005, 0], shape: box(1.4, 0.01, 1.4), role: 'pal_dark' }] }],
  },
  mushroom_tall: {
    roles: { pal_stem: '#d8d0b8', pal_cap: '#b8a46a', pal_glow: '#7fc8b0' },
    parts: [{ name: 'mushroom', pivot: [0, 0, 0], at: [0, 0.6, 0], shape: cyl(0.12, 0.18, 1.2, 6), role: 'pal_stem', extra: [{ at: [0, 1.32, 0], shape: cone(0.55, 0.4, 7), role: 'pal_cap' }, { at: [0, 1.1, 0], shape: cyl(0.5, 0.5, 0.04, 7), role: 'pal_glow' }] }],
  },
  mushroom_cluster: {
    roles: { pal_stem: '#d8d0b8', pal_cap: '#b8a46a', pal_glow: '#7fc8b0' },
    parts: [{ name: 'cluster', pivot: [0, 0, 0], at: [0.2, 0.2, 0.1], shape: cyl(0.05, 0.07, 0.4, 5), role: 'pal_stem', extra: [{ at: [0.2, 0.44, 0.1], shape: cone(0.2, 0.15, 6), role: 'pal_cap' }, { at: [-0.2, 0.15, -0.1], shape: cyl(0.04, 0.06, 0.3, 5), role: 'pal_stem' }, { at: [-0.2, 0.33, -0.1], shape: cone(0.16, 0.12, 6), role: 'pal_glow' }] }],
  },
  rubble: {
    roles: WALL_ROLES,
    parts: [{ name: 'rubble', pivot: [0, 0, 0], at: [-0.15, 0.2, 0.1], shape: box(0.5, 0.4, 0.45), role: 'pal_wall', extra: [{ at: [0.25, 0.14, -0.15], shape: box(0.4, 0.28, 0.4), role: 'pal_stone' }, { at: [0.05, 0.48, 0.0], shape: box(0.3, 0.2, 0.3), role: 'pal_wall_top' }] }],
  },
  crate: {
    roles: { pal_wood: '#6a5a48', pal_dark: '#2a2630', pal_stone: '#8c7b5e' },
    parts: [{ name: 'crate', pivot: [0, 0, 0], at: [0, 0.4, 0], shape: box(0.85, 0.8, 0.85), role: 'pal_wood', extra: [{ at: [0, 0.4, 0], shape: box(0.89, 0.12, 0.89), role: 'pal_stone' }] }],
  },
  campfire: {
    roles: { pal_stone: '#8c7b5e', pal_wood: '#6a5a48', pal_dark: '#2a2630' },
    parts: [
      {
        name: 'fire',
        pivot: [0, 0, 0],
        at: [0, 0.05, 0],
        shape: cyl(0.55, 0.6, 0.1, 8),
        role: 'pal_dark',
        extra: [0, 1, 2, 3, 4, 5].map((i) => ({ at: [0.5 * Math.sin((i * Math.PI) / 3), 0.12, 0.5 * Math.cos((i * Math.PI) / 3)] as [number, number, number], shape: box(0.22, 0.2, 0.2), role: 'pal_stone' })),
      },
    ],
  },
  chest: {
    roles: { pal_wood: '#6a5a48', pal_trim: '#e3b54a', pal_dark: '#2a2630' },
    parts: [
      { name: 'base', pivot: [0, 0, 0], at: [0, 0.22, 0], shape: box(0.85, 0.44, 0.55), role: 'pal_wood', extra: [{ at: [0, 0.4, 0.28], shape: box(0.12, 0.14, 0.03), role: 'pal_trim' }] },
      { name: 'lid', pivot: [0, 0.44, -0.27], at: [0, 0.1, 0.27], shape: box(0.87, 0.2, 0.57), role: 'pal_wood', extra: [{ at: [0, 0.1, 0.27], shape: box(0.89, 0.06, 0.12), role: 'pal_trim' }] },
    ],
  },
  trophy_drop: {
    roles: { pal_token: '#efe6d2', pal_dark: '#2a2630' },
    parts: [{ name: 'token', pivot: [0, 0, 0], at: [0, 0.28, 0], shape: box(0.26, 0.34, 0.08), role: 'pal_token', extra: [{ at: [0, 0.47, 0], shape: box(0.05, 0.08, 0.05), role: 'pal_dark' }] }],
  },
  dummy: {
    roles: { pal_wood: '#6a5a48', pal_sack: '#c8b48a', pal_dark: '#2a2630' },
    parts: [
      { name: 'post', pivot: [0, 0, 0], at: [0, 0.5, 0], shape: box(0.1, 1.0, 0.1), role: 'pal_wood' },
      { name: 'sack', pivot: [0, 0.55, 0], at: [0, 0.3, 0], shape: box(0.5, 0.6, 0.36), role: 'pal_sack', extra: [{ at: [0, 0.75, 0], shape: box(0.3, 0.26, 0.3), role: 'pal_sack' }, { at: [0, 0.15, 0], shape: box(0.62, 0.08, 0.08), role: 'pal_wood' }] },
    ],
  },
  // Camp stations: blocks of the right size until the Blender models load.
  trophy_wall: {
    roles: { pal_wood: '#6a5a48', pal_board: '#54473b', pal_trim: '#c9a240' },
    parts: [{ name: 'trophy_wall', pivot: [0, 0, 0], at: [0, 1.15, 0], shape: box(3.6, 2.3, 0.5), role: 'pal_board', extra: [{ at: [0, 2.35, 0], shape: box(3.7, 0.12, 0.6), role: 'pal_wood' }, { at: [0, 2.0, 0.27], shape: box(0.5, 0.18, 0.04), role: 'pal_trim' }] }],
  },
  forge: {
    roles: { pal_wall: '#5a5468', pal_iron: '#4a4d58', pal_glow: '#f2cf5e' },
    parts: [{ name: 'forge', pivot: [0, 0, 0], at: [0.2, 0.4, -0.1], shape: box(1.0, 0.8, 0.9), role: 'pal_wall', extra: [{ at: [0.2, 0.82, -0.1], shape: box(0.7, 0.05, 0.6), role: 'pal_glow' }, { at: [-0.45, 0.6, 0.35], shape: box(0.5, 0.25, 0.25), role: 'pal_iron' }] }],
  },
  codex_lectern: {
    roles: { pal_wood: '#6a5a48', pal_page: '#e6dcc4', pal_glow: '#86dcc4' },
    parts: [{ name: 'codex_lectern', pivot: [0, 0, 0], at: [0, 0.55, 0], shape: box(0.25, 1.1, 0.25), role: 'pal_wood', extra: [{ at: [0, 1.15, 0], shape: box(0.8, 0.08, 0.55), role: 'pal_page' }, { at: [0, 1.2, 0], shape: box(0.3, 0.02, 0.25), role: 'pal_glow' }] }],
  },
  rift_gate: {
    roles: { pal_wall: '#5a5468', pal_seal: '#36504f', pal_glow: '#a48cf0' },
    parts: [{ name: 'rift_gate', pivot: [0, 0, 0], at: [0, 1.5, 0], shape: box(2.4, 3.0, 0.5), role: 'pal_wall', extra: [{ at: [0, 1.5, 0.27], shape: box(1.5, 2.2, 0.04), role: 'pal_seal' }, { at: [0, 1.5, 0.3], shape: box(0.08, 1.4, 0.03), role: 'pal_glow' }] }],
  },
  camp_tent: {
    roles: { pal_canvas: '#cbb68f', pal_dark: '#2a2630' },
    parts: [{ name: 'camp_tent', pivot: [0, 0, 0], at: [0, 0.8, 0], shape: cone(1.2, 1.6, 4), role: 'pal_canvas', extra: [{ at: [0, 0.4, 0.95], shape: box(0.6, 0.8, 0.05), role: 'pal_dark' }] }],
  },
};
