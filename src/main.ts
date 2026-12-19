import './styles.css';
import {
  AIDifficulty,
  GameMode,
  MAX_SHOT_SPEED,
  PlayerMode,
  POCKETS,
  POWERUP_META,
} from './config.ts';
import { AudioManager } from './audio/AudioManager.ts';
import { AIPlayer, AIShotDecision } from './game/AIPlayer.ts';
import { GameManager } from './game/GameManager.ts';
import { InputManager } from './input/InputManager.ts';
import { PhysicsEngine, ShotSpin } from './physics/PhysicsEngine.ts';
import { TableScene } from './render/TableScene.ts';
import { ScreenState, UIManager } from './ui/UIManager.ts';

type PlayPhase = 'aiming' | 'cue_strike' | 'rolling' | 'ai_thinking';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const uiRoot = document.getElementById('ui-root') as HTMLElement;

const audio = new AudioManager();
const scene = new TableScene(canvas);
const ai = new AIPlayer();

let screen: ScreenState = 'intro';
let phase: PlayPhase = 'aiming';
let currentSpin: ShotSpin = { top: 0, side: 0 };

// Cue strike animation state
let strikeTimer = 0;
const STRIKE_PULL_TIME = 0.16;
const STRIKE_HIT_TIME = 0.08;
let pendingShotSpeed = 0;
let pendingShotPowerNorm = 0;
let strikeHasImpacted = false;

// AI animation state
let aiDecision: AIShotDecision | null = null;
let aiThinkTimer = 0;

// Toast reference (assigned after UIManager init)
let ui!: UIManager;
let gm!: GameManager;

const physics = new PhysicsEngine({
  onBallBall: (a, b, speed) => {
    if (speed > 0.18) audio.playBallBall(speed);
    gm?.recordBallBall(a, b);
  },
  onBallCushion: (_b, speed) => {
    if (speed > 0.15) audio.playCushion(speed);
  },
  onBallPocket: (ball, pocketId) => {
    audio.playPocketDrop();
    const p = POCKETS[pocketId];
    if (p) scene.vfx.spawnPocketPop(p.x, p.z);
    gm?.recordBallPocket(ball);
    ui?.updateHud(gm, false);
  },
  onBallOffTable: (ball, causedByBlast) => {
    audio.playOffTable(); // Authentic 2004 fart4.wav!
    scene.addShake(0.32);
    gm?.recordBallOffTable(ball, causedByBlast);
  },
  onPickupCollected: (orb, ball) => {
    const awarded = gm?.awardPickup(orb.type, ball);
    if (awarded) {
      audio.playPickup();
      scene.vfx.spawnPickupBurst(orb.x, orb.z, POWERUP_META[orb.type].colorHex);
      ui?.updateHud(gm, phase === 'aiming');
    }
  },
  onExplosion: (kind, x, y, z, radius, _power, chainDepth) => {
    audio.playExplosion(kind);
    scene.vfx.spawnExplosion(kind, x, y, z, radius);
    scene.addShake(kind === 'tnt' ? 0.78 : 0.52);
    if (chainDepth >= 2) {
      ui?.showToast(`CHAIN BLAST x${chainDepth}!`, '#ff6a2b');
    } else if (kind === 'tnt') {
      ui?.showToast('BOOM! TNT DETONATED!', '#ef4444');
    }
  },
  onMineBeep: () => {
    audio.playMineBeep();
  },
  onGravityWellSpawned: () => {
    audio.playGravityWell(true);
    scene.addShake(0.35);
    ui?.showToast('GRAVITY WELL OPENED!', '#a855f7');
  },
  onGravityWellCollapsed: () => {
    audio.playGravityWell(false);
  },
  onSplitShotTriggered: (x, y, z) => {
    audio.playSplitShot();
    scene.vfx.spawnSplitBurst(x, y, z);
    scene.addShake(0.3);
    ui?.showToast('SPLIT SHOT x3!', '#22d3ee');
  },
  onTntPrimed: () => {
    audio.playMineBeep();
  },
});

