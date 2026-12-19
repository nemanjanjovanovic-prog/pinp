import {
  BALL_MASS,
  BALL_RADIUS,
  buildStandardRack,
  CUSHION_HEIGHT,
  CUSHION_SEGMENTS,
  FIXED_DT,
  FLOOR_Y,
  GRAVITY,
  MINE_BLAST_RADIUS,
  MINE_TRIGGER_RADIUS,
  PICKUP_RADIUS,
  POCKETS,
  PowerupType,
  RAIL_OUTER_L,
  RAIL_OUTER_W,
  SPLIT_ANGLE_RAD,
  TABLE_HALF_L,
  TABLE_HALF_W,
  TNT_BLAST_RADIUS,
  TNT_HALF_SIZE,
  Vec2,
  Vec3,
  WELL_DURATION,
  WELL_RADIUS,
  BallType,
} from '../config.ts';

export type BallState = 'on_table' | 'pocketing' | 'pocketed' | 'off_table';

export interface Quat {
  x: number;
  y: number;
  z: number;
  w: number;
}

export interface BallBody {
  id: number;
  number: number; // 0 = cue, 1..15 = object, 100+ = phantom cue balls
  ballType: BallType;
  pos: Vec3;
  vel: Vec3;
  quat: Quat;
  state: BallState;
  pocketId: number;
  pocketTimer: number;
  pocketStart: Vec3;
  offTableFired: boolean;
  lastBlastTime: number;
  lastBlastChainDepth: number;
  respawnPos: Vec3;
}

export interface PickupOrb {
  id: number;
  type: PowerupType;
  x: number;
  z: number;
  radius: number;
  collected: boolean;
  age: number;
}

export interface MineEntity {
  id: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  ownerPlayer: number;
  armTimer: number;
  armed: boolean;
  triggerRadius: number;
  blastRadius: number;
  fuseTimer: number | null;
  detonated: boolean;
  chainDepth: number;
}

export interface GravityWellEntity {
  id: number;
  x: number;
  z: number;
  radius: number;
  remaining: number;
  duration: number;
  ownerPlayer: number;
}

export interface TntCrateEntity {
  id: number;
  x: number;
  z: number;
  halfSize: number;
  fuseTimer: number | null;
  detonated: boolean;
  rattleTimer: number;
  chainDepth: number;
}

export interface AimPreview {
  hitPoint: Vec2;
  ghostCenter: Vec2;
  hitKind: 'ball' | 'cushion' | 'tnt' | 'none';
  hitBallId: number | null;
  objectDir: Vec2 | null;
  cueDeflectDir: Vec2 | null;
  distance: number;
  splitRays?: Array<{ hit: Vec2; dir: Vec2 }>;
  wellRadius?: number;
}

export interface PhysicsCallbacks {
  onBallBall?: (a: BallBody, b: BallBody, impactSpeed: number) => void;
  onBallCushion?: (ball: BallBody, impactSpeed: number) => void;
  onBallPocket?: (ball: BallBody, pocketId: number) => void;
  onBallOffTable?: (ball: BallBody, causedByBlast: boolean) => void;
  onPickupCollected?: (orb: PickupOrb, ball: BallBody) => void;
  onExplosion?: (
    kind: 'mine' | 'tnt',
    x: number,
    y: number,
    z: number,
    radius: number,
    power: number,
    chainDepth: number,
  ) => void;
  onMineDeployed?: (mine: MineEntity) => void;
  onMineBeep?: (mine: MineEntity) => void;
  onGravityWellSpawned?: (well: GravityWellEntity) => void;
  onGravityWellCollapsed?: (well: GravityWellEntity) => void;
  onSplitShotTriggered?: (x: number, y: number, z: number, phantoms: BallBody[]) => void;
  onTntPrimed?: (crate: TntCrateEntity) => void;
}

export interface ShotSpin {
  top: number;  // -1 (backspin) .. +1 (topspin)
  side: number; // -1 (left) .. +1 (right)
}

const FELT_LINEAR_DECEL = 0.34;
const FELT_DAMPING = 0.19;
const RESTITUTION_BALL = 0.94;
const RESTITUTION_CUSHION = 0.80;
const RESTITUTION_FELT = 0.36;
const STOP_SPEED = 0.014;
const POCKET_DROP_TIME = 0.38;
const CHAIN_FUSE_TIME = 0.095;
const TNT_HIT_FUSE_TIME = 0.14;
const BLAST_GRACE_TIME = 3.2;

export class PhysicsEngine {
  balls: BallBody[] = [];
  pickups: PickupOrb[] = [];
  mines: MineEntity[] = [];
  wells: GravityWellEntity[] = [];
  tntCrates: TntCrateEntity[] = [];

  callbacks: PhysicsCallbacks = {};
  simTime = 0;

  private accumulator = 0;
  private nextEntityId = 1;
  private nextBallId = 1;

  // Armed shot state for current turn
  private armedPowerup: PowerupType | null = null;
  private armedOwnerPlayer = 0;
  private powerupTriggeredThisShot = false;
  private cueSpin: ShotSpin = { top: 0, side: 0 };
  private firstContactSpinApplied = false;
  private cuePreImpactVel: Vec3 = { x: 0, y: 0, z: 0 };
  private maxChainDepthThisShot = 0;

  constructor(callbacks?: PhysicsCallbacks) {
    if (callbacks) this.callbacks = callbacks;
    this.resetRack();
  }

  resetRack(): void {
    this.balls = [];
    this.pickups = [];
    this.mines = [];
    this.wells = [];
    this.tntCrates = [];
    this.accumulator = 0;
    this.simTime = 0;
    this.nextBallId = 1;
    this.armedPowerup = null;
    this.powerupTriggeredThisShot = false;
    this.firstContactSpinApplied = false;
    this.cueSpin = { top: 0, side: 0 };
    this.maxChainDepthThisShot = 0;

    const rack = buildStandardRack();
    for (const spec of rack) {
      this.balls.push({
        id: this.nextBallId++,
        number: spec.number,
        ballType: spec.ballType,
        pos: { x: spec.x, y: spec.y, z: spec.z },
        vel: { x: 0, y: 0, z: 0 },
        quat: { x: 0, y: 0, z: 0, w: 1 },
        state: 'on_table',
        pocketId: -1,
        pocketTimer: 0,
        pocketStart: { x: spec.x, y: spec.y, z: spec.z },
        offTableFired: false,
        lastBlastTime: -999,
        lastBlastChainDepth: 0,
        respawnPos: { x: spec.x, y: spec.y, z: spec.z },
      });
    }
  }

