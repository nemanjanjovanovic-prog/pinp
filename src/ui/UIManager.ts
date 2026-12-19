import {
  AIDifficulty,
  BALL_COLORS,
  GameMode,
  PlayerMode,
  POWERUP_META,
} from '../config.ts';
import { GameManager } from '../game/GameManager.ts';
import { ShotSpin } from '../physics/PhysicsEngine.ts';

export type ScreenState = 'intro' | 'menu' | 'playing' | 'gameover' | 'credits';

export interface UICallbacks {
  onDismissIntro: () => void;
  onStartMatch: (mode: GameMode, playerMode: PlayerMode, diff: AIDifficulty) => void;
  onResume: () => void;
  onToggleOverhead: () => void;
  onToggleSfx: () => void;
  onToggleMusic: () => void;
  onOpenMenu: () => void;
  onOpenCredits: () => void;
  onTogglePowerup: (slot: number) => void;
  onSpinChange: (spin: ShotSpin) => void;
  onShootHoldStart: () => void;
  onShootHoldEnd: () => void;
  onPowerScrub: (norm: number) => void;
}

export class UIManager {
  private root: HTMLElement;
  private cb: UICallbacks;
  private selectedDiff: AIDifficulty = 'medium';
  private hasActiveMatch = false;

  // Dynamic HUD element refs
  private screenIntro!: HTMLElement;
  private screenMenu!: HTMLElement;
  private screenCredits!: HTMLElement;
  private screenGameOver!: HTMLElement;
  private hudRoot!: HTMLElement;
  private toastContainer!: HTMLElement;
  private bihBanner!: HTMLElement;

  private p0Row!: HTMLElement;
  private p1Row!: HTMLElement;
  private p0Name!: HTMLElement;
  private p1Name!: HTMLElement;
  private p0Target!: HTMLElement;
  private p1Target!: HTMLElement;
  private modeBadge!: HTMLElement;
  private fpsEl!: HTMLElement;
  private powerFill!: HTMLElement;
  private powerupBar!: HTMLElement;
  private spinDot!: HTMLElement;
  private spinPad!: HTMLElement;
  private sfxBtn!: HTMLButtonElement;
  private musicBtn!: HTMLButtonElement;
  private resumeBtn!: HTMLButtonElement;
  private winnerTitle!: HTMLElement;
  private winnerSub!: HTMLElement;

  constructor(root: HTMLElement, callbacks: UICallbacks) {
    this.root = root;
    this.cb = callbacks;
    this.buildDom();
  }

