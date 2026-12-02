/**
 * A bot that plays runs: walks in, fights at its frame's range, dodges telegraphs and enemy shots,
 * picks up drops and decides what to do with them, rests at campfires, and takes the far door. Used
 * by the pacing and run tests (and attract mode). It only reads sim state and issues the same inputs
 * and commands a player would.
 */
import { segDist } from '../sim/combat/combat';
import type { TrophyItem } from '../sim/combat/loadout';
import { feel } from '../sim/constants';
import type { SocketKey } from '../sim/run';
import type { Sim } from '../sim/sim';
import type { InputFrame } from '../sim/types';

export interface RunBotOptions {
  /** After the boss: 'surface' (default) or 'delve'. */
  afterBoss?: 'surface' | 'delve';
}

/** Preferred distance from the target, by frame. */
const RANGE: Record<string, number> = { longbow: 5.5, daggers: 1.1, warhammer: 1.8 };

export class RunBot {
  private t = 0;
  private strafe = 1;
  /** Unsticking: where we were a moment ago, and how long to sidestep. */
  private lastX = 0;
  private lastZ = 0;
  private sidestep = 0;
  private side = 1;
  /** Drops it decided to leave: it does not go back for them. */
  private readonly left = new Set<number>();
  /** Ticks since its attacks last landed (no line of sight: move). */
  private sinceHit = 0;
  constructor(private readonly opts: RunBotOptions = {}) {}

  /** Resolve any choice the run is waiting on. Returns true if it did. */
  decide(sim: Sim): boolean {
    const run = sim.run;
    if (!run) return false;
    if (run.pending) {
      const it = run.pending.item;
      const l = sim.combat.loadout;
      const slots: [SocketKey, TrophyItem | null][] = [
        ['w0', l.weapon[0]],
        ['w1', l.weapon[1]],
        ['boots', l.boots],
        ['armor', l.armor],
      ];
      const empty = slots.find(([, x]) => x === null);
      const weaker = slots.find(([, x]) => x !== null && x.quality < it.quality);
      if (empty) run.socketPending(sim, empty[0]);
      else if (weaker) run.socketPending(sim, weaker[0]);
      else if (!run.stashPending()) {
        this.left.add(run.pending.id);
        run.leavePending();
      }
      return true;
    }
    if (run.choiceReady) {
      if (this.opts.afterBoss === 'delve') run.delve(sim);
      else run.surface(sim);
      return true;
    }
    return false;
  }

