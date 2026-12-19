export interface AudioDebugStatus {
  state: string;
  decoded: string[];
  musicPlaying: boolean;
  sfxMuted: boolean;
  musicMuted: boolean;
}

const AUDIO_FILES: Array<[string, string]> = [
  ['cue', './assets/audio/cuehitball.wav'],
  ['ball', './assets/audio/ballball.wav'],
  ['cushion', './assets/audio/ballcushion.wav'],
  ['fart', './assets/audio/fart4.wav'],
  ['music', './assets/audio/music.wav'],
];

export class AudioManager {
  private ctx: AudioContext | null = null;
  private rawBuffers = new Map<string, ArrayBuffer>();
  private buffers = new Map<string, AudioBuffer>();
  private musicSource: AudioBufferSourceNode | null = null;
  private musicGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  sfxMuted = false;
  musicMuted = false;
  private unlocking = false;
  private decodedStarted = false;
  private prefetchPromise: Promise<void>;
  private lastBallSound = 0;
  private lastCushionSound = 0;

  private boundGlobalUnlock = () => {
    this.unlock();
  };

  constructor() {
    // Pre-fetch raw bytes immediately so decoding starts instantly on first user gesture
    this.prefetchPromise = this.prefetchRawWavs();

    // Capture any user gesture globally until AudioContext is running
    if (typeof window !== 'undefined') {
      window.addEventListener('pointerdown', this.boundGlobalUnlock, { capture: true, passive: true });
      window.addEventListener('click', this.boundGlobalUnlock, { capture: true, passive: true });
      window.addEventListener('keydown', this.boundGlobalUnlock, { capture: true, passive: true });
      (window as unknown as { __PINP_AUDIO__?: () => AudioDebugStatus }).__PINP_AUDIO__ = () => this.getStatus();
    }
  }

  getStatus(): AudioDebugStatus {
    return {
      state: this.ctx?.state ?? 'uninitialized',
      decoded: Array.from(this.buffers.keys()),
      musicPlaying: !!this.musicSource,
      sfxMuted: this.sfxMuted,
      musicMuted: this.musicMuted,
    };
  }

  private async prefetchRawWavs(): Promise<void> {
    if (typeof fetch === 'undefined') return;
    await Promise.all(
      AUDIO_FILES.map(async ([key, url]) => {
        try {
          const res = await fetch(url);
          if (!res.ok) {
            console.warn(`[Audio] Failed to fetch ${url}: HTTP ${res.status}`);
            return;
          }
          const arr = await res.arrayBuffer();
          this.rawBuffers.set(key, arr);
        } catch (err) {
          console.warn(`[Audio] Fetch error for ${url}:`, err);
        }
      }),
    );
  }

  private removeGlobalListeners(): void {
    if (typeof window === 'undefined') return;
    window.removeEventListener('pointerdown', this.boundGlobalUnlock, { capture: true });
    window.removeEventListener('click', this.boundGlobalUnlock, { capture: true });
    window.removeEventListener('keydown', this.boundGlobalUnlock, { capture: true });
  }

  unlock(): void {
    if (typeof window === 'undefined') return;

    if (!this.ctx) {
      try {
        const AC =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        this.ctx = new AC();

        this.sfxGain = this.ctx.createGain();
        this.sfxGain.gain.value = this.sfxMuted ? 0 : 0.95;
        this.sfxGain.connect(this.ctx.destination);

        this.musicGain = this.ctx.createGain();
        this.musicGain.gain.value = this.musicMuted ? 0 : 0.28;
        this.musicGain.connect(this.ctx.destination);

        this.createNoiseBuffer();
      } catch (err) {
        console.warn('[Audio] Web Audio unavailable:', err);
        return;
      }
    }

    if (this.unlocking) return;
    this.unlocking = true;

    const resumePromise =
      this.ctx.state === 'running'
        ? Promise.resolve()
        : this.ctx.resume().catch((err) => {
            console.warn('[Audio] resume() failed:', err);
          });

    const decodePromise = this.decodedStarted ? Promise.resolve() : this.decodeAllBuffers();

    Promise.all([resumePromise, decodePromise])
      .then(() => {
        if (this.ctx?.state === 'running') {
          this.removeGlobalListeners();
          if (!this.musicMuted && !this.musicSource) {
            this.startMusicLoop();
          }
        }
      })
      .finally(() => {
        this.unlocking = false;
      });
  }