gm = new GameManager(physics, (text, accent) => {
  ui?.showToast(text, accent);
});

function beginShotExecution(powerNorm: number): void {
  if (phase !== 'aiming' && phase !== 'ai_thinking') return;
  pendingShotPowerNorm = Math.max(0.08, Math.min(1, powerNorm));
  pendingShotSpeed = MAX_SHOT_SPEED * pendingShotPowerNorm;
  strikeTimer = 0;
  strikeHasImpacted = false;
  phase = 'cue_strike';
  ui.updateHud(gm, false);
}

const input = new InputManager(
  canvas,
  (cx, cy) => scene.screenPointToFelt(cx, cy),
  {
    onUserInteract: () => audio.unlock(),
    onConfirmIntro: () => {
      audio.unlock();
      screen = 'menu';
      input.inIntro = false;
      ui.setScreen('menu');
    },
    onToggleOverhead: () => {
      scene.toggleOverhead();
    },
    onToggleMenu: () => {
      if (screen === 'playing') {
        screen = 'menu';
        ui.setScreen('menu');
      } else if (screen === 'menu' && gm.winnerIndex === null) {
        screen = 'playing';
        ui.setScreen('playing');
      }
    },
    onToggleMusic: () => {
      audio.unlock();
      audio.setMusicMuted(!audio.musicMuted);
      ui.setAudioLabels(audio.sfxMuted, audio.musicMuted);
    },
    onTogglePowerup: (slot) => {
      if (screen !== 'playing' || phase !== 'aiming' || gm.currentPlayer.isAI) return;
      const armed = gm.togglePowerupSlot(slot);
      if (armed) {
        ui.showToast(`${POWERUP_META[armed].name} ARMED`, POWERUP_META[armed].color);
      }
      ui.updateHud(gm, true);
    },
    onFireShot: (powerNorm) => {
      if (screen !== 'playing' || phase !== 'aiming' || gm.currentPlayer.isAI) return;
      beginShotExecution(powerNorm);
    },
    onMoveCuePlacement: (x, z) => {
      if (!gm.ballInHand || gm.currentPlayer.isAI) return;
      const cue = physics.getCueBall();
      if (physics.isCueSpotValid(x, z, gm.restrictToKitchen)) {
        cue.pos.x = x;
        cue.pos.z = z;
      }
    },
    onConfirmPlacement: () => {
      if (!gm.ballInHand || gm.currentPlayer.isAI) return;
      const cue = physics.getCueBall();
      if (physics.isCueSpotValid(cue.pos.x, cue.pos.z, gm.restrictToKitchen)) {
        gm.ballInHand = false;
        gm.restrictToKitchen = false;
        ui.updateHud(gm, true);
      }
    },
    onPowerChange: (norm) => {
      ui.setPower(norm);
    },
    onResetOrbit: () => {
      scene.orbitYawOffset = 0;
    },
  },
);

