import {
  AIDifficulty,
  GameMode,
  PlayerMode,
  POWERUP_LIST,
  PowerupType,
} from '../config.ts';
import { BallBody, PhysicsEngine } from '../physics/PhysicsEngine.ts';

export type TargetGroup = 'open' | 'solid' | 'stripe' | 'eight';

export interface PlayerState {
  id: number; // 0 or 1
  name: string;
  isAI: boolean;
  target: TargetGroup;
  inventory: PowerupType[];
  pocketedCount: number;
}

export interface TurnSummary {
  firstBallType: BallBody['ballType'] | null;
  pocketedOwn: boolean;
  pocketedOpponent: boolean;
  pocketedEight: boolean;
  scratched: boolean;
  foulReason: string | null;
  cueOffTable: boolean;
  ballsToRespawn: BallBody[];
}

export class GameManager {
  gameMode: GameMode = 'chaos';
  playerMode: PlayerMode = '1p';
  aiDifficulty: AIDifficulty = 'medium';

  players: [PlayerState, PlayerState];
  currentPlayerIndex = 0;
  turnCount = 0;
  isBreakShot = true;
  ballInHand = false;
  restrictToKitchen = false;
  armedSlot: number | null = null;
  winnerIndex: number | null = null;
  lossReason: string | null = null;

  private turnData!: TurnSummary;
  private physics: PhysicsEngine;
  private onToast?: (text: string, accent?: string) => void;

  constructor(physics: PhysicsEngine, onToast?: (text: string, accent?: string) => void) {
    this.physics = physics;
    this.onToast = onToast;
    this.players = [this.makePlayer(0, 'Player 1', false), this.makePlayer(1, 'Bob 2.0', true)];
    this.resetTurnData();
  }

  private makePlayer(id: number, name: string, isAI: boolean): PlayerState {
    return {
      id,
      name,
      isAI,
      target: 'open',
      inventory: [],
      pocketedCount: 0,
    };
  }

  get currentPlayer(): PlayerState {
    return this.players[this.currentPlayerIndex];
  }

  get opponentPlayer(): PlayerState {
    return this.players[this.currentPlayerIndex === 0 ? 1 : 0];
  }

  get armedPowerup(): PowerupType | null {
    if (this.gameMode !== 'chaos' || this.armedSlot === null) return null;
    return this.currentPlayer.inventory[this.armedSlot] ?? null;
  }

  startNewMatch(mode: GameMode, playerMode: PlayerMode, difficulty: AIDifficulty): void {
    this.gameMode = mode;
    this.playerMode = playerMode;
    this.aiDifficulty = difficulty;
    this.players = [
      this.makePlayer(0, 'Player 1', false),
      this.makePlayer(1, playerMode === '1p' ? 'Bob 2.0' : 'Player 2', playerMode === '1p'),
    ];
    this.currentPlayerIndex = 0;
    this.turnCount = 0;
    this.isBreakShot = true;
    this.ballInHand = true;
    this.restrictToKitchen = true;
    this.armedSlot = null;
    this.winnerIndex = null;
    this.lossReason = null;

    this.physics.resetRack();
    this.resetTurnData();

    if (mode === 'chaos') {
      // Both players begin with 1 fun powerup right out of the gate
      this.players[0].inventory = ['split_shot'];
      this.players[1].inventory = ['cluster_mines'];
      // Start with 2 glowing powerup orbs + 1 juicy TNT crate near mid-table
      this.spawnInitialChaosProps();
    }
  }

  private spawnInitialChaosProps(): void {
    const p1 = this.physics.findRandomOpenSpot(0.14, -0.35, 0.35);
    if (p1) this.physics.spawnPickup('gravity_well', p1.x, p1.z);
    const p2 = this.physics.findRandomOpenSpot(0.14, -0.35, 0.35);
    if (p2) this.physics.spawnPickup('cluster_mines', p2.x, p2.z);

    // Place an enticing occasional TNT crate off to the side near the rack zone
    const tntX = Math.random() < 0.5 ? -0.38 : 0.38;
    const tntZ = -0.36;
    if (this.physics.isSpotClear(tntX, tntZ, 0.12)) {
      this.physics.spawnTntCrate(tntX, tntZ);
    }
  }

  private resetTurnData(): void {
    this.turnData = {
      firstBallType: null,
      pocketedOwn: false,
      pocketedOpponent: false,
      pocketedEight: false,
      scratched: false,
      foulReason: null,
      cueOffTable: false,
      ballsToRespawn: [],
    };
  }