  input(sim: Sim, out: InputFrame): InputFrame {
    this.t++;
    out.moveX = 0;
    out.moveZ = 0;
    out.dodge = false;
    out.dodgeX = 0;
    out.dodgeZ = 0;
    const run = sim.run;
    const p = sim.player;
    const room = sim.room;
    const c = sim.combat;
    if (!run || run.phase === 'over') return out;
    // Stuck against a prop: sidestep for a moment (a player would just walk round it).
    if (this.t % 20 === 0) {
      const moved = Math.sqrt((p.x - this.lastX) * (p.x - this.lastX) + (p.z - this.lastZ) * (p.z - this.lastZ));
      if (moved < 0.1 && this.sidestep <= 0 && c.hostilesAlive() === 0) {
        this.sidestep = 45;
        this.side = p.x > 0 ? -1 : 1;
      }
      this.lastX = p.x;
      this.lastZ = p.z;
    }
    const go = (tx: number, tz: number, speed = 1): void => {
      const dx = tx - p.x;
      const dz = tz - p.z;
      const d = Math.sqrt(dx * dx + dz * dz);
      if (d < 0.15) return;
      out.moveX = (dx / d) * speed;
      out.moveZ = (dz / d) * speed;
      if (this.sidestep > 0) {
        this.sidestep--;
        out.moveX = this.side;
        out.moveZ = 0.25;
      }
    };

    // Danger first: a telegraph about to land on us (or a charge's lane), or an enemy shot about to hit.
    for (const tg of c.telegraphs) {
      if (!tg.alive || tg.active) continue;
      const inside =
        tg.shape === 'circle'
          ? Math.sqrt((p.x - tg.x) * (p.x - tg.x) + (p.z - tg.z) * (p.z - tg.z)) < tg.length + feel.PLAYER_RADIUS
          : segDist(p.x, p.z, tg.x, tg.z, tg.x + tg.dx * tg.length, tg.z + tg.dz * tg.length) < tg.width / 2 + feel.PLAYER_RADIUS + 0.2;
      if (!inside) continue;
      // Out sideways (lines) or away from the centre (circles), toward the middle of the room.
      let ux = tg.shape === 'circle' ? p.x - tg.x : -tg.dz;
      let uz = tg.shape === 'circle' ? p.z - tg.z : tg.dx;
      if (tg.shape !== 'circle' && ux * -p.x + uz * -p.z < 0) {
        ux = -ux;
        uz = -uz;
      }
      const l = Math.sqrt(ux * ux + uz * uz) || 1;
      if (p.dodgeCd <= 0 && (tg.lane || tg.t >= tg.time * 0.55)) {
        out.dodge = true;
        out.dodgeX = ux / l;
        out.dodgeZ = uz / l;
        return out;
      }
      // No dodge to spend: walk out of bursts. Lines are left to the dodge (a warning aims at you and
      // re-aims if you step early; walking across a charge's lanes tends to meet the charger).
      if (p.dodgeCd > 0 && tg.shape === 'circle') {
        out.moveX = ux / l;
        out.moveZ = uz / l;
        return out;
      }
    }
    if (p.dodgeCd <= 0) {
      for (const pr of c.projectiles) {
        if (!pr.alive || pr.team !== 'enemy') continue;
        const dx = p.x - pr.x;
        const dz = p.z - pr.z;
        const d = Math.sqrt(dx * dx + dz * dz);
        if (d > 1.8) continue;
        const sp = Math.sqrt(pr.vx * pr.vx + pr.vz * pr.vz) || 1;
        if ((dx * pr.vx + dz * pr.vz) / (d * sp) < 0.8) continue;
        out.dodge = true;
        out.dodgeX = -pr.vz / sp;
        out.dodgeZ = pr.vx / sp;
        return out;
      }
    }

    // No fight: drops, the campfire, the door.
    if (c.hostilesAlive() === 0 || run.phase === 'enter') {
      if (run.phase === 'enter') {
        go(0, room.depth / 2 - 3.5);
        return out;
      }
      const drop = run.drops.find((d) => !d.ignored && !this.left.has(d.id));
      if (drop) {
        go(drop.x, drop.z);
        return out;
      }
      if (run.room.kind === 'campfire' && !run.healedHere) run.heal(sim);
      go(0, -room.depth / 2 - 1);
      return out;
    }

    // Fight: hold the frame's range from the nearest enemy.
    const target = c.nearestEnemy(p.x, p.z, 40);
    if (!target) return out;
    this.sinceHit = sim.events.some((e) => e.type === 'hit') ? 0 : this.sinceHit + 1;
    if (this.sinceHit > 180 && this.sinceHit % 240 < 70) {
      // Nothing is landing (a prop in the way): sidestep to find a line.
      const dx = target.x - p.x;
      const dz = target.z - p.z;
      const d = Math.sqrt(dx * dx + dz * dz) || 1;
      out.moveX = (-dz / d) * this.strafe;
      out.moveZ = (dx / d) * this.strafe;
      return out;
    }
    const want = RANGE[c.frame.id] ?? 3;
    const dx = target.x - p.x;
    const dz = target.z - p.z;
    const d = Math.sqrt(dx * dx + dz * dz) || 1;
    if (this.t % 150 === 0) this.strafe = -this.strafe;
    if (c.frame.rule === 'moving') {
      // Daggers: circle the target close in, never stop.
      const k = (d - want) * 0.8;
      out.moveX = (dx / d) * k + (-dz / d) * this.strafe;
      out.moveZ = (dz / d) * k + (dx / d) * this.strafe;
      const l = Math.sqrt(out.moveX * out.moveX + out.moveZ * out.moveZ) || 1;
      out.moveX /= l;
      out.moveZ /= l;
    } else if (Math.abs(d - want) > 1.2) {
      const s = d > want ? 1 : -1;
      out.moveX = (dx / d) * s;
      out.moveZ = (dz / d) * s;
    }
    // Still frames: otherwise stand and let the frame work.
    return out;
  }
}