  private buildDom(): void {
    this.root.innerHTML = `
      <!-- INTRO SPLASH -->
      <div class="intro-screen" id="screen-intro">
        <img class="intro-mascot" src="./assets/images/pinp-mascot.png" alt="PINP Mascot" />
        <div class="intro-subtitle">PINP Is Not Pool! — 2004 Honours Project Reborn</div>
        <div class="intro-cta">Click or press ENTER / START</div>
      </div>

      <!-- MAIN / PAUSE MENU -->
      <div class="modal-backdrop hidden" id="screen-menu">
        <div class="chalk-panel menu-card">
          <div class="menu-header">
            <img class="menu-logo" src="./assets/images/pinp-logo.png" alt="pinp!" />
            <div>
              <div class="menu-tagline">Is Not Pool!</div>
              <div class="menu-sub">Mines • Gravity Wells • Split Shot • TNT</div>
            </div>
          </div>

          <div class="menu-buttons">
            <button class="btn btn-chaos" id="btn-chaos-1p">
              <span>PINP Chaos 1P</span>
              <span class="btn-hint">vs Bob 2.0 AI</span>
            </button>
            <button class="btn btn-chaos" id="btn-chaos-2p">
              <span>PINP Chaos 2P</span>
              <span class="btn-hint">Local Pass &amp; Play</span>
            </button>
            <button class="btn btn-classic" id="btn-classic-1p">
              <span>Classic 8-Ball 1P</span>
              <span class="btn-hint">Pure pool rules</span>
            </button>
            <button class="btn btn-classic" id="btn-classic-2p">
              <span>Classic 8-Ball 2P</span>
              <span class="btn-hint">Local 2-player</span>
            </button>
            <button class="btn btn-primary btn-full hidden" id="btn-resume">Resume Match</button>
          </div>

          <div class="diff-row">
            <span>AI Difficulty (Bob 2.0)</span>
            <div class="pill-group" id="diff-pills">
              <button class="pill" data-diff="easy">Easy</button>
              <button class="pill active" data-diff="medium">Medium</button>
              <button class="pill" data-diff="ruthless">Ruthless</button>
            </div>
          </div>

          <div class="controls-strip">
            <b>Drag / A-D</b> Aim • <b>Ctrl / Shift</b> Fine • <b>Space / Button</b> Shoot • <b>Scroll / W-S</b> Zoom<br/>
            <b>Right-Drag</b> Orbit (<b>R</b> Reset) • <b>V</b> Overhead • <b>1–3</b> Powerups • <b>Gamepad</b> PS2
          </div>

          <div class="menu-footer">
            <button class="pill" id="btn-menu-credits">2004 Credits</button>
          </div>
        </div>
      </div>

      <!-- CREDITS -->
      <div class="modal-backdrop hidden" id="screen-credits">
        <div class="chalk-panel menu-card">
          <img class="menu-logo" src="./assets/images/pinp-logo.png" alt="pinp!" />
          <div class="credits-list">
            <h4>2004 Design &amp; Development Team</h4>
            <div>Nemanja Jovanovic</div>
            <div>Daniel Cochrane</div>
            <div>Robert Hartley</div>
            <div>Steven Hoefel</div>
            <h4>Original Thanks To</h4>
            <div>Robert Cox (Project Supervisor)</div>
            <div>Trevor Lund (Subject Coordinator)</div>
            <h4>2026 Web Edition</h4>
            <div>High-FPS 3D WebGL2 &amp; 240Hz Physics Engine</div>
          </div>
          <button class="btn btn-primary" style="min-width: 140px;" id="btn-credits-back">Back</button>
        </div>
      </div>

      <!-- GAME OVER -->
      <div class="modal-backdrop hidden" id="screen-gameover">
        <div class="chalk-panel menu-card">
          <img class="menu-logo" src="./assets/images/pinp-logo.png" alt="pinp!" />
          <h2 id="winner-title" style="font-size:1.5rem;color:#f472b6;">Player 1 Wins!</h2>
          <div id="winner-sub" class="menu-sub"></div>
          <div class="menu-buttons">
            <button class="btn btn-primary" id="btn-play-again">Play Again</button>
            <button class="btn" id="btn-gameover-menu">Main Menu</button>
          </div>
        </div>
      </div>

      <!-- IN-GAME HUD -->
      <div id="hud-root" class="hidden">
        <div class="chalk-panel hud-top-left">
          <div class="mode-badge-row">
            <span class="mode-badge" id="hud-mode-badge">PINP CHAOS</span>
            <span style="color:#64748b;">8-BALL</span>
          </div>
          <div class="player-row active" id="p0-row">
            <div class="player-name"><span class="turn-dot"></span><span id="p0-name">Player 1</span></div>
            <div class="player-target" id="p0-target">OPEN</div>
          </div>
          <div class="player-row" id="p1-row">
            <div class="player-name"><span class="turn-dot"></span><span id="p1-name">Bob 2.0</span></div>
            <div class="player-target" id="p1-target">OPEN</div>
          </div>
        </div>

        <div class="hud-top-right">
          <div class="chalk-panel corner-brand">
            <img src="./assets/images/pinp-logo.png" alt="pinp!" />
            <span class="fps-pill" id="hud-fps">60 FPS</span>
          </div>
          <div class="icon-bar">
            <button class="icon-btn" id="btn-view" title="Toggle Overhead View (V)">View [V]</button>
            <button class="icon-btn" id="btn-sfx" title="Toggle SFX">SFX: ON</button>
            <button class="icon-btn" id="btn-music" title="Toggle Music (M)">Music: ON</button>
            <button class="icon-btn" id="btn-pause" title="Menu (Esc)">Menu</button>
          </div>
        </div>

        <div class="toast-container" id="toast-container"></div>
        <div class="bih-banner hidden" id="bih-banner">CUE BALL IN HAND — Click table to place</div>

        <div class="chalk-panel hud-bottom-left">
          <div class="spin-pad" id="spin-pad" title="Drag to apply English / Spin (double-click to reset)">
            <div class="spin-dot" id="spin-dot"></div>
          </div>
          <div class="spin-label">Spin</div>
        </div>

        <div class="hud-bottom-center">
          <div class="powerup-bar" id="powerup-bar"></div>
          <div class="chalk-panel power-meter-panel">
            <div class="power-track" id="power-track" title="Hold Space or Shoot button">
              <div class="power-fill" id="power-fill"></div>
            </div>
            <button class="shoot-btn" id="btn-shoot">HOLD TO SHOOT</button>
          </div>
        </div>

        <div class="chalk-panel hud-bottom-right" id="controls-panel">
          <div class="controls-header">
            <span class="controls-title">Controls</span>
            <button class="controls-toggle" id="btn-controls-toggle" title="Show/Hide Controls">Hide</button>
          </div>
          <div class="controls-body" id="controls-body">
            <div class="ctrl-row"><span>Aim</span><kbd>Drag</kbd> / <kbd>A</kbd><kbd>D</kbd></div>
            <div class="ctrl-row ctrl-highlight"><span>Fine Aim</span><kbd>Hold Ctrl</kbd></div>
            <div class="ctrl-row"><span>Shoot</span><kbd>Hold Space</kbd></div>
            <div class="ctrl-row"><span>Orbit</span><kbd>R-Drag</kbd> · <kbd>R</kbd> Reset</div>
            <div class="ctrl-row"><span>Zoom</span><kbd>Scroll</kbd> / <kbd>W</kbd><kbd>S</kbd></div>
            <div class="ctrl-row"><span>Overhead</span><kbd>V</kbd></div>
            <div class="ctrl-row"><span>Powerup</span><kbd>1</kbd>–<kbd>3</kbd></div>
          </div>
        </div>
      </div>
    `;

    // Bind refs
    this.screenIntro = this.root.querySelector('#screen-intro')!;
    this.screenMenu = this.root.querySelector('#screen-menu')!;
    this.screenCredits = this.root.querySelector('#screen-credits')!;
    this.screenGameOver = this.root.querySelector('#screen-gameover')!;
    this.hudRoot = this.root.querySelector('#hud-root')!;
    this.toastContainer = this.root.querySelector('#toast-container')!;
    this.bihBanner = this.root.querySelector('#bih-banner')!;

    this.p0Row = this.root.querySelector('#p0-row')!;
    this.p1Row = this.root.querySelector('#p1-row')!;
    this.p0Name = this.root.querySelector('#p0-name')!;
    this.p1Name = this.root.querySelector('#p1-name')!;
    this.p0Target = this.root.querySelector('#p0-target')!;
    this.p1Target = this.root.querySelector('#p1-target')!;
    this.modeBadge = this.root.querySelector('#hud-mode-badge')!;
    this.fpsEl = this.root.querySelector('#hud-fps')!;
    this.powerFill = this.root.querySelector('#power-fill')!;
    this.powerupBar = this.root.querySelector('#powerup-bar')!;
    this.spinDot = this.root.querySelector('#spin-dot')!;
    this.spinPad = this.root.querySelector('#spin-pad')!;
    this.sfxBtn = this.root.querySelector('#btn-sfx')!;
    this.musicBtn = this.root.querySelector('#btn-music')!;
    this.resumeBtn = this.root.querySelector('#btn-resume')!;
    this.winnerTitle = this.root.querySelector('#winner-title')!;
    this.winnerSub = this.root.querySelector('#winner-sub')!;

    // Collapsible floating controls quick-lookup card
    const controlsPanel = this.root.querySelector('#controls-panel')!;
    const controlsToggle = this.root.querySelector('#btn-controls-toggle') as HTMLButtonElement;
    controlsToggle.addEventListener('click', (e) => {
      e.stopPropagation();
      const collapsed = controlsPanel.classList.toggle('collapsed');
      controlsToggle.textContent = collapsed ? 'Show' : 'Hide';
    });

    // Event wiring
    this.screenIntro.addEventListener('click', () => this.cb.onDismissIntro());

    let lastMode: GameMode = 'chaos';
    let lastPlayerMode: PlayerMode = '1p';
    const start = (m: GameMode, pm: PlayerMode) => {
      lastMode = m;
      lastPlayerMode = pm;
      this.hasActiveMatch = true;
      this.cb.onStartMatch(m, pm, this.selectedDiff);
    };

    this.root.querySelector('#btn-chaos-1p')!.addEventListener('click', () => start('chaos', '1p'));
    this.root.querySelector('#btn-chaos-2p')!.addEventListener('click', () => start('chaos', '2p'));
    this.root.querySelector('#btn-classic-1p')!.addEventListener('click', () => start('classic', '1p'));
    this.root.querySelector('#btn-classic-2p')!.addEventListener('click', () => start('classic', '2p'));
    this.resumeBtn.addEventListener('click', () => this.cb.onResume());
    this.root.querySelector('#btn-menu-credits')!.addEventListener('click', () => this.cb.onOpenCredits());
    this.root.querySelector('#btn-credits-back')!.addEventListener('click', () => this.cb.onOpenMenu());
    this.root.querySelector('#btn-play-again')!.addEventListener('click', () => start(lastMode, lastPlayerMode));
    this.root.querySelector('#btn-gameover-menu')!.addEventListener('click', () => {
      this.hasActiveMatch = false;
      this.cb.onOpenMenu();
    });

    this.root.querySelectorAll('#diff-pills .pill').forEach((el) => {
      el.addEventListener('click', () => {
        this.selectedDiff = (el as HTMLElement).dataset.diff as AIDifficulty;
        this.root.querySelectorAll('#diff-pills .pill').forEach((p) => p.classList.remove('active'));
        el.classList.add('active');
      });
    });

    this.root.querySelector('#btn-view')!.addEventListener('click', () => this.cb.onToggleOverhead());
    this.sfxBtn.addEventListener('click', () => this.cb.onToggleSfx());
    this.musicBtn.addEventListener('click', () => this.cb.onToggleMusic());
    this.root.querySelector('#btn-pause')!.addEventListener('click', () => this.cb.onOpenMenu());

    // Shoot button (hold to oscillate power, release to fire)
    const shootBtn = this.root.querySelector('#btn-shoot')!;
    shootBtn.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      this.cb.onShootHoldStart();
    });
    window.addEventListener('pointerup', () => this.cb.onShootHoldEnd());

    // Direct power bar click/drag support
    const track = this.root.querySelector('#power-track')!;
    let scrubbing = false;
    const applyScrub = (clientX: number) => {
      const r = track.getBoundingClientRect();
      const norm = (clientX - r.left) / r.width;
      this.cb.onPowerScrub(Math.max(0.06, Math.min(1, norm)));
    };
    track.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      scrubbing = true;
      this.cb.onShootHoldStart();
      applyScrub((e as PointerEvent).clientX);
    });
    window.addEventListener('pointermove', (e) => {
      if (scrubbing) applyScrub(e.clientX);
    });
    window.addEventListener('pointerup', () => {
      if (scrubbing) {
        scrubbing = false;
        this.cb.onShootHoldEnd();
      }
    });

    // Spin pad
    let draggingSpin = false;
    const updateSpin = (e: PointerEvent) => {
      const rect = this.spinPad.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const maxR = rect.width * 0.38;
      let dx = e.clientX - cx;
      let dy = e.clientY - cy;
      const dist = Math.hypot(dx, dy);
      if (dist > maxR) {
        dx = (dx / dist) * maxR;
        dy = (dy / dist) * maxR;
      }
      this.spinDot.style.left = `${50 + (dx / rect.width) * 100}%`;
      this.spinDot.style.top = `${50 + (dy / rect.height) * 100}%`;
      this.cb.onSpinChange({ side: dx / maxR, top: -dy / maxR });
    };
    this.spinPad.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      draggingSpin = true;
      updateSpin(e);
    });
    window.addEventListener('pointermove', (e) => {
      if (draggingSpin) updateSpin(e);
    });
    window.addEventListener('pointerup', () => { draggingSpin = false; });
    this.spinPad.addEventListener('dblclick', () => {
      this.resetSpinDot();
      this.cb.onSpinChange({ side: 0, top: 0 });
    });
  }

  resetSpinDot(): void {
    this.spinDot.style.left = '50%';
    this.spinDot.style.top = '50%';
  }

  setScreen(screen: ScreenState): void {
    this.screenIntro.classList.toggle('hidden', screen !== 'intro');
    this.screenMenu.classList.toggle('hidden', screen !== 'menu');
    this.screenCredits.classList.toggle('hidden', screen !== 'credits');
    this.screenGameOver.classList.toggle('hidden', screen !== 'gameover');
    this.hudRoot.classList.toggle('hidden', screen !== 'playing');
    this.resumeBtn.classList.toggle('hidden', !this.hasActiveMatch);
  }

  updateHud(gm: GameManager, canAim: boolean): void {
    this.modeBadge.textContent = gm.gameMode === 'chaos' ? 'PINP CHAOS' : 'CLASSIC 8-BALL';
    this.p0Name.textContent = gm.players[0].name;
    this.p1Name.textContent = gm.players[1].name;
    this.p0Row.classList.toggle('active', gm.currentPlayerIndex === 0);
    this.p1Row.classList.toggle('active', gm.currentPlayerIndex === 1);

    this.p0Target.innerHTML = this.renderTargetHtml(gm, gm.players[0].target);
    this.p1Target.innerHTML = this.renderTargetHtml(gm, gm.players[1].target);

    this.bihBanner.classList.toggle('hidden', !(gm.ballInHand && !gm.currentPlayer.isAI && canAim));
    if (gm.ballInHand && gm.restrictToKitchen) {
      this.bihBanner.textContent = 'BREAK SHOT — Place cue ball behind the line & click';
    } else if (gm.ballInHand) {
      this.bihBanner.textContent = 'CUE BALL IN HAND — Click table to place';
    }

    // Powerup slots
    if (gm.gameMode === 'classic' || gm.currentPlayer.isAI) {
      this.powerupBar.innerHTML = '';
    } else {
      const inv = gm.currentPlayer.inventory;
      this.powerupBar.innerHTML = inv
        .map((type, idx) => {
          const meta = POWERUP_META[type];
          const armed = gm.armedSlot === idx;
          return `<button class="powerup-slot ${armed ? 'armed' : ''}" data-slot="${idx}" style="border-color:${meta.color};color:${meta.color};">
            <span class="powerup-key">${idx + 1}</span>
            <span class="powerup-icon" style="color:${meta.color};box-shadow:inset 0 0 10px ${meta.color}40;">${meta.iconSvg}</span>
            <span class="powerup-label">${meta.shortName}</span>
          </button>`;
        })
        .join('');
      this.powerupBar.querySelectorAll('.powerup-slot').forEach((el) => {
        el.addEventListener('click', (e) => {
          e.stopPropagation();
          const slot = Number((el as HTMLElement).dataset.slot);
          this.cb.onTogglePowerup(slot);
        });
      });
    }
  }

  private renderTargetHtml(gm: GameManager, target: GameManager['players'][0]['target']): string {
    if (target === 'open') return '<span>OPEN</span>';
    if (target === 'eight') return `<span class="mini-ball" style="background:#111827;color:#fff;">8</span>`;
    const nums = gm.getRemainingBallNumbers(target);
    return nums
      .map((n) => {
        const bg = BALL_COLORS[n]?.hex ?? '#fff';
        const isStripe = n >= 9;
        const border = isStripe ? 'border: 2px solid #fff;' : '';
        return `<span class="mini-ball" style="background:${bg};color:${n === 1 ? '#111' : '#fff'};${border}">${n}</span>`;
      })
      .join('');
  }

  setPower(norm: number): void {
    this.powerFill.style.width = `${Math.round(Math.max(0, Math.min(1, norm)) * 100)}%`;
  }

  setFps(fps: number): void {
    this.fpsEl.textContent = `${Math.round(fps)} FPS`;
    this.fpsEl.style.color = fps >= 55 ? '#4ade80' : fps >= 35 ? '#facc15' : '#f87171';
  }

  setAudioLabels(sfxMuted: boolean, musicMuted: boolean): void {
    this.sfxBtn.textContent = sfxMuted ? 'SFX: OFF' : 'SFX: ON';
    this.musicBtn.textContent = musicMuted ? 'Music: OFF' : 'Music: ON';
  }

  showGameOver(winnerName: string, reason: string | null): void {
    this.winnerTitle.textContent = `${winnerName} Wins!`;
    this.winnerSub.textContent = reason ?? 'Cleanly cleared the table and sank the 8-ball!';
    this.setScreen('gameover');
  }

  showToast(text: string, accent = '#ec4899'): void {
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = text;
    el.style.borderColor = accent;
    el.style.color = '#fff';
    this.toastContainer.appendChild(el);
    while (this.toastContainer.children.length > 3) {
      this.toastContainer.removeChild(this.toastContainer.firstChild!);
    }
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.28s ease';
      setTimeout(() => el.remove(), 300);
    }, 2200);
  }
}