  togglePowerupSlot(slot: number): PowerupType | null {
    if (this.gameMode !== 'chaos') return null;
    if (slot < 0 || slot >= this.currentPlayer.inventory.length) return null;
    this.armedSlot = this.armedSlot === slot ? null : slot;
    return this.armedPowerup;
  }

  consumeArmedPowerup(): PowerupType | null {
    if (this.gameMode !== 'chaos' || this.armedSlot === null) return null;
    const p = this.currentPlayer.inventory[this.armedSlot] ?? null;
    if (p) {
      this.currentPlayer.inventory.splice(this.armedSlot, 1);
      this.armedSlot = null;
    }
    return p;
  }

  awardPickup(type: PowerupType, ball: BallBody): boolean {
    if (this.gameMode !== 'chaos') return false;
    // Award to current shooter (who caused the pickup) if they have room
    const targetPlayer = this.currentPlayer;
    if (targetPlayer.inventory.length >= 3) {
      this.onToast?.(`${targetPlayer.name} inventory full!`, '#f59e0b');
      return false;
    }
    targetPlayer.inventory.push(type);
    const label = type === 'cluster_mines' ? 'CLUSTER MINES' : type === 'gravity_well' ? 'GRAVITY WELL' : 'SPLIT SHOT';
    const byWho = ball.ballType === 'cue' || ball.ballType === 'phantom' ? '' : ` (#${ball.number})`;
    this.onToast?.(`${targetPlayer.name} picked up ${label}${byWho}!`, '#22d3ee');
    return true;
  }

  recordBallBall(a: BallBody, b: BallBody): void {
    if (this.turnData.firstBallType !== null) return;
    if (a.ballType === 'phantom' || b.ballType === 'phantom') return;
    if (a.ballType === 'cue') this.turnData.firstBallType = b.ballType;
    else if (b.ballType === 'cue') this.turnData.firstBallType = a.ballType;
  }

  recordBallPocket(ball: BallBody): void {
    if (ball.ballType === 'phantom') return;
    if (ball.ballType === 'cue') {
      this.turnData.scratched = true;
      this.turnData.foulReason = 'Scratch!';
      this.turnData.ballsToRespawn.push(ball);
      return;
    }
    if (ball.ballType === 'eight') {
      this.turnData.pocketedEight = true;
      return;
    }

    // Standard group assignment when table is open (never assign on break shot)
    if (!this.isBreakShot && this.currentPlayer.target === 'open') {
      const group: TargetGroup = ball.ballType === 'solid' ? 'solid' : 'stripe';
      const oppGroup: TargetGroup = group === 'solid' ? 'stripe' : 'solid';
      this.currentPlayer.target = group;
      this.opponentPlayer.target = oppGroup;
      this.onToast?.(
        `${this.currentPlayer.name} takes ${group === 'solid' ? 'SOLIDS (1–7)' : 'STRIPES (9–15)'}!`,
        '#f472b6',
      );
    }

    if (
      this.currentPlayer.target === 'open' ||
      this.currentPlayer.target === ball.ballType
    ) {
      this.turnData.pocketedOwn = true;
    } else {
      this.turnData.pocketedOpponent = true;
    }
  }

  recordBallOffTable(ball: BallBody, causedByBlast: boolean): void {
    if (ball.ballType === 'phantom') return;
    this.turnData.ballsToRespawn.push(ball);
    if (ball.ballType === 'cue') {
      this.turnData.cueOffTable = true;
      this.turnData.scratched = true;
      this.turnData.foulReason = 'Cue ball off the table!';
      this.onToast?.('OFF THE TABLE! SCRATCH!', '#f43f5e');
    } else if (causedByBlast) {
      // Chaos bonus: launching object balls via TNT/mines is celebrated, NOT a foul!
      this.onToast?.(`BLASTED #${ball.number} OFF THE TABLE!`, '#fb923c');
    } else {
      this.turnData.foulReason = `Ball #${ball.number} knocked off the table!`;
      this.onToast?.(`#${ball.number} OFF THE TABLE!`, '#f43f5e');
    }
  }

  beginShot(): void {
    this.ballInHand = false;
    this.restrictToKitchen = false;
    this.resetTurnData();
  }