  getCueBall(): BallBody {
    return this.balls[0];
  }

  getMaxChainDepthThisShot(): number {
    return this.maxChainDepthThisShot;
  }

  resetShotMetrics(): void {
    this.maxChainDepthThisShot = 0;
    this.powerupTriggeredThisShot = false;
    this.firstContactSpinApplied = false;
  }

  shootCueBall(
    dirX: number,
    dirZ: number,
    speed: number,
    spin: ShotSpin,
    powerup: PowerupType | null,
    ownerPlayer: number,
  ): void {
    const cue = this.getCueBall();
    if (!cue || cue.state !== 'on_table') return;
    const len = Math.hypot(dirX, dirZ) || 1;
    const nx = dirX / len;
    const nz = dirZ / len;
    cue.vel.x = nx * speed;
    cue.vel.y = 0;
    cue.vel.z = nz * speed;
    this.cuePreImpactVel = { x: cue.vel.x, y: 0, z: cue.vel.z };
    this.cueSpin = {
      top: Math.max(-1, Math.min(1, spin.top)),
      side: Math.max(-1, Math.min(1, spin.side)),
    };
    this.armedPowerup = powerup;
    this.armedOwnerPlayer = ownerPlayer;
    this.resetShotMetrics();
  }

  clearPhantomBalls(): void {
    this.balls = this.balls.filter((b) => b.ballType !== 'phantom');
  }

  removeDetonatedEntities(): void {
    this.mines = this.mines.filter((m) => !m.detonated);
    this.tntCrates = this.tntCrates.filter((c) => !c.detonated);
    this.pickups = this.pickups.filter((p) => !p.collected);
  }

  areAllSettled(): boolean {
    if (this.wells.length > 0) return false;
    for (const m of this.mines) {
      if (!m.detonated && (!m.armed || m.fuseTimer !== null)) return false;
    }
    for (const c of this.tntCrates) {
      if (!c.detonated && c.fuseTimer !== null) return false;
    }
    for (const b of this.balls) {
      if (b.state === 'pocketing') return false;
      if (b.state === 'on_table') {
        const speed = Math.hypot(b.vel.x, b.vel.y, b.vel.z);
        if (speed > STOP_SPEED) return false;
        if (Math.abs(b.pos.y - BALL_RADIUS) > 0.004) return false;
      }
    }
    return true;
  }

  spawnPickup(type: PowerupType, x: number, z: number): PickupOrb {
    const orb: PickupOrb = {
      id: this.nextEntityId++,
      type,
      x,
      z,
      radius: PICKUP_RADIUS,
      collected: false,
      age: 0,
    };
    this.pickups.push(orb);
    return orb;
  }

  spawnTntCrate(x: number, z: number): TntCrateEntity {
    const crate: TntCrateEntity = {
      id: this.nextEntityId++,
      x,
      z,
      halfSize: TNT_HALF_SIZE,
      fuseTimer: null,
      detonated: false,
      rattleTimer: 0,
      chainDepth: 1,
    };
    this.tntCrates.push(crate);
    return crate;
  }

  spawnMineAt(
    x: number,
    z: number,
    vx = 0,
    vy = 0,
    vz = 0,
    ownerPlayer = 0,
    armTimer = 0.28,
  ): MineEntity {
    const mine: MineEntity = {
      id: this.nextEntityId++,
      x,
      y: Math.max(0.014, vy > 0 ? 0.03 : 0.014),
      z,
      vx,
      vy,
      vz,
      ownerPlayer,
      armTimer,
      armed: armTimer <= 0,
      triggerRadius: MINE_TRIGGER_RADIUS,
      blastRadius: MINE_BLAST_RADIUS,
      fuseTimer: null,
      detonated: false,
      chainDepth: 1,
    };
    this.mines.push(mine);
    this.callbacks.onMineDeployed?.(mine);
    return mine;
  }

  spawnGravityWell(x: number, z: number, ownerPlayer = 0, duration = WELL_DURATION): GravityWellEntity {
    const clampedX = Math.max(-TABLE_HALF_W + 0.08, Math.min(TABLE_HALF_W - 0.08, x));
    const clampedZ = Math.max(-TABLE_HALF_L + 0.08, Math.min(TABLE_HALF_L - 0.08, z));
    const well: GravityWellEntity = {
      id: this.nextEntityId++,
      x: clampedX,
      z: clampedZ,
      radius: WELL_RADIUS,
      remaining: duration,
      duration,
      ownerPlayer,
    };
    this.wells.push(well);
    this.callbacks.onGravityWellSpawned?.(well);
    return well;
  }

  isSpotClear(x: number, z: number, minDist = 0.11): boolean {
    if (Math.abs(x) > TABLE_HALF_W - 0.11 || Math.abs(z) > TABLE_HALF_L - 0.11) return false;
    for (const p of POCKETS) {
      if (Math.hypot(x - p.x, z - p.z) < 0.19) return false;
    }
    for (const b of this.balls) {
      if (b.state === 'on_table' && Math.hypot(x - b.pos.x, z - b.pos.z) < minDist) return false;
    }
    for (const m of this.mines) {
      if (!m.detonated && Math.hypot(x - m.x, z - m.z) < minDist * 1.1) return false;
    }
    for (const c of this.tntCrates) {
      if (!c.detonated && Math.hypot(x - c.x, z - c.z) < minDist * 1.2) return false;
    }
    for (const o of this.pickups) {
      if (!o.collected && Math.hypot(x - o.x, z - o.z) < minDist) return false;
    }
    return true;
  }

