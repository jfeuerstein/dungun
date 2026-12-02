/**
 * The behaviour component library. Each component kind (named by trophy data in
 * src/content/trophies.ts) is a set of handlers on the combat events:
 *
 *   apply        once, when the loadout is set (boots change the dodge style, ...)
 *   spawn        OnProjectileSpawn: a player shot was fired or split off
 *   hit          OnHit: a player attack hit an enemy (shots, melee, slams; never procs)
 *   hurt         OnHurt: the player took a hit
 *   dodgeStart / dodgeTick / dodgeEnd    the dodge
 *   hopLand      a hop landed (hop movement)
 *   tick         every tick
 *
 * Trophies bend to the frame they are on: handlers look at the hit's source (a shot, a melee strike,
 * a slam) and act it out in that frame's language. Procs (explosions, arcs, spread damage) never
 * trigger further procs, and every split shot carries a generation counter, so combinations cannot
 * spiral.
 */
import type { ComponentKind } from '../../content/trophies';
import { DT } from '../constants';
import type { Player } from '../player';
import type { Combat, CombatHost, HitInfo } from './combat';
import type { ActiveComponent } from './loadout';
import { PROJ_LOOK, type Projectile } from './types';

/** Split shots stop splitting at this generation. */
export const MAX_GEN = 2;

export interface Behavior {
  apply?(p: Player, comp: ActiveComponent): void;
  spawn?(c: Combat, h: CombatHost, comp: ActiveComponent, pr: Projectile): void;
  hit?(c: Combat, h: CombatHost, comp: ActiveComponent, hit: HitInfo): void;
  hurt?(c: Combat, h: CombatHost, comp: ActiveComponent, fromX: number, fromZ: number): void;
  dodgeStart?(c: Combat, h: CombatHost, comp: ActiveComponent): void;
  dodgeTick?(c: Combat, h: CombatHost, comp: ActiveComponent): void;
  dodgeEnd?(c: Combat, h: CombatHost, comp: ActiveComponent): void;
  hopLand?(c: Combat, h: CombatHost, comp: ActiveComponent): void;
  tick?(c: Combat, h: CombatHost, comp: ActiveComponent): void;
}

/** Fan of `n` unit directions around (dx, dz), `spread` radians apart. */
function fan(dx: number, dz: number, n: number, spread: number, i: number): [number, number] {
  const a = (i - (n - 1) / 2) * spread;
  const ca = 1 - (a * a) / 2 + (a * a * a * a) / 24;
  const sa = a - (a * a * a) / 6 + (a * a * a * a * a) / 120;
  return [dx * ca - dz * sa, dx * sa + dz * ca];
}

