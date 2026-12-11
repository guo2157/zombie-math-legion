/**
 * All sound in this build is synthesised at runtime — there is not a single audio file in the
 * repo, and there never was (the 2D build was deleted in `ce6df57`, and it also generated its
 * own tones). An oscillator + a noise buffer costs nothing to load and keeps the bundle at
 * "one HTML file plus JS".
 *
 * Two buses: `sfx` and `music`, so muting one leaves the other alone. Everything is gated on
 * `ctx.state === 'running'` because mobile browsers start the context suspended and only a
 * real user gesture may resume it.
 */

export type SfxName =
  | 'shoot'
  | 'hit'
  | 'kill'
  | 'clang'
  | 'armorBreak'
  | 'right'
  | 'wrong'
  | 'key'
  | 'bite'
  | 'hurt'
  | 'foeShot'
  | 'levelClear'
  | 'win'
  | 'lose'
  | 'ui'
  | 'start'
  | 'gain'
  | 'loss'
  | 'crateBreak';

/** Per-sound gain. The volley fires 60+ times a second, so it has to sit far below the rest. */
const VOL: Record<SfxName, number> = {
  shoot: 0.16,
  hit: 0.12,
  kill: 0.22,
  clang: 0.2,
  armorBreak: 0.24,
  right: 0.3,
  wrong: 0.26,
  key: 0.14,
  bite: 0.34,
  hurt: 0.3,
  foeShot: 0.18,
  levelClear: 0.3,
  win: 0.32,
  lose: 0.28,
  ui: 0.22,
  start: 0.26,
  gain: 0.32,
  loss: 0.3,
  crateBreak: 0.4,
};

/** How many of each sound may start per second. Without this the volley is a buzzsaw. */
const RATE: Partial<Record<SfxName, number>> = {
  shoot: 11,
  hit: 16,
  kill: 12,
  clang: 8,
  foeShot: 6,
  bite: 4,
  hurt: 4,
};

/** A 16-step loop at 150 ms (100 bpm). Same notes as the shipped 2D build, so it still sounds
 *  like the same game. Bass on the beat, lead on every step, kick every 8, hat off-beat. */
const BASS_F = [65.41, 65.41, 98.0, 98.0, 110.0, 110.0, 87.31, 98.0];
const LEAD_F = [
  329.63, 392.0, 440.0, 392.0, 329.63, 293.66, 261.63, 293.66, 349.23, 392.0, 440.0, 523.25,
  493.88, 392.0, 440.0, 392.0,
];
const STEP_MS = 150;

export class AudioKit {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;

  private musicTimer: number | null = null;
  private step = 0;
  /** Per-sound last-fired timestamp, for the rate limiter. */
  private readonly lastAt = new Map<SfxName, number>();

  muted = false;
  musicOn = false;
  /** How many sounds this kit has actually synthesised. The audio probe reads it. */
  played = 0;

  get state(): AudioContextState | 'none' {
    return this.ctx ? this.ctx.state : 'none';
  }

  get volume(): { sfx: number; music: number } {
    return { sfx: this.sfxBus?.gain.value ?? 0, music: this.musicBus?.gain.value ?? 0 };
  }

  /**
   * Create/resume the context. Must be called from inside a user gesture (click/pointerdown/
   * keydown) or mobile Safari will refuse to start it and the game stays silent forever.
   */
  async wake(): Promise<boolean> {
    if (!this.ctx) {
      const Ctor: typeof AudioContext | undefined =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return false;
      try {
        this.ctx = new Ctor();
      } catch {
        return false;
      }
      this.build();
    }
    if (this.ctx.state === 'suspended') {
      try {
        await this.ctx.resume();
      } catch {
        /* the gesture was not trusted; the next tap will try again */
      }
    }
    return this.ctx.state === 'running';
  }