ui = new UIManager(uiRoot, {
  onDismissIntro: () => {
    audio.unlock();
    screen = 'menu';
    input.inIntro = false;
    ui.setScreen('menu');
  },
  onStartMatch: (mode: GameMode, playerMode: PlayerMode, diff: AIDifficulty) => {
    audio.unlock();
    scene.vfx.resetAll();
    gm.startNewMatch(mode, playerMode, diff);
    scene.aimYaw = 0;
    scene.orbitYawOffset = 0;
    scene.overheadMode = false;
    currentSpin = { top: 0, side: 0 };
    ui.resetSpinDot();
    ui.setPower(0);
    phase = 'aiming';
    screen = 'playing';
    input.inIntro = false;
    ui.setScreen('playing');
    ui.updateHud(gm, true);
    if (mode === 'chaos') {
      ui.showToast('PINP CHAOS — MINES, WELLS, SPLIT & TNT!', '#ec4899');
    }
  },
  onResume: () => {
    screen = 'playing';
    ui.setScreen('playing');
    ui.updateHud(gm, phase === 'aiming');
  },
  onToggleOverhead: () => scene.toggleOverhead(),
  onToggleSfx: () => {
    audio.unlock();
    audio.setSfxMuted(!audio.sfxMuted);
    ui.setAudioLabels(audio.sfxMuted, audio.musicMuted);
  },
  onToggleMusic: () => {
    audio.unlock();
    audio.setMusicMuted(!audio.musicMuted);
    ui.setAudioLabels(audio.sfxMuted, audio.musicMuted);
  },
  onOpenMenu: () => {
    screen = 'menu';
    ui.setScreen('menu');
  },
  onOpenCredits: () => {
    screen = 'credits';
    ui.setScreen('credits');
  },
  onTogglePowerup: (slot) => {
    if (phase !== 'aiming' || gm.currentPlayer.isAI) return;
    const armed = gm.togglePowerupSlot(slot);
    if (armed) ui.showToast(`${POWERUP_META[armed].name} ARMED`, POWERUP_META[armed].color);
    ui.updateHud(gm, true);
  },
  onSpinChange: (spin) => {
    currentSpin = spin;
  },
  onShootHoldStart: () => {
    audio.unlock();
    if (screen === 'playing' && phase === 'aiming' && !gm.currentPlayer.isAI) {
      input.startCharging();
    }
  },
  onShootHoldEnd: () => {
    if (input.isCharging) input.releaseCharge();
  },
  onPowerScrub: (norm) => {
    if (input.isCharging) input.setManualPower(norm);
  },
});

ui.setScreen('intro');
ui.setAudioLabels(audio.sfxMuted, audio.musicMuted);

// Rolling FPS counter
let lastTime = performance.now();
let fpsFrames = 0;
let fpsAccum = 0;