  private async decodeAllBuffers(): Promise<void> {
    if (!this.ctx) return;
    this.decodedStarted = true;
    await this.prefetchPromise;

    await Promise.all(
      AUDIO_FILES.map(async ([key, url]) => {
        if (this.buffers.has(key)) return;
        const raw = this.rawBuffers.get(key);
        if (!raw) {
          console.warn(`[Audio] No raw bytes for ${url}`);
          return;
        }
        try {
          // Slice so decodeAudioData detaching a copy never invalidates cached raw bytes
          const copy = raw.slice(0);
          const buf = await this.ctx!.decodeAudioData(copy);
          this.buffers.set(key, buf);
        } catch (err) {
          console.warn(`[Audio] decodeAudioData failed for ${url}:`, err);
        }
      }),
    );
  }

  private createNoiseBuffer(): void {
    if (!this.ctx) return;
    const len = this.ctx.sampleRate * 1.5;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buf;
  }

  setSfxMuted(muted: boolean): void {
    this.sfxMuted = muted;
    if (this.sfxGain) this.sfxGain.gain.value = muted ? 0 : 0.95;
  }

  setMusicMuted(muted: boolean): void {
    this.musicMuted = muted;
    if (this.musicGain) this.musicGain.gain.value = muted ? 0 : 0.28;
    if (!muted && this.ctx?.state === 'running' && !this.musicSource) {
      this.startMusicLoop();
    }
  }

  private startMusicLoop(): void {
    if (!this.ctx || !this.musicGain || this.musicSource) return;
    if (this.ctx.state !== 'running') return;
    const buf = this.buffers.get('music');
    if (!buf) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.connect(this.musicGain);
    src.start(0);
    this.musicSource = src;
  }

  private playBuffer(key: string, gainVal: number, rateMin = 0.96, rateMax = 1.04): boolean {
    if (!this.ctx || !this.sfxGain || this.sfxMuted || this.ctx.state !== 'running') return false;
    const buf = this.buffers.get(key);
    if (!buf) return false;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rateMin + Math.random() * (rateMax - rateMin);
    const g = this.ctx.createGain();
    g.gain.value = Math.max(0.04, Math.min(1.0, gainVal));
    src.connect(g);
    g.connect(this.sfxGain);
    src.start(0);
    return true;
  }

  private playSynthClack(freq: number, gainVal: number, dur = 0.055): void {
    if (!this.ctx || !this.sfxGain || this.sfxMuted || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(80, freq * 0.32), t + dur);
    g.gain.setValueAtTime(Math.max(0.05, Math.min(0.65, gainVal)), t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + dur + 0.01);
  }

  playCueHit(powerNorm: number): void {
    const vol = 0.45 + powerNorm * 0.55;
    if (!this.playBuffer('cue', vol, 0.94, 1.06)) {
      this.playSynthClack(420, vol * 0.65, 0.07);
    }
  }

  playBallBall(speed: number): void {
    const now = performance.now();
    if (now - this.lastBallSound < 28) return;
    this.lastBallSound = now;
    const vol = Math.min(1.0, 0.16 + speed * 0.3);
    if (!this.playBuffer('ball', vol, 0.93, 1.09)) {
      this.playSynthClack(1480 + Math.random() * 240, vol * 0.55, 0.035);
    }
  }

  playCushion(speed: number): void {
    const now = performance.now();
    if (now - this.lastCushionSound < 40) return;
    this.lastCushionSound = now;
    const vol = Math.min(0.88, 0.14 + speed * 0.24);
    if (!this.playBuffer('cushion', vol, 0.94, 1.08)) {
      this.playSynthClack(210, vol * 0.5, 0.065);
    }
  }

  /** Preserves the iconic 2004 BallRoom off-table gag sound! */
  playOffTable(): void {
    this.playBuffer('fart', 0.95, 0.96, 1.04);
  }

