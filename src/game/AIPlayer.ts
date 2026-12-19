import {
  AIDifficulty,
  BALL_RADIUS,
  MAX_SHOT_SPEED,
  POCKETS,
} from '../config.ts';
import { PhysicsEngine } from '../physics/PhysicsEngine.ts';
import { GameManager } from './GameManager.ts';

export interface AIShotDecision {
  dirX: number;
  dirZ: number;
  yaw: number;
  speed: number;
  powerupSlot: number | null;
}

/**
 * "Bob 2.0" — fixed successor to the 2004 AI.cpp (which accidentally ran DegToRad on radians!).
 * Evaluates ghost-ball geometry across all legal object balls × 6 pockets with path obstruction checks,
 * and arms Chaos Mode powerups (Split Shot, Gravity Well, Cluster Mines) strategically.
 */
export class AIPlayer {
  chooseShot(physics: PhysicsEngine, gm: GameManager): AIShotDecision {
    const cue = physics.getCueBall();
    const me = gm.currentPlayer;
    const target = me.target;

    const legalBalls = physics.balls.filter((b) => {
      if (b.state !== 'on_table' || b.ballType === 'cue' || b.ballType === 'phantom') return false;
      if (target === 'open') return b.ballType !== 'eight';
      return b.ballType === target;
    });

    // If breaking, blast straight into the rack (and arm Split Shot if available!)
    if (gm.isBreakShot) {
      const splitSlot = gm.gameMode === 'chaos' ? me.inventory.indexOf('split_shot') : -1;
      const jitter = (Math.random() - 0.5) * 0.04;
      const dirX = jitter;
      const dirZ = -1;
      return {
        dirX,
        dirZ,
        yaw: Math.atan2(dirX, -dirZ),
        speed: MAX_SHOT_SPEED * 0.96,
        powerupSlot: splitSlot >= 0 ? splitSlot : null,
      };
    }

    let bestScore = -Infinity;
    let bestDirX = 0;
    let bestDirZ = -1;
    let bestSpeed = MAX_SHOT_SPEED * 0.62;
    let bestDistToObject = 0.8;

    for (const ball of legalBalls) {
      for (const pocket of POCKETS) {
        const bpX = pocket.x - ball.pos.x;
        const bpZ = pocket.z - ball.pos.z;
        const bpDist = Math.hypot(bpX, bpZ);
        if (bpDist < 0.02) continue;
        const bpNx = bpX / bpDist;
        const bpNz = bpZ / bpDist;

        // Ghost ball position directly behind object ball along pocket vector
        const ghostX = ball.pos.x - bpNx * (BALL_RADIUS * 2.01);
        const ghostZ = ball.pos.z - bpNz * (BALL_RADIUS * 2.01);

        const cgX = ghostX - cue.pos.x;
        const cgZ = ghostZ - cue.pos.z;
        const cgDist = Math.hypot(cgX, cgZ);
        if (cgDist < 0.03) continue;
        const cgNx = cgX / cgDist;
        const cgNz = cgZ / cgDist;

        // Cut angle cosine: 1.0 = dead straight, <= 0 = impossible back-cut
        const cutCos = cgNx * bpNx + cgNz * bpNz;
        if (cutCos < 0.22) continue;

        // Check line obstruction from cue -> ghost and ball -> pocket
        if (this.isSegmentBlocked(physics, cue.pos.x, cue.pos.z, ghostX, ghostZ, cue.id, ball.id)) continue;
        if (this.isSegmentBlocked(physics, ball.pos.x, ball.pos.z, pocket.x, pocket.z, cue.id, ball.id)) continue;

        const score = cutCos * 3.0 - cgDist * 0.85 - bpDist * 0.65;
        if (score > bestScore) {
          bestScore = score;
          bestDirX = cgNx;
          bestDirZ = cgNz;
          bestDistToObject = cgDist;
          bestSpeed = Math.min(MAX_SHOT_SPEED * 0.92, 1.55 + (cgDist + bpDist) * 1.15);
        }
      }
    }

    // Fallback: aim directly at the closest legal ball (safety / tap)
    if (bestScore === -Infinity && legalBalls.length > 0) {
      let closest = legalBalls[0];
      let minD = Infinity;
      for (const b of legalBalls) {
        const d = Math.hypot(b.pos.x - cue.pos.x, b.pos.z - cue.pos.z);
        if (d < minD) { minD = d; closest = b; }
      }
      bestDirX = (closest.pos.x - cue.pos.x) / (minD || 1);
      bestDirZ = (closest.pos.z - cue.pos.z) / (minD || 1);
      bestDistToObject = minD;
      bestSpeed = MAX_SHOT_SPEED * 0.66;
    }

    // Apply difficulty-based aim inaccuracy so Easy is fun, Ruthless is scary
    const spreadByDiff: Record<AIDifficulty, number> = {
      easy: 0.085,
      medium: 0.032,
      ruthless: 0.008,
    };
    const spread = spreadByDiff[gm.aiDifficulty];
    const baseAngle = Math.atan2(bestDirZ, bestDirX) + (Math.random() - 0.5) * 2 * spread;
    const dirX = Math.cos(baseAngle);
    const dirZ = Math.sin(baseAngle);

    // Choose a smart Chaos Mode powerup slot if available
    let powerupSlot: number | null = null;
    if (gm.gameMode === 'chaos' && me.inventory.length > 0 && bestDistToObject > 0.25) {
      const chance = gm.aiDifficulty === 'easy' ? 0.35 : gm.aiDifficulty === 'medium' ? 0.52 : 0.68;
      if (Math.random() < chance) {
        if (me.inventory.includes('split_shot') && bestScore < 1.6) {
          powerupSlot = me.inventory.indexOf('split_shot');
        } else if (me.inventory.includes('gravity_well')) {
          powerupSlot = me.inventory.indexOf('gravity_well');
        } else {
          powerupSlot = Math.floor(Math.random() * me.inventory.length);
        }
      }
    }

    return {
      dirX,
      dirZ,
      yaw: Math.atan2(dirX, -dirZ),
      speed: bestSpeed,
      powerupSlot,
    };
  }

  private isSegmentBlocked(
    physics: PhysicsEngine,
    x1: number,
    z1: number,
    x2: number,
    z2: number,
    ignoreA: number,
    ignoreB: number,
  ): boolean {
    const sx = x2 - x1;
    const sz = z2 - z1;
    const lenSq = sx * sx + sz * sz;
    if (lenSq < 1e-6) return false;
    const blockR = BALL_RADIUS * 2.02;
    const blockR2 = blockR * blockR;
    for (const b of physics.balls) {
      if (b.state !== 'on_table' || b.id === ignoreA || b.id === ignoreB) continue;
      const t = Math.max(0, Math.min(1, ((b.pos.x - x1) * sx + (b.pos.z - z1) * sz) / lenSq));
      const cx = x1 + t * sx;
      const cz = z1 + t * sz;
      const d2 = (b.pos.x - cx) ** 2 + (b.pos.z - cz) ** 2;
      if (d2 < blockR2) return true;
    }
    return false;
  }
}