export const BEHAVIORS: Partial<Record<ComponentKind, Behavior>> = {
  // ---------------------------------------------------------------- weapon

  /** Gloop: shots split on hit; strikes fling droplets; slams spray a ring of shards. */
  split: {
    hit(c, h, comp, hit) {
      if (hit.proj && hit.proj.gen >= MAX_GEN) return;
      const gen = (hit.proj?.gen ?? 0) + 1;
      const n = Math.round(comp.p.count) * (hit.source === 'slam' ? 3 : 1);
      const dmg = Math.max(1, hit.amount * comp.p.damage);
      const spread = hit.source === 'slam' ? (Math.PI * 2) / n : comp.p.spread;
      const dx = hit.dx;
      const dz = hit.dx === 0 && hit.dz === 0 ? -1 : hit.dz;
      for (let i = 0; i < n; i++) {
        const [ux, uz] = fan(dx, dz, n, spread, i);
        const s = c.spawnPlayerShot(h, PROJ_LOOK.shard, hit.e.x + ux * (hit.e.radius + 0.15), hit.e.z + uz * (hit.e.radius + 0.15), ux, uz, 16, 0.12, dmg, 6, gen);
        if (s) s.hit[s.hitCount++ % s.hit.length] = hit.e.id;
      }
      h.events.push({ type: 'split', x: hit.e.x, z: hit.e.z, n, color: comp.color });
    },
  },

  /** Shellback: shots ricochet off walls and from enemy to enemy; melee and slams kick out bouncing pebbles. */
  ricochet: {
    spawn(_c, _h, comp, pr) {
      pr.bounce += Math.round(comp.p.bounces);
    },
    hit(c, h, comp, hit) {
      if (hit.proj || hit.source === 'proc') return;
      const n = hit.source === 'slam' ? 3 : 1;
      for (let i = 0; i < n; i++) {
        const t = c.nearestEnemy(hit.e.x, hit.e.z, 8, hit.e.id);
        let ux = t ? t.x - hit.e.x : hit.dx;
        let uz = t ? t.z - hit.e.z : hit.dz;
        if (i > 0) [ux, uz] = fan(ux, uz, n, 1.4, i);
        const l = Math.sqrt(ux * ux + uz * uz) || 1;
        const s = c.spawnPlayerShot(h, PROJ_LOOK.shard, hit.e.x, hit.e.z, ux / l, uz / l, 14, 0.13, hit.amount * 0.5, 9, MAX_GEN);
        if (s) {
          s.bounce = Math.round(comp.p.bounces);
          s.hit[s.hitCount++ % s.hit.length] = hit.e.id;
        }
      }
    },
  },

  /** Wisp: shots pierce enemies and pass through walls; melee reach and slam radius grow (read by the frame). */
  pierce: {
    spawn(_c, _h, comp, pr) {
      pr.pierce += Math.round(comp.p.through);
      pr.passWalls = true;
    },
  },

  /** Boomtoad: every hit bursts in a small radius. */
  explode: {
    hit(c, h, comp, hit) {
      const r = comp.p.radius * (hit.source === 'slam' ? 1.3 : 1);
      c.burst(h, hit.e.x, hit.e.z, r, hit.amount * comp.p.damage, 3, hit.e.id, comp.color);
    },
  },

  /** Stringer: hits tie the enemy into a web with its neighbours; damage to one spreads along the web. */
  tether: {
    hit(c, h, comp, hit) {
      c.tether(h, hit.e, Math.round(comp.p.links), comp.p.range, comp.p.time, comp.p.spread);
    },
  },

  /** Sparkeel: hits arc to nearby enemies. */
  chain: {
    hit(c, h, comp, hit) {
      c.chainFrom(h, hit.e, Math.round(comp.p.arcs) + (hit.source === 'slam' ? 1 : 0), comp.p.range, hit.amount * comp.p.damage, comp.color);
    },
  },

  // ---------------------------------------------------------------- armor

  /** Gloop: when hit, you shed a slime decoy that draws enemies. */
  decoyOnHurt: {
    hurt(c, h, comp) {
      c.addDecoy(h, h.player.x, h.player.z, comp.p.time, 0);
    },
  },

  /** Shellback: standing still reflects projectiles (handled where enemy shots meet the player). */
  reflectStill: {},

  /** Wisp: below a health line, phase out for a while (long cooldown). */
  phaseOut: {
    hurt(c, h, comp) {
      const p = h.player;
      if (p.hp <= 0 || p.hp / p.maxHp > comp.p.below || c.phaseCd > 0) return;
      p.phaseT = comp.p.time;
      p.iframes = Math.max(p.iframes, comp.p.time);
      c.phaseCd = comp.p.cooldown;
      h.events.push({ type: 'phase', on: true });
    },
  },

  /** Boomtoad: taking a hit sends out a shockwave. */
  hurtShockwave: {
    hurt(c, h, comp) {
      c.burst(h, h.player.x, h.player.z, comp.p.radius, comp.p.damage, comp.p.knockback, -1, comp.color, true);
    },
  },

  /** Stringer: attackers (everything close when you are hit) get webbed and slowed. */
  webAttackers: {
    hurt(c, h, comp, fromX, fromZ) {
      const r2 = comp.p.radius * comp.p.radius;
      for (const e of c.enemies) {
        if (!e.alive || e.dummy) continue;
        const dx = e.x - h.player.x;
        const dz = e.z - h.player.z;
        const near = dx * dx + dz * dz <= r2;
        const fx = e.x - fromX;
        const fz = e.z - fromZ;
        const attacker = fx * fx + fz * fz < 1;
        if (near || attacker) c.slowEnemy(e, comp.p.slow, comp.p.time);
      }
      c.addZone('web', h.player.x, h.player.z, h.player.x, h.player.z, comp.p.radius * 2, comp.p.time, comp.p.slow, 0);
    },
  },

  /** Sparkeel: moving builds charge; a hit releases it as lightning at the nearest enemies. */
  chargeRelease: {
    tick(c, h, comp) {
      if (h.player.moveTime > 0 && h.player.dodgeT <= 0) c.charge = Math.min(comp.p.full, c.charge + DT);
    },
    hurt(c, h, comp) {
      if (c.charge <= 0.2) return;
      const k = c.charge / comp.p.full;
      c.charge = 0;
      const n = c.boltsFrom(h, h.player.x, h.player.z, Math.round(comp.p.targets), comp.p.range, comp.p.damage * k, comp.color);
      h.events.push({ type: 'release', x: h.player.x, z: h.player.z, n });
    },
  },

  // ---------------------------------------------------------------- boots

  /** Gloop: the dodge leaves a goo trail that slows enemies. */
  gooTrail: {
    dodgeStart(c, h, comp) {
      c.startTrail(h, 'goo', comp.p.width, comp.p.time, comp.p.slow, 0);
    },
    dodgeTick(c, h) {
      c.extendTrail(h, 'goo');
    },
    dodgeEnd(c, h) {
      c.extendTrail(h, 'goo');
    },
  },

  /** Shellback: the dodge becomes a roll that bounces off walls and launches enemies it hits. */
  rollDodge: {
    apply(p, comp) {
      p.dodgeStyle = 'roll';
      p.dodgeMul = comp.p.distance;
      p.rollBounces = Math.round(comp.p.bounces);
    },
    dodgeTick(c, h, comp) {
      c.rollHits(h, comp.p.damage, comp.p.launch);
    },
  },

  /** Wisp: the dodge becomes a blink teleport. */
  blinkDodge: {
    apply(p, comp) {
      p.dodgeStyle = 'blink';
      p.blinkDistance = comp.p.distance;
    },
  },

  /** Boomtoad: movement becomes hops, each landing a small shockwave. */
  hopMovement: {
    apply(p, comp) {
      p.hopPeriod = comp.p.period;
    },
    hopLand(c, h, comp) {
      c.burst(h, h.player.x, h.player.z, comp.p.radius, comp.p.damage, 4, -1, comp.color, true);
    },
  },

  /** Stringer: the dodge fires a web line that yanks you to a wall. */
  webYank: {
    apply(p, comp) {
      p.dodgeStyle = 'yank';
      p.yankReach = comp.p.reach;
      p.yankSpeed = comp.p.speed;
    },
  },

  /** Sparkeel: the dodge leaves an electrified line. */
  shockLine: {
    dodgeStart(c, h, comp) {
      c.startTrail(h, 'shock', comp.p.width, comp.p.time, 0, comp.p.dps);
    },
    dodgeTick(c, h) {
      c.extendTrail(h, 'shock');
    },
    dodgeEnd(c, h) {
      c.extendTrail(h, 'shock');
    },
  },
};