  playPocketDrop(): void {
    if (!this.ctx || !this.sfxGain || this.sfxMuted || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    // Wooden clunk + rattle mimicking missing 2004 ballsunk.wav
    for (let i = 0; i < 3; i++) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      const st = t + i * 0.065;
      osc.frequency.setValueAtTime(190 - i * 28 + Math.random() * 20, st);
      osc.frequency.exponentialRampToValueAtTime(65, st + 0.09);
      g.gain.setValueAtTime(0.32 * (1 - i * 0.24), st);
      g.gain.exponentialRampToValueAtTime(0.001, st + 0.11);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(st);
      osc.stop(st + 0.12);
    }
  }

  playExplosion(kind: 'mine' | 'tnt'): void {
    if (!this.ctx || !this.sfxGain || this.sfxMuted || this.ctx.state !== 'running') return;
    const isTnt = kind === 'tnt';
    const t = this.ctx.currentTime;
    const dur = isTnt ? 0.95 : 0.62;

    // Sub-bass punch
    const sub = this.ctx.createOscillator();
    const subG = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(isTnt ? 140 : 175, t);
    sub.frequency.exponentialRampToValueAtTime(28, t + (isTnt ? 0.55 : 0.36));
    subG.gain.setValueAtTime(isTnt ? 0.95 : 0.68, t);
    subG.gain.exponentialRampToValueAtTime(0.001, t + dur);
    sub.connect(subG);
    subG.connect(this.sfxGain);
    sub.start(t);
    sub.stop(t + dur);

    // Filtered crack & roar noise
    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(isTnt ? 2400 : 1800, t);
      filter.frequency.exponentialRampToValueAtTime(160, t + dur);
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(isTnt ? 0.85 : 0.58, t);
      ng.gain.exponentialRampToValueAtTime(0.001, t + dur);
      src.connect(filter);
      filter.connect(ng);
      ng.connect(this.sfxGain);
      src.start(t);
      src.stop(t + dur);
    }
  }

  playMineBeep(): void {
    if (!this.ctx || !this.sfxGain || this.sfxMuted || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(1280, t);
    osc.frequency.exponentialRampToValueAtTime(920, t + 0.055);
    g.gain.setValueAtTime(0.14, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + 0.065);
  }

  playGravityWell(spawn: boolean): void {
    if (!this.ctx || !this.sfxGain || this.sfxMuted || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(spawn ? 120 : 620, t);
    filter.frequency.exponentialRampToValueAtTime(spawn ? 560 : 65, t + 0.48);
    osc.frequency.setValueAtTime(spawn ? 58 : 210, t);
    osc.frequency.exponentialRampToValueAtTime(spawn ? 185 : 42, t + 0.48);
    g.gain.setValueAtTime(0.28, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.52);
    osc.connect(filter);
    filter.connect(g);
    g.connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + 0.54);
  }

  playSplitShot(): void {
    if (!this.ctx || !this.sfxGain || this.sfxMuted || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    for (let i = 0; i < 2; i++) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      const f = i === 0 ? 520 : 880;
      osc.frequency.setValueAtTime(f, t);
      osc.frequency.exponentialRampToValueAtTime(f * 2.1, t + 0.14);
      g.gain.setValueAtTime(0.24, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.19);
    }
  }

  playPickup(): void {
    if (!this.ctx || !this.sfxGain || this.sfxMuted || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    [523, 659, 784, 1046].forEach((freq, i) => {
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = 'triangle';
      const st = t + i * 0.045;
      osc.frequency.setValueAtTime(freq, st);
      g.gain.setValueAtTime(0.18, st);
      g.gain.exponentialRampToValueAtTime(0.001, st + 0.18);
      osc.connect(g);
      g.connect(this.sfxGain!);
      osc.start(st);
      osc.stop(st + 0.2);
    });
  }

  playVictory(): void {
    if (!this.ctx || !this.sfxGain || this.sfxMuted || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    [392, 523.25, 659.25, 783.99].forEach((freq, i) => {
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = 'triangle';
      const st = t + i * 0.11;
      osc.frequency.setValueAtTime(freq, st);
      g.gain.setValueAtTime(0.22, st);
      g.gain.exponentialRampToValueAtTime(0.001, st + 0.45);
      osc.connect(g);
      g.connect(this.sfxGain!);
      osc.start(st);
      osc.stop(st + 0.48);
    });
  }
}