  findRandomOpenSpot(minDist = 0.13, zMin = -TABLE_HALF_L + 0.16, zMax = TABLE_HALF_L - 0.16): Vec2 | null {
    for (let i = 0; i < 60; i++) {
      const x = (Math.random() * 2 - 1) * (TABLE_HALF_W - 0.14);
      const z = zMin + Math.random() * (zMax - zMin);
      if (this.isSpotClear(x, z, minDist)) {
        return { x, z };
      }
    }
    return null;
  }

  findValidCueRespawnSpot(preferredX = 0, preferredZ = 0.68): Vec3 {
    if (this.isCueSpotValid(preferredX, preferredZ, false)) {
      return { x: preferredX, y: BALL_RADIUS, z: preferredZ };
    }
    for (let r = 0.04; r <= 0.45; r += 0.04) {
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        const x = preferredX + Math.cos(a) * r;
        const z = preferredZ + Math.sin(a) * r;
        if (this.isCueSpotValid(x, z, false)) {
          return { x, y: BALL_RADIUS, z };
        }
      }
    }
    return { x: 0, y: BALL_RADIUS, z: 0.68 };
  }

  isCueSpotValid(x: number, z: number, restrictToKitchen: boolean): boolean {
    const margin = BALL_RADIUS + 0.015;
    if (x < -TABLE_HALF_W + margin || x > TABLE_HALF_W - margin) return false;
    if (z > TABLE_HALF_L - margin) return false;
    if (restrictToKitchen) {
      if (z < 0.62) return false;
    } else if (z < -TABLE_HALF_L + margin) {
      return false;
    }
    for (const p of POCKETS) {
      if (Math.hypot(x - p.x, z - p.z) < p.radius + BALL_RADIUS * 0.5) return false;
    }
    for (const b of this.balls) {
      if (b.ballType === 'cue' || b.state !== 'on_table') continue;
      if (Math.hypot(x - b.pos.x, z - b.pos.z) < BALL_RADIUS * 2.08) return false;
    }
    for (const c of this.tntCrates) {
      if (!c.detonated && Math.hypot(x - c.x, z - c.z) < c.halfSize + BALL_RADIUS + 0.025) return false;
    }
    return true;
  }

  respawnBall(ball: BallBody, spot?: Vec3): void {
    const target = spot ?? ball.respawnPos;
    let x = target.x;
    let z = target.z;
    if (!this.isSpotClearForRespawn(ball.id, x, z)) {
      // Spiral outward from target spot
      for (let r = BALL_RADIUS * 2.15; r < 0.7; r += BALL_RADIUS * 1.1) {
        let found = false;
        for (let i = 0; i < 16; i++) {
          const a = (i / 16) * Math.PI * 2;
          const cx = Math.max(-TABLE_HALF_W + 0.06, Math.min(TABLE_HALF_W - 0.06, target.x + Math.cos(a) * r));
          const cz = Math.max(-TABLE_HALF_L + 0.06, Math.min(TABLE_HALF_L - 0.06, target.z + Math.sin(a) * r));
          if (this.isSpotClearForRespawn(ball.id, cx, cz)) {
            x = cx;
            z = cz;
            found = true;
            break;
          }
        }
        if (found) break;
      }
    }
    ball.state = 'on_table';
    ball.pos.x = x;
    ball.pos.y = BALL_RADIUS;
    ball.pos.z = z;
    ball.vel.x = 0;
    ball.vel.y = 0;
    ball.vel.z = 0;
    ball.pocketId = -1;
    ball.pocketTimer = 0;
    ball.offTableFired = false;
  }

  private isSpotClearForRespawn(ignoreBallId: number, x: number, z: number): boolean {
    if (Math.abs(x) > TABLE_HALF_W - 0.05 || Math.abs(z) > TABLE_HALF_L - 0.05) return false;
    for (const p of POCKETS) {
      if (Math.hypot(x - p.x, z - p.z) < p.radius + 0.02) return false;
    }
    for (const b of this.balls) {
      if (b.id === ignoreBallId || b.state !== 'on_table') continue;
      if (Math.hypot(x - b.pos.x, z - b.pos.z) < BALL_RADIUS * 2.08) return false;
    }
    return true;
  }

  update(dt: number): void {
    const clamped = Math.min(Math.max(dt, 0), 0.05);
    this.accumulator += clamped;
    while (this.accumulator >= FIXED_DT) {
      this.step(FIXED_DT);
      this.accumulator -= FIXED_DT;
    }
  }

  step(dt: number): void {
    this.simTime += dt;

    // Track pre-impact cue velocity for crisp Split Shot spawning
    const cue = this.getCueBall();
    if (cue && cue.state === 'on_table') {
      this.cuePreImpactVel.x = cue.vel.x;
      this.cuePreImpactVel.y = cue.vel.y;
      this.cuePreImpactVel.z = cue.vel.z;
    }

    // 1. Update Gravity Wells (pull & swirl balls, age & collapse)
    for (let i = this.wells.length - 1; i >= 0; i--) {
      const well = this.wells[i];
      well.remaining -= dt;
      for (const b of this.balls) {
        if (b.state !== 'on_table') continue;
        const dx = well.x - b.pos.x;
        const dz = well.z - b.pos.z;
        const dist = Math.hypot(dx, dz);
        if (dist < well.radius && dist > 0.008) {
          const strength = (1 - dist / well.radius);
          const pull = (3.4 + 3.8 * strength) * dt;
          const swirl = (1.6 * strength) * dt;
          const nx = dx / dist;
          const nz = dz / dist;
          // Inward pull + tangential vortex swirl
          b.vel.x += nx * pull - nz * swirl;
          b.vel.z += nz * pull + nx * swirl;
          // Keep core lively without teleporting
          const maxPullSpeed = 3.8;
          const sp = Math.hypot(b.vel.x, b.vel.z);
          if (sp > maxPullSpeed) {
            const k = maxPullSpeed / sp;
            b.vel.x *= k;
            b.vel.z *= k;
          }
        }
      }
      if (well.remaining <= 0) {
        this.wells.splice(i, 1);
        this.callbacks.onGravityWellCollapsed?.(well);
      }
    }

    // 2. Update pickups age
    for (const o of this.pickups) {
      if (!o.collected) o.age += dt;
    }

    // 3. Update Mines (scattering bounce, arming, proximity trigger, fuse)
    for (const m of this.mines) {
      if (m.detonated) continue;
      if (m.y > 0.014 || Math.abs(m.vy) > 0.001 || Math.abs(m.vx) > 0.001 || Math.abs(m.vz) > 0.001) {
        m.vy += GRAVITY * dt;
        m.x += m.vx * dt;
        m.y += m.vy * dt;
        m.z += m.vz * dt;
        // Clamp inside playable felt so mines never vanish off the rim during scatter
        if (m.x < -TABLE_HALF_W + 0.05) { m.x = -TABLE_HALF_W + 0.05; m.vx = Math.abs(m.vx) * 0.55; }
        if (m.x > TABLE_HALF_W - 0.05) { m.x = TABLE_HALF_W - 0.05; m.vx = -Math.abs(m.vx) * 0.55; }
        if (m.z < -TABLE_HALF_L + 0.05) { m.z = -TABLE_HALF_L + 0.05; m.vz = Math.abs(m.vz) * 0.55; }
        if (m.z > TABLE_HALF_L - 0.05) { m.z = TABLE_HALF_L - 0.05; m.vz = -Math.abs(m.vz) * 0.55; }
        if (m.y <= 0.014) {
          m.y = 0.014;
          if (Math.abs(m.vy) > 0.35) {
            m.vy = -m.vy * 0.38;
          } else {
            m.vy = 0;
          }
          m.vx *= 0.80;
          m.vz *= 0.80;
          if (Math.hypot(m.vx, m.vz) < 0.025) {
            m.vx = 0;
            m.vz = 0;
          }
        }
      }
      if (!m.armed) {
        m.armTimer -= dt;
        if (m.armTimer <= 0) {
          m.armed = true;
          this.callbacks.onMineBeep?.(m);
        }
      }
      if (m.fuseTimer !== null) {
        m.fuseTimer -= dt;
        if (m.fuseTimer <= 0) {
          this.detonateMine(m);
        }
      }
    }

    // 4. Update TNT Crate fuses
    for (const c of this.tntCrates) {
      if (c.detonated) continue;
      if (c.rattleTimer > 0) c.rattleTimer = Math.max(0, c.rattleTimer - dt);
      if (c.fuseTimer !== null) {
        c.fuseTimer -= dt;
        if (c.fuseTimer <= 0) {
          this.detonateTnt(c);
        }
      }
    }

    // 5. Integrate ball positions, gravity, friction, rolling quaternions
    for (const b of this.balls) {
      if (b.state === 'pocketed' || b.state === 'off_table') continue;

      if (b.state === 'pocketing') {
        b.pocketTimer += dt;
        const t = Math.min(1, b.pocketTimer / POCKET_DROP_TIME);
        const p = POCKETS[b.pocketId];
        const ease = t * t;
        b.pos.x = b.pocketStart.x + (p.x - b.pocketStart.x) * Math.min(1, t * 1.6);
        b.pos.z = b.pocketStart.z + (p.z - b.pocketStart.z) * Math.min(1, t * 1.6);
        b.pos.y = BALL_RADIUS - ease * 0.14;
        // Gentle roll inside well
        this.applyRollQuat(b, b.vel.x * 0.3, b.vel.z * 0.3, dt);
        if (t >= 1) {
          b.state = 'pocketed';
          b.vel.x = 0;
          b.vel.y = 0;
          b.vel.z = 0;
        }
        continue;
      }

      // On-table / airborne 3D integration
      const insideRim = Math.abs(b.pos.x) <= RAIL_OUTER_W && Math.abs(b.pos.z) <= RAIL_OUTER_L;
      const aboveFelt = b.pos.y > BALL_RADIUS + 0.001;

      if (aboveFelt || !insideRim) {
        b.vel.y += GRAVITY * dt;
      }

      b.pos.x += b.vel.x * dt;
      b.pos.y += b.vel.y * dt;
      b.pos.z += b.vel.z * dt;

      const nowInsideRim = Math.abs(b.pos.x) <= RAIL_OUTER_W && Math.abs(b.pos.z) <= RAIL_OUTER_L;
      const nowInsideFelt = Math.abs(b.pos.x) <= TABLE_HALF_W + 0.02 && Math.abs(b.pos.z) <= TABLE_HALF_L + 0.02;

      if (nowInsideRim && b.pos.y < BALL_RADIUS && b.pos.y > -0.06) {
        // Check if dropping into a pocket hole
        const nearPocket = this.findCapturingPocket(b);
        if (nearPocket) {
          this.startPocketing(b, nearPocket.id);
          continue;
        }
        if (nowInsideFelt || b.vel.y < 0) {
          b.pos.y = BALL_RADIUS;
          if (Math.abs(b.vel.y) > 0.25) {
            b.vel.y = -b.vel.y * RESTITUTION_FELT;
          } else {
            b.vel.y = 0;
          }
        }
      }

      // Check off-table drop
      if (!nowInsideRim && b.pos.y < -0.04) {
        if (!b.offTableFired) {
          b.offTableFired = true;
          const causedByBlast = (this.simTime - b.lastBlastTime) < BLAST_GRACE_TIME;
          this.callbacks.onBallOffTable?.(b, causedByBlast);
        }
        if (b.pos.y <= FLOOR_Y + BALL_RADIUS) {
          b.pos.y = FLOOR_Y + BALL_RADIUS;
          b.vel.y = Math.abs(b.vel.y) > 0.4 ? -b.vel.y * 0.45 : 0;
          b.vel.x *= 0.92;
          b.vel.z *= 0.92;
          if (Math.hypot(b.vel.x, b.vel.z) < 0.08 && Math.abs(b.vel.y) < 0.05) {
            b.state = 'off_table';
            b.vel.x = 0;
            b.vel.y = 0;
            b.vel.z = 0;
          }
        }
        this.applyRollQuat(b, b.vel.x, b.vel.z, dt);
        continue;
      }

      // Felt friction when resting on felt
      if (nowInsideFelt && b.pos.y <= BALL_RADIUS + 0.002) {
        const horizSpeed = Math.hypot(b.vel.x, b.vel.z);
        if (horizSpeed > 0.0001) {
          const drop = (FELT_LINEAR_DECEL + horizSpeed * FELT_DAMPING) * dt;
          const nextSpeed = Math.max(0, horizSpeed - drop);
          if (nextSpeed < STOP_SPEED && this.wells.length === 0) {
            b.vel.x = 0;
            b.vel.z = 0;
          } else {
            const scale = nextSpeed / horizSpeed;
            b.vel.x *= scale;
            b.vel.z *= scale;
          }
          this.applyRollQuat(b, b.vel.x, b.vel.z, dt);
        }
      } else {
        this.applyRollQuat(b, b.vel.x, b.vel.z, dt);
      }
    }

    // 6. Ball-Ball collisions
    const n = this.balls.length;
    for (let i = 0; i < n; i++) {
      const a = this.balls[i];
      if (a.state !== 'on_table') continue;
      for (let j = i + 1; j < n; j++) {
        const b = this.balls[j];
        if (b.state !== 'on_table') continue;

        const dx = b.pos.x - a.pos.x;
        const dy = b.pos.y - a.pos.y;
        const dz = b.pos.z - a.pos.z;
        const distSq = dx * dx + dy * dy + dz * dz;
        const minDist = BALL_RADIUS * 2;
        if (distSq >= minDist * minDist || distSq < 1e-10) continue;

        const dist = Math.sqrt(distSq);
        const nx = dx / dist;
        const ny = dy / dist;
        const nz = dz / dist;

        // Positional separation
        const overlap = (minDist - dist) * 0.501;
        a.pos.x -= nx * overlap;
        a.pos.y -= ny * overlap;
        a.pos.z -= nz * overlap;
        b.pos.x += nx * overlap;
        b.pos.y += ny * overlap;
        b.pos.z += nz * overlap;

        // Relative velocity along normal
        const rvx = a.vel.x - b.vel.x;
        const rvy = a.vel.y - b.vel.y;
        const rvz = a.vel.z - b.vel.z;
        const velAlongNormal = rvx * nx + rvy * ny + rvz * nz;

        if (velAlongNormal > 0) {
          const impulse = ((1 + RESTITUTION_BALL) * velAlongNormal) * 0.5;
          a.vel.x -= impulse * nx;
          a.vel.y -= impulse * ny;
          a.vel.z -= impulse * nz;
          b.vel.x += impulse * nx;
          b.vel.y += impulse * ny;
          b.vel.z += impulse * nz;

          // Cue spin follow-through on first object ball contact
          const isCueHit = a.ballType === 'cue' || b.ballType === 'cue';
          if (isCueHit && !this.firstContactSpinApplied && (a.ballType !== 'phantom' && b.ballType !== 'phantom')) {
            this.firstContactSpinApplied = true;
            const cueBall = a.ballType === 'cue' ? a : b;
            const dirX = a.ballType === 'cue' ? nx : -nx;
            const dirZ = a.ballType === 'cue' ? nz : -nz;
            const spinFactor = velAlongNormal * 0.65;
            cueBall.vel.x += dirX * this.cueSpin.top * spinFactor;
            cueBall.vel.z += dirZ * this.cueSpin.top * spinFactor;
          }

          this.callbacks.onBallBall?.(a, b, velAlongNormal);

          // Trigger armed cue powerup on first solid ball impact
          if (
            isCueHit &&
            this.armedPowerup &&
            !this.powerupTriggeredThisShot &&
            a.ballType !== 'phantom' &&
            b.ballType !== 'phantom'
          ) {
            const cueBall = a.ballType === 'cue' ? a : b;
            const other = a.ballType === 'cue' ? b : a;
            const ix = (cueBall.pos.x + other.pos.x) * 0.5;
            const iy = (cueBall.pos.y + other.pos.y) * 0.5;
            const iz = (cueBall.pos.z + other.pos.z) * 0.5;
            this.triggerArmedPowerup(ix, iy, iz, this.cuePreImpactVel, true);
          }
        }
      }
    }

    // 7. Cushion segments & pocket lips
    for (const b of this.balls) {
      if (b.state !== 'on_table') continue;
      if (b.pos.y < CUSHION_HEIGHT + BALL_RADIUS) {
        for (const seg of CUSHION_SEGMENTS) {
          const sx = seg.x2 - seg.x1;
          const sz = seg.z2 - seg.z1;
          const lenSq = sx * sx + sz * sz;
          if (lenSq < 1e-8) continue;
          const t = Math.max(0, Math.min(1, ((b.pos.x - seg.x1) * sx + (b.pos.z - seg.z1) * sz) / lenSq));
          const cx = seg.x1 + t * sx;
          const cz = seg.z1 + t * sz;
          const dx = b.pos.x - cx;
          const dz = b.pos.z - cz;
          const distSq = dx * dx + dz * dz;
          if (distSq >= BALL_RADIUS * BALL_RADIUS || distSq < 1e-10) continue;

          const dist = Math.sqrt(distSq);
          const nx = dx / dist;
          const nz = dz / dist;
          const push = BALL_RADIUS - dist;
          b.pos.x += nx * push;
          b.pos.z += nz * push;

          const vn = b.vel.x * nx + b.vel.z * nz;
          if (vn < 0) {
            const impactSpeed = -vn;
            b.vel.x -= (1 + RESTITUTION_CUSHION) * vn * nx;
            b.vel.z -= (1 + RESTITUTION_CUSHION) * vn * nz;

            // Subtle sidespin english deflection on cushion hit
            if (b.ballType === 'cue' && Math.abs(this.cueSpin.side) > 0.05) {
              const tx = -nz;
              const tz = nx;
              b.vel.x += tx * this.cueSpin.side * Math.min(impactSpeed, 3.0) * 0.32;
              b.vel.z += tz * this.cueSpin.side * Math.min(impactSpeed, 3.0) * 0.32;
              this.cueSpin.side *= 0.45;
            }

            this.callbacks.onBallCushion?.(b, impactSpeed);

            // Mines / Gravity Well can also deploy off a cushion bank shot
            if (
              b.ballType === 'cue' &&
              this.armedPowerup &&
              this.armedPowerup !== 'split_shot' &&
              !this.powerupTriggeredThisShot
            ) {
              this.triggerArmedPowerup(cx, b.pos.y, cz, this.cuePreImpactVel, false);
            }
          }
        }
      }

      // Pocket lip pull & capture
      if (b.pos.y < 0.065) {
        for (const p of POCKETS) {
          const dx = p.x - b.pos.x;
          const dz = p.z - b.pos.z;
          const dist = Math.hypot(dx, dz);
          if (dist < p.captureRadius) {
            this.startPocketing(b, p.id);
            break;
          }
          if (dist < p.pullRadius && dist > 0.001) {
            // Subtle chamfer lip slope toward hole
            const pull = ((p.pullRadius - dist) / p.pullRadius) * 1.15 * dt;
            b.vel.x += (dx / dist) * pull;
            b.vel.z += (dz / dist) * pull;
          }
        }
      }
    }

    // 8. Pickups, Armed Mines, and TNT Crate contact checks
    for (const b of this.balls) {
      if (b.state !== 'on_table') continue;

      // Pickup orbs (only solid moving balls / cue / phantoms)
      if (b.pos.y < 0.14) {
        for (const o of this.pickups) {
          if (o.collected) continue;
          const dist = Math.hypot(b.pos.x - o.x, b.pos.z - o.z);
          if (dist < o.radius + BALL_RADIUS) {
            o.collected = true;
            this.callbacks.onPickupCollected?.(o, b);
          }
        }
      }

      // Armed mines proximity trigger
      if (b.pos.y < 0.12) {
        for (const m of this.mines) {
          if (m.detonated || !m.armed || m.fuseTimer !== null) continue;
          const dist = Math.hypot(b.pos.x - m.x, b.pos.z - m.z);
          if (dist < m.triggerRadius) {
            m.fuseTimer = 0.04;
            m.chainDepth = Math.max(m.chainDepth, 1);
            this.callbacks.onMineBeep?.(m);
          }
        }
      }

      // TNT Crates (circle vs AABB)
      if (b.pos.y < TNT_HALF_SIZE * 2 + BALL_RADIUS) {
        for (const c of this.tntCrates) {
          if (c.detonated) continue;
          const clampedX = Math.max(c.x - c.halfSize, Math.min(c.x + c.halfSize, b.pos.x));
          const clampedZ = Math.max(c.z - c.halfSize, Math.min(c.z + c.halfSize, b.pos.z));
          const dx = b.pos.x - clampedX;
          const dz = b.pos.z - clampedZ;
          const distSq = dx * dx + dz * dz;
          if (distSq < BALL_RADIUS * BALL_RADIUS) {
            const dist = Math.sqrt(distSq) || 0.0001;
            const nx = dx / dist;
            const nz = dz / dist;
            b.pos.x += nx * (BALL_RADIUS - dist + 0.001);
            b.pos.z += nz * (BALL_RADIUS - dist + 0.001);
            const vn = b.vel.x * nx + b.vel.z * nz;
            if (vn < 0) {
              b.vel.x -= 1.6 * vn * nx;
              b.vel.z -= 1.6 * vn * nz;
            }
            c.rattleTimer = 0.25;
            if (c.fuseTimer === null) {
              c.fuseTimer = TNT_HIT_FUSE_TIME;
              c.chainDepth = 1;
              this.callbacks.onTntPrimed?.(c);
            }
            // If cue ball with armed powerup hits a TNT crate directly, trigger it!
            if (b.ballType === 'cue' && this.armedPowerup && !this.powerupTriggeredThisShot) {
              this.triggerArmedPowerup(c.x, BALL_RADIUS, c.z, this.cuePreImpactVel, true);
            }
          }
        }
      }
    }
  }

  private triggerArmedPowerup(
    ix: number,
    iy: number,
    iz: number,
    preVel: Vec3,
    hitBallOrTnt: boolean,
  ): void {
    const p = this.armedPowerup;
    if (!p) return;
    if (p === 'split_shot' && !hitBallOrTnt) return;
    this.powerupTriggeredThisShot = true;
    this.armedPowerup = null;

    if (p === 'split_shot') {
      const baseSpeed = Math.max(2.1, Math.hypot(preVel.x, preVel.z) * 0.88);
      const baseAngle = Math.atan2(preVel.z, preVel.x);
      const phantoms: BallBody[] = [];
      for (const offset of [-SPLIT_ANGLE_RAD, SPLIT_ANGLE_RAD]) {
        const ang = baseAngle + offset;
        const dirX = Math.cos(ang);
        const dirZ = Math.sin(ang);
        const px = Math.max(-TABLE_HALF_W + BALL_RADIUS * 1.2, Math.min(TABLE_HALF_W - BALL_RADIUS * 1.2, ix + dirX * (BALL_RADIUS * 1.35)));
        const pz = Math.max(-TABLE_HALF_L + BALL_RADIUS * 1.2, Math.min(TABLE_HALF_L - BALL_RADIUS * 1.2, iz + dirZ * (BALL_RADIUS * 1.35)));
        const phantom: BallBody = {
          id: this.nextBallId++,
          number: 100 + phantoms.length,
          ballType: 'phantom',
          pos: { x: px, y: BALL_RADIUS, z: pz },
          vel: { x: dirX * baseSpeed, y: 0, z: dirZ * baseSpeed },
          quat: { x: 0, y: 0, z: 0, w: 1 },
          state: 'on_table',
          pocketId: -1,
          pocketTimer: 0,
          pocketStart: { x: px, y: BALL_RADIUS, z: pz },
          offTableFired: false,
          lastBlastTime: -999,
          lastBlastChainDepth: 0,
          respawnPos: { x: px, y: BALL_RADIUS, z: pz },
        };
        this.balls.push(phantom);
        phantoms.push(phantom);
      }
      this.callbacks.onSplitShotTriggered?.(ix, iy, iz, phantoms);
      return;
    }

    if (p === 'gravity_well') {
      this.spawnGravityWell(ix, iz, this.armedOwnerPlayer, WELL_DURATION);
      return;
    }

    if (p === 'cluster_mines') {
      const baseAngle = Math.random() * Math.PI * 2;
      for (let i = 0; i < 3; i++) {
        const ang = baseAngle + (i * Math.PI * 2) / 3;
        const scatterSpeed = 0.72 + Math.random() * 0.38;
        this.spawnMineAt(
          Math.max(-TABLE_HALF_W + 0.08, Math.min(TABLE_HALF_W - 0.08, ix)),
          Math.max(-TABLE_HALF_L + 0.08, Math.min(TABLE_HALF_L - 0.08, iz)),
          Math.cos(ang) * scatterSpeed,
          1.35 + Math.random() * 0.35,
          Math.sin(ang) * scatterSpeed,
          this.armedOwnerPlayer,
          0.32,
        );
      }
    }
  }

  private detonateMine(mine: MineEntity): void {
    if (mine.detonated) return;
    mine.detonated = true;
    const chain = mine.chainDepth;
    this.maxChainDepthThisShot = Math.max(this.maxChainDepthThisShot, chain);
    this.applyRadialExplosion('mine', mine.x, mine.y + 0.015, mine.z, mine.blastRadius, 3.85, 1.55, chain);
  }

  private detonateTnt(crate: TntCrateEntity): void {
    if (crate.detonated) return;
    crate.detonated = true;
    const chain = crate.chainDepth;
    this.maxChainDepthThisShot = Math.max(this.maxChainDepthThisShot, chain);
    this.applyRadialExplosion('tnt', crate.x, 0.05, crate.z, TNT_BLAST_RADIUS, 5.25, 2.35, chain);
  }

  private applyRadialExplosion(
    kind: 'mine' | 'tnt',
    ex: number,
    ey: number,
    ez: number,
    radius: number,
    horizPower: number,
    vertPower: number,
    chainDepth: number,
  ): void {
    this.callbacks.onExplosion?.(kind, ex, ey, ez, radius, horizPower, chainDepth);

    for (const b of this.balls) {
      if (b.state !== 'on_table') continue;
      const dx = b.pos.x - ex;
      const dz = b.pos.z - ez;
      const dist = Math.hypot(dx, dz);
      if (dist > radius) continue;

      const falloff = Math.max(0.18, 1 - dist / radius);
      const inv = dist > 0.001 ? 1 / dist : 0;
      const nx = dist > 0.001 ? dx * inv : Math.cos(b.id * 2.1);
      const nz = dist > 0.001 ? dz * inv : Math.sin(b.id * 2.1);

      b.vel.x += nx * horizPower * falloff;
      b.vel.z += nz * horizPower * falloff;
      b.vel.y += vertPower * falloff;
      b.lastBlastTime = this.simTime;
      b.lastBlastChainDepth = Math.max(b.lastBlastChainDepth, chainDepth);

      // Tiny lift off felt to allow wild hops
      if (b.pos.y <= BALL_RADIUS + 0.002) {
        b.pos.y = BALL_RADIUS + 0.005;
      }
    }

    // Chain-detonate nearby armed/idle mines
    for (const m of this.mines) {
      if (m.detonated || m.fuseTimer !== null) continue;
      const dist = Math.hypot(m.x - ex, m.z - ez);
      if (dist <= radius * 1.05) {
        m.fuseTimer = CHAIN_FUSE_TIME;
        m.chainDepth = chainDepth + 1;
      }
    }

    // Chain-detonate nearby TNT crates
    for (const c of this.tntCrates) {
      if (c.detonated || c.fuseTimer !== null) continue;
      const dist = Math.hypot(c.x - ex, c.z - ez);
      if (dist <= radius * 1.08) {
        c.fuseTimer = CHAIN_FUSE_TIME;
        c.chainDepth = chainDepth + 1;
        this.callbacks.onTntPrimed?.(c);
      }
    }
  }

  private findCapturingPocket(b: BallBody) {
    for (const p of POCKETS) {
      if (Math.hypot(b.pos.x - p.x, b.pos.z - p.z) < p.captureRadius) return p;
    }
    return null;
  }

  private startPocketing(b: BallBody, pocketId: number): void {
    if (b.state !== 'on_table') return;
    b.state = 'pocketing';
    b.pocketId = pocketId;
    b.pocketTimer = 0;
    b.pocketStart = { x: b.pos.x, y: b.pos.y, z: b.pos.z };
    this.callbacks.onBallPocket?.(b, pocketId);
  }

  private applyRollQuat(b: BallBody, vx: number, vz: number, dt: number): void {
    const speed = Math.hypot(vx, vz);
    if (speed < 1e-5) return;
    const angle = (speed * dt) / BALL_RADIUS;
    // Axis perpendicular to velocity in XZ plane: (vz, 0, -vx) normalized
    const ax = vz / speed;
    const az = -vx / speed;
    const half = angle * 0.5;
    const s = Math.sin(half);
    const dqX = ax * s;
    const dqY = 0;
    const dqZ = az * s;
    const dqW = Math.cos(half);

    // q = dq * q
    const q = b.quat;
    const nx = dqW * q.x + dqX * q.w + dqY * q.z - dqZ * q.y;
    const ny = dqW * q.y - dqX * q.z + dqY * q.w + dqZ * q.x;
    const nz = dqW * q.z + dqX * q.y - dqY * q.x + dqZ * q.w;
    const nw = dqW * q.w - dqX * q.x - dqY * q.y - dqZ * q.z;
    const inv = 1 / (Math.hypot(nx, ny, nz, nw) || 1);
    q.x = nx * inv;
    q.y = ny * inv;
    q.z = nz * inv;
    q.w = nw * inv;
  }

  /**
   * Real-time raycast aim guide for the cue ball.
   * Supports ball contact, ghost-ball deflection vectors, TNT hits, Split Shot ±18° fan, and Gravity Well radius!
   */
  computeAimPreview(dirX: number, dirZ: number, armedPowerup: PowerupType | null): AimPreview {
    const cue = this.getCueBall();
    const ox = cue.pos.x;
    const oz = cue.pos.z;
    const len = Math.hypot(dirX, dirZ) || 1;
    const dx = dirX / len;
    const dz = dirZ / len;

    const primary = this.castBallRay(ox, oz, dx, dz, cue.id);
    const preview: AimPreview = {
      hitPoint: primary.hitPoint,
      ghostCenter: primary.ghostCenter,
      hitKind: primary.hitKind,
      hitBallId: primary.hitBallId,
      objectDir: primary.objectDir,
      cueDeflectDir: primary.cueDeflectDir,
      distance: primary.distance,
    };

    if (armedPowerup === 'split_shot' && (primary.hitKind === 'ball' || primary.hitKind === 'tnt')) {
      const baseAngle = Math.atan2(dz, dx);
      preview.splitRays = [-SPLIT_ANGLE_RAD, SPLIT_ANGLE_RAD].map((offset) => {
        const rx = Math.cos(baseAngle + offset);
        const rz = Math.sin(baseAngle + offset);
        const res = this.castBallRay(primary.ghostCenter.x, primary.ghostCenter.z, rx, rz, cue.id);
        return { hit: res.ghostCenter, dir: { x: rx, z: rz } };
      });
    } else if (armedPowerup === 'gravity_well') {
      preview.wellRadius = WELL_RADIUS;
    }

    return preview;
  }

  private castBallRay(ox: number, oz: number, dx: number, dz: number, ignoreBallId: number) {
    let bestT = 3.2;
    let hitKind: AimPreview['hitKind'] = 'none';
    let hitBallId: number | null = null;
    let hitPoint: Vec2 = { x: ox + dx * bestT, z: oz + dz * bestT };
    let ghostCenter: Vec2 = { x: hitPoint.x, z: hitPoint.z };
    let objectDir: Vec2 | null = null;
    let cueDeflectDir: Vec2 | null = null;

    // Intersect other balls (inflated radius = 2 * BALL_RADIUS)
    const R = BALL_RADIUS * 2;
    const R2 = R * R;
    for (const b of this.balls) {
      if (b.id === ignoreBallId || b.state !== 'on_table') continue;
      const fx = b.pos.x - ox;
      const fz = b.pos.z - oz;
      const proj = fx * dx + fz * dz;
      if (proj <= 0) continue;
      const perpSq = fx * fx + fz * fz - proj * proj;
      if (perpSq >= R2) continue;
      const thc = Math.sqrt(R2 - perpSq);
      const t = proj - thc;
      if (t > 0.002 && t < bestT) {
        bestT = t;
        hitKind = 'ball';
        hitBallId = b.id;
        ghostCenter = { x: ox + dx * t, z: oz + dz * t };
        const nx = (b.pos.x - ghostCenter.x) / R;
        const nz = (b.pos.z - ghostCenter.z) / R;
        hitPoint = { x: ghostCenter.x + nx * BALL_RADIUS, z: ghostCenter.z + nz * BALL_RADIUS };
        objectDir = { x: nx, z: nz };
        // Tangent deflection for cue ball
        const dot = dx * nx + dz * nz;
        const tx = dx - dot * nx;
        const tz = dz - dot * nz;
        const tLen = Math.hypot(tx, tz);
        cueDeflectDir = tLen > 0.02 ? { x: tx / tLen, z: tz / tLen } : null;
      }
    }

    // Intersect TNT crates (approximate bounding circle for smooth aim preview)
    for (const c of this.tntCrates) {
      if (c.detonated) continue;
      const tr = c.halfSize + BALL_RADIUS;
      const fx = c.x - ox;
      const fz = c.z - oz;
      const proj = fx * dx + fz * dz;
      if (proj <= 0) continue;
      const perpSq = fx * fx + fz * fz - proj * proj;
      if (perpSq >= tr * tr) continue;
      const t = proj - Math.sqrt(tr * tr - perpSq);
      if (t > 0.002 && t < bestT) {
        bestT = t;
        hitKind = 'tnt';
        hitBallId = null;
        ghostCenter = { x: ox + dx * t, z: oz + dz * t };
        hitPoint = { x: c.x, z: c.z };
        objectDir = null;
        cueDeflectDir = null;
      }
    }

    // Intersect rails (exact inner bounds minus BALL_RADIUS)
    const minX = -TABLE_HALF_W + BALL_RADIUS;
    const maxX = TABLE_HALF_W - BALL_RADIUS;
    const minZ = -TABLE_HALF_L + BALL_RADIUS;
    const maxZ = TABLE_HALF_L - BALL_RADIUS;
    const railCandidates: Array<{ t: number; nx: number; nz: number }> = [];
    if (dx < -1e-6) railCandidates.push({ t: (minX - ox) / dx, nx: 1, nz: 0 });
    if (dx > 1e-6) railCandidates.push({ t: (maxX - ox) / dx, nx: -1, nz: 0 });
    if (dz < -1e-6) railCandidates.push({ t: (minZ - oz) / dz, nx: 0, nz: 1 });
    if (dz > 1e-6) railCandidates.push({ t: (maxZ - oz) / dz, nx: 0, nz: -1 });
    for (const cand of railCandidates) {
      if (cand.t > 0.002 && cand.t < bestT) {
        bestT = cand.t;
        hitKind = 'cushion';
        hitBallId = null;
        ghostCenter = { x: ox + dx * cand.t, z: oz + dz * cand.t };
        hitPoint = { x: ghostCenter.x - cand.nx * BALL_RADIUS, z: ghostCenter.z - cand.nz * BALL_RADIUS };
        const dot = dx * cand.nx + dz * cand.nz;
        objectDir = { x: dx - 2 * dot * cand.nx, z: dz - 2 * dot * cand.nz };
        cueDeflectDir = null;
      }
    }

    return { hitPoint, ghostCenter, hitKind, hitBallId, objectDir, cueDeflectDir, distance: bestT };
  }

  getBallMass(): number {
    return BALL_MASS;
  }
}