  private build(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    this.master = ctx.createGain();
    this.master.gain.value = 1;
    this.master.connect(ctx.destination);

    this.sfxBus = ctx.createGain();
    this.sfxBus.gain.value = 0.9;
    this.sfxBus.connect(this.master);

    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = 0.42;
    this.musicBus.connect(this.master);

    const len = Math.floor(ctx.sampleRate * 0.4);
    this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.master && this.ctx) {
      // Ramp instead of a hard cut: an instant gain change on a running oscillator clicks.
      this.master.gain.cancelScheduledValues(this.ctx.currentTime);
      this.master.gain.setTargetAtTime(muted ? 0 : 1, this.ctx.currentTime, 0.02);
    }
  }

  /* ------------------------------------------------------------------ primitives */

  private tone(
    freq: number,
    dur: number,
    type: OscillatorType,
    vol: number,
    when = 0,
    dest?: AudioNode | null,
  ): void {
    const ctx = this.ctx;
    if (!ctx || this.muted || ctx.state !== 'running') return;
    const t = ctx.currentTime + when;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, freq * 0.55), t + dur);
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur + 0.02);
    osc.connect(gain);
    gain.connect(dest ?? this.sfxBus ?? ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.04);
  }

  private noise(
    dur: number,
    vol: number,
    freq: number,
    q = 1.2,
    when = 0,
    dest?: AudioNode | null,
  ): void {
    const ctx = this.ctx;
    if (!ctx || !this.noiseBuf || this.muted || ctx.state !== 'running') return;
    const t = ctx.currentTime + when;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = freq;
    bp.Q.value = q;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(bp);
    bp.connect(gain);
    gain.connect(dest ?? this.sfxBus ?? ctx.destination);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  /* ------------------------------------------------------------------ sfx */

  /**
   * Fire one named sound, ignoring the rate limiter. Only the debug probe uses this: the
   * limiter exists so a 60-round volley does not become 60 reports, and a coverage test that
   * trips over it would be measuring the limiter instead of the sound.
   */
  playNow(name: SfxName): boolean {
    this.lastAt.delete(name);
    return this.play(name);
  }

  /** Fire one named sound, subject to its rate limit. Returns whether it actually played. */
  play(name: SfxName): boolean {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return false;
    const cap = RATE[name];
    if (cap !== undefined) {
      const now = this.ctx.currentTime;
      const prev = this.lastAt.get(name) ?? -1e9;
      if (now - prev < 1 / cap) return false;
      this.lastAt.set(name, now);
    }
    const v = VOL[name];
    switch (name) {
      case 'shoot':
        this.noise(0.045, v * 0.34, 2600, 0.9);
        this.tone(220, 0.04, 'square', v * 0.2);
        break;
      case 'hit':
        this.noise(0.03, v, 3400, 1.5);
        break;
      case 'kill':
        // Measured peak 0.009 at v*0.19 — an order of magnitude under the rest of the set,
        // i.e. a kill you cannot hear over the volley. Both partials come up together.
        this.tone(300, 0.09, 'square', v * 0.62);
        this.tone(180, 0.12, 'sawtooth', v * 0.46, 0.04);
        break;
      case 'clang':
        this.noise(0.06, v, 3200, 3.2);
        this.tone(1560, 0.06, 'square', v * 0.18);
        break;
      case 'armorBreak':
        this.noise(0.1, v, 2600, 2.4);
        this.tone(700, 0.1, 'triangle', v * 0.17);
        break;
      case 'right':
        this.tone(660, 0.1, 'triangle', v * 0.2);
        this.tone(990, 0.14, 'triangle', v * 0.2, 0.09);
        break;
      case 'wrong':
        this.tone(180, 0.2, 'sawtooth', v * 0.19);
        this.noise(0.12, v * 0.19, 400);
        break;
      case 'key':
        // Measured 0.026 peak — barely over the floor for a cue the player hears 1000× a run.
        this.tone(1200, 0.035, 'sine', v * 0.62);
        this.tone(1800, 0.02, 'sine', v * 0.3, 0.012);
        break;
      case 'bite':
        this.tone(120, 0.18, 'sawtooth', v * 0.21);
        this.noise(0.14, v * 0.21, 300);
        break;
      case 'hurt':
        this.tone(96, 0.14, 'square', v * 0.58);
        this.noise(0.1, v * 0.5, 420, 1.1);
        break;
      case 'foeShot':
        this.noise(0.06, v * 0.28, 900, 1.6);
        this.tone(150, 0.1, 'sawtooth', v * 0.22);
        break;
      case 'levelClear':
        [523, 659, 784, 1047, 1319].forEach((f, i) =>
          this.tone(f, 0.18, 'triangle', v * 0.2, i * 0.1),
        );
        break;
      case 'win':
        [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.16, 'triangle', v * 0.22, i * 0.11));
        break;
      case 'lose':
        [392, 330, 262, 196].forEach((f, i) => this.tone(f, 0.2, 'sawtooth', v * 0.19, i * 0.13));
        break;
      case 'ui':
        this.tone(784, 0.09, 'triangle', v * 0.27);
        this.tone(1175, 0.14, 'triangle', v * 0.23, 0.08);
        break;
      case 'start':
        [392, 523, 659, 784].forEach((f, i) => this.tone(f, 0.15, 'triangle', v * 0.22, i * 0.07));
        break;
      case 'gain':
        // Rising arpeggio: reinforcement arriving.
        [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.14, 'triangle', v * 0.28, i * 0.06));
        this.noise(0.06, v * 0.12, 3200, 1.6, 0.02);
        break;
      case 'crateBreak':
        // Splintering wood, then a low thud of something heavy hitting the road.
        this.noise(0.16, v * 0.34, 2400, 1.1);
        this.noise(0.1, v * 0.26, 900, 1.6, 0.05);
        this.tone(150, 0.18, 'triangle', v * 0.34, 0.02);
        this.tone(88, 0.22, 'sine', v * 0.3, 0.08);
        break;
      case 'loss':
        // Falling, duller: men lost.
        [392, 311, 262].forEach((f, i) => this.tone(f, 0.16, 'sawtooth', v * 0.24, i * 0.07));
        this.noise(0.1, v * 0.16, 380, 1.1, 0.03);
        break;
    }
    this.played++;
    return true;
  }

  /* ------------------------------------------------------------------ music */

  startMusic(): void {
    if (!this.ctx || this.ctx.state !== 'running' || this.musicOn) return;
    this.musicOn = true;
    this.step = 0;
    this.musicTick();
    this.musicTimer = window.setInterval(() => this.musicTick(), STEP_MS);
  }

  stopMusic(): void {
    this.musicOn = false;
    if (this.musicTimer !== null) {
      window.clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
  }

  private musicTick(): void {
    const ctx = this.ctx;
    if (!this.musicOn || !ctx || this.muted || ctx.state !== 'running') return;
    const s = this.step % 16;
    const bus = this.musicBus;
    if (s % 2 === 0) {
      const f = BASS_F[(s / 2) % 8]!;
      this.tone(f, 0.3, 'triangle', 0.5, 0, bus);
      this.tone(f * 2, 0.16, 'square', 0.12, 0, bus);
    }
    this.tone(LEAD_F[s]!, 0.2, 'square', 0.2, 0, bus);
    if (s % 8 === 0) {
      this.tone(120, 0.18, 'sine', 0.5, 0, bus);
      this.noise(0.05, 0.1, 220, 1.2, 0, bus);
    }
    if (s % 4 === 2) this.noise(0.03, 0.05, 5200, 2, 0, bus);
    this.step++;
  }

  /** Suspending on tab-hide is what keeps a backgrounded phone from draining its battery. */
  suspend(): void {
    void this.ctx?.suspend().catch(() => {});
  }

  resume(): void {
    void this.ctx?.resume().catch(() => {});
  }
}