function tick(now: number): void {
  requestAnimationFrame(tick);
  const dt = Math.min((now - lastTime) / 1000, 0.05);
  lastTime = now;

  fpsFrames++;
  fpsAccum += dt;
  if (fpsAccum >= 0.35) {
    ui.setFps(fpsFrames / fpsAccum);
    fpsFrames = 0;
    fpsAccum = 0;
  }

  // Update input
  input.canAim = screen === 'playing' && phase === 'aiming' && !gm.currentPlayer.isAI;
  input.placingCue = input.canAim && gm.ballInHand;
  input.overheadMode = scene.overheadMode;
  input.update(dt);

  const deltas = input.consumeDeltas();
  if (screen === 'playing') {
    scene.aimYaw += deltas.yaw;
    scene.orbitYawOffset += deltas.orbitYaw;
    scene.zoomDist = Math.max(0.72, Math.min(2.65, scene.zoomDist + deltas.zoom));
    scene.cameraPitch = Math.max(0.24, Math.min(1.08, scene.cameraPitch + deltas.pitch));
  }

  const cue = physics.getCueBall();
  const inHitstop = scene.consumeHitstop(dt);

  if (screen === 'playing') {
    // Handle AI turn startup
    if (phase === 'aiming' && gm.currentPlayer.isAI) {
      if (gm.ballInHand) {
        const spot = physics.findValidCueRespawnSpot();
        physics.respawnBall(cue, spot);
        gm.ballInHand = false;
        gm.restrictToKitchen = false;
      }
      aiDecision = ai.chooseShot(physics, gm);
      if (aiDecision.powerupSlot !== null) {
        gm.armedSlot = aiDecision.powerupSlot;
        const p = gm.armedPowerup;
        if (p) ui.showToast(`Bob 2.0 arms ${POWERUP_META[p].name}!`, POWERUP_META[p].color);
      }
      aiThinkTimer = 0.72;
      phase = 'ai_thinking';
      ui.updateHud(gm, false);
    }

    if (phase === 'ai_thinking' && aiDecision) {
      // Smoothly swing aim toward Bob 2.0's chosen angle
      let diff = aiDecision.yaw - scene.aimYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      scene.aimYaw += diff * Math.min(1, dt * 8.5);
      aiThinkTimer -= dt;
      if (aiThinkTimer <= 0) {
        scene.aimYaw = aiDecision.yaw;
        beginShotExecution(aiDecision.speed / MAX_SHOT_SPEED);
      }
    }

    let pullback = input.isCharging ? input.chargeValue * 0.24 : 0;

    if (phase === 'cue_strike') {
      strikeTimer += dt;
      if (strikeTimer < STRIKE_PULL_TIME) {
        const t = strikeTimer / STRIKE_PULL_TIME;
        pullback = Math.max(pullback, t * (pendingShotPowerNorm * 0.26));
      } else if (strikeTimer < STRIKE_PULL_TIME + STRIKE_HIT_TIME) {
        const t = (strikeTimer - STRIKE_PULL_TIME) / STRIKE_HIT_TIME;
        pullback = (1 - t) * (pendingShotPowerNorm * 0.26);
      } else if (!strikeHasImpacted) {
        strikeHasImpacted = true;
        pullback = 0;
        const dirX = Math.sin(scene.aimYaw);
        const dirZ = -Math.cos(scene.aimYaw);
        const armed = gm.consumeArmedPowerup();
        gm.beginShot();
        audio.playCueHit(pendingShotPowerNorm);
        physics.shootCueBall(dirX, dirZ, pendingShotSpeed, currentSpin, armed, gm.currentPlayerIndex);
        currentSpin = { top: 0, side: 0 };
        ui.resetSpinDot();
        ui.setPower(0);
        phase = 'rolling';
        ui.updateHud(gm, false);
      }
    }

    if (phase === 'rolling' && !inHitstop) {
      physics.update(dt);
      if (physics.areAllSettled()) {
        gm.endTurn();
        if (gm.winnerIndex !== null) {
          audio.playVictory();
          screen = 'gameover';
          ui.showGameOver(gm.players[gm.winnerIndex].name, gm.lossReason);
        } else {
          phase = 'aiming';
          scene.orbitYawOffset = 0;
          ui.updateHud(gm, !gm.currentPlayer.isAI);
        }
      }
    }

    // Visual sync
    const showCue = (phase === 'aiming' || phase === 'cue_strike' || phase === 'ai_thinking') && !gm.ballInHand;
    const dirX = Math.sin(scene.aimYaw);
    const dirZ = -Math.cos(scene.aimYaw);
    const preview =
      showCue && phase === 'aiming' && !gm.currentPlayer.isAI
        ? physics.computeAimPreview(dirX, dirZ, gm.armedPowerup)
        : null;
    const placementValid = gm.ballInHand ? physics.isCueSpotValid(cue.pos.x, cue.pos.z, gm.restrictToKitchen) : true;

    scene.syncBalls(physics.balls, gm.armedPowerup);
    scene.vfx.syncEntities(physics.mines, physics.wells, physics.pickups, physics.tntCrates);
    scene.updateCueAndAim(
      cue,
      showCue,
      pullback,
      preview,
      gm.armedPowerup,
      gm.ballInHand && !gm.currentPlayer.isAI,
      gm.restrictToKitchen,
      placementValid,
      currentSpin,
    );
  } else {
    // Menu / Intro showcase
    scene.syncBalls(physics.balls, null);
    scene.vfx.syncEntities(physics.mines, physics.wells, physics.pickups, physics.tntCrates);
    scene.updateCueAndAim(cue, false, 0, null, null, false, false, true);
  }

  scene.updateCamera(dt, cue, phase === 'aiming' || phase === 'cue_strike' || phase === 'ai_thinking', screen !== 'playing');
  scene.render(dt);
}

requestAnimationFrame(tick);