  endTurn(): void {
    this.physics.clearPhantomBalls();
    this.physics.removeDetonatedEntities();

    // Respawn any balls flagged during the turn
    for (const b of this.turnData.ballsToRespawn) {
      if (b.ballType === 'cue') {
        const spot = this.physics.findValidCueRespawnSpot();
        this.physics.respawnBall(b, spot);
      } else {
        this.physics.respawnBall(b);
      }
    }

    // Check first-ball-hit legality
    let foul = this.turnData.scratched || this.turnData.foulReason !== null;
    if (!foul && !this.isBreakShot) {
      if (this.turnData.firstBallType === null) {
        foul = true;
        this.turnData.foulReason = 'Missed all balls!';
      } else if (
        this.currentPlayer.target !== 'open' &&
        this.turnData.firstBallType !== this.currentPlayer.target
      ) {
        foul = true;
        this.turnData.foulReason = `Hit wrong ball first (${this.turnData.firstBallType})!`;
      }
    }

    // Update pocketed counts & check 8-ball promotion
    this.updatePlayerCounts();

    // Check 8-ball win/loss
    if (this.turnData.pocketedEight) {
      if (this.currentPlayer.target === 'eight' && !foul && !this.isBreakShot) {
        this.winnerIndex = this.currentPlayerIndex;
        this.lossReason = null;
      } else {
        this.winnerIndex = this.currentPlayerIndex === 0 ? 1 : 0;
        this.lossReason = foul
          ? `${this.currentPlayer.name} fouled while sinking the 8-ball!`
          : `${this.currentPlayer.name} sank the 8-ball too early!`;
      }
      this.resetTurnData();
      return;
    }

    // Determine next shooter
    this.isBreakShot = false;
    this.turnCount++;
    this.armedSlot = null;

    if (foul) {
      this.onToast?.(`FOUL: ${this.turnData.foulReason ?? 'Illegal shot'}`, '#f43f5e');
      this.currentPlayerIndex = this.currentPlayerIndex === 0 ? 1 : 0;
      this.ballInHand = true;
      this.restrictToKitchen = false;
    } else if (this.turnData.pocketedOwn) {
      this.onToast?.(`${this.currentPlayer.name} shoots again!`, '#34d399');
      this.ballInHand = false;
    } else {
      this.currentPlayerIndex = this.currentPlayerIndex === 0 ? 1 : 0;
      this.ballInHand = false;
    }

    // Periodic Chaos Mode spawns
    if (this.gameMode === 'chaos') {
      const alivePickups = this.physics.pickups.filter((p) => !p.collected).length;
      if (this.turnCount % 2 === 0 && alivePickups < 3) {
        const spot = this.physics.findRandomOpenSpot(0.14);
        if (spot) {
          const type = POWERUP_LIST[Math.floor(Math.random() * POWERUP_LIST.length)];
          this.physics.spawnPickup(type, spot.x, spot.z);
        }
      }
      const aliveTnt = this.physics.tntCrates.filter((c) => !c.detonated).length;
      if (this.turnCount % 3 === 0 && aliveTnt < 2 && Math.random() < 0.72) {
        const spot = this.physics.findRandomOpenSpot(0.16);
        if (spot) {
          this.physics.spawnTntCrate(spot.x, spot.z);
          this.onToast?.('TNT CRATE DROPPED!', '#ef4444');
        }
      }
    }

    this.resetTurnData();
  }

  private updatePlayerCounts(): void {
    const remainingSolids = this.physics.balls.filter(
      (b) => b.ballType === 'solid' && b.state !== 'pocketed',
    ).length;
    const remainingStripes = this.physics.balls.filter(
      (b) => b.ballType === 'stripe' && b.state !== 'pocketed',
    ).length;

    for (const p of this.players) {
      if (p.target === 'solid') {
        p.pocketedCount = 7 - remainingSolids;
        if (remainingSolids === 0) p.target = 'eight';
      } else if (p.target === 'stripe') {
        p.pocketedCount = 7 - remainingStripes;
        if (remainingStripes === 0) p.target = 'eight';
      } else if (p.target === 'eight') {
        p.pocketedCount = 7;
      } else {
        p.pocketedCount = 0;
      }
    }
  }

  getRemainingBallNumbers(group: TargetGroup): number[] {
    if (group === 'open') return [];
    if (group === 'eight') return [8];
    return this.physics.balls
      .filter((b) => b.ballType === group && b.state !== 'pocketed')
      .map((b) => b.number)
      .sort((a, b) => a - b);
  }
}
