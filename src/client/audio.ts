/**
 * Sound effects and music, synthesized with Web Audio: no audio files to download.
 *
 * Graph: sfx ─────────────┐
 *        music → duck ────┼→ master → limiter → speakers
 * The duck gain dips the music under big hits without touching the music volume.
 * Browsers only allow sound after a tap, so nothing plays until unlock().
 */
import { type Cue, riserBar, sectionAt } from './cues.ts';

type Store = { get<T>(k: string): T | null; set(k: string, v: unknown): void };
export type MusicMode = 'off' | 'menu' | 'play';

const BPM = 112;
const STEP = 60 / BPM / 4;   // one 16th note in seconds
const LOOKAHEAD = 0.12;      // schedule this far ahead (s)
// A minor loop, one chord per bar: Am, F, C, G (Hz, low octave).
const CHORDS = [
  [110, 130.81, 164.81],
  [87.31, 110, 130.81],
  [130.81, 164.81, 196],
  [98, 123.47, 146.83],
] as const;
const ARP = [0, 1, 2, 1, 0, 2, 1, 2] as const;
// Lead for the action section: one 8th-note phrase per chord (A minor pentatonic, 0 = rest).
const LEAD = [
  [659.25, 0, 880, 0, 783.99, 659.25, 0, 587.33],
  [523.25, 0, 587.33, 659.25, 0, 523.25, 440, 0],
  [659.25, 0, 783.99, 0, 880, 783.99, 659.25, 0],
  [587.33, 0, 659.25, 783.99, 0, 659.25, 587.33, 0],
] as const;

export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfx!: GainNode;
  private music!: GainNode;
  private duck!: GainNode;
  private noise!: AudioBuffer;
  private mode: MusicMode = 'off';
  private intensity: 1 | 2 = 1;
  private step = 0;
  private bar = 0;
  private nextAt = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  enabled: boolean;

  constructor(private store: Store) {
    this.enabled = store.get<boolean>('oh.sound') ?? true;
  }

  /** Call from a tap: creates or resumes the audio context. */
  unlock() {
    if (!this.ctx) {
      const AC = globalThis.AudioContext ?? (globalThis as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      try { this.build(new AC()); } catch { return; }
    }
    if (this.ctx!.state === 'suspended' && !document.hidden) void this.ctx!.resume();
  }

  private build(ctx: AudioContext) {
    this.ctx = ctx;
    const lim = ctx.createDynamicsCompressor();
    lim.threshold.value = -10; lim.knee.value = 6; lim.ratio.value = 12;
    lim.attack.value = 0.003; lim.release.value = 0.25;
    lim.connect(ctx.destination);
    this.master = ctx.createGain(); this.master.gain.value = this.enabled ? 0.8 : 0;
    this.master.connect(lim);
    this.sfx = ctx.createGain(); this.sfx.gain.value = 0.9; this.sfx.connect(this.master);
    this.duck = ctx.createGain(); this.duck.connect(this.master);
    this.music = ctx.createGain(); this.music.gain.value = 0; this.music.connect(this.duck);
    const len = Math.floor(ctx.sampleRate * 0.5);
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.applyMode();
  }

  setEnabled(on: boolean) {
    this.enabled = on;
    this.store.set('oh.sound', on);
    if (this.ctx) this.master.gain.setTargetAtTime(on ? 0.8 : 0, this.ctx.currentTime, 0.05);
    if (on) this.unlock();
  }

  /** Pause all sound while the app is in the background. */
  suspend() { if (this.ctx?.state === 'running') void this.ctx.suspend(); }
  resume() { if (this.ctx && this.ctx.state === 'suspended') void this.ctx.resume(); }

  setMode(m: MusicMode) {
    if (m === this.mode) return;
    this.mode = m;
    if (m !== 'play') this.intensity = 1;
    if (m === 'play') { this.step = 0; this.bar = 0; } // every match starts at the top of the song
    this.applyMode();
  }

  setIntensity(i: 1 | 2) { this.intensity = i; }

  private applyMode() {
    const ctx = this.ctx;
    if (!ctx) return;
    const vol = this.mode === 'play' ? 0.55 : this.mode === 'menu' ? 0.35 : 0;
    this.music.gain.setTargetAtTime(vol, ctx.currentTime, 0.4);
    if (this.mode === 'off') { if (this.timer) { clearInterval(this.timer); this.timer = null; } return; }
    if (!this.timer) {
      this.nextAt = ctx.currentTime + 0.05;
      this.timer = setInterval(() => this.schedule(), 25);
    }
  }

  // ---- music --------------------------------------------------------------
  private schedule() {
    const ctx = this.ctx!;
    if (ctx.state !== 'running') { this.nextAt = ctx.currentTime + 0.05; return; }
    while (this.nextAt < ctx.currentTime + LOOKAHEAD) {
      this.musicStep(this.bar, this.step, this.nextAt);
      this.step = (this.step + 1) % 16;
      if (this.step === 0) this.bar++;
      this.nextAt += STEP;
    }
  }

  private musicStep(bar: number, s: number, t: number) {
    const ch = CHORDS[bar % 4]!;
    const mode = this.mode === 'play' ? 'play' : 'menu';
    const sec = sectionAt(bar, mode, this.intensity);
    const inGame = mode === 'play';
    const action = sec === 'action', groove = sec === 'groove';

    // pad: always; brighter in action
    if (s === 0) for (const f of ch) this.pad(f * 2, t, STEP * 16, action ? 1800 : 900);
    // arpeggio: 8ths, 16ths in action (an octave up)
    if (s % 2 === 0 || action) {
      const n = ARP[(action ? s : s >> 1) % ARP.length]!;
      const oct = action ? 4 : s >= 8 ? 4 : 2;
      this.tone('triangle', ch[n]! * oct, t, 0.13, inGame ? (action ? 0.04 : 0.05) : 0.035, this.music);
    }
    if (!inGame) return;

    // drums
    const kick = action ? s % 4 === 0 : groove ? s === 0 || s === 8 || s === 11 : s === 0;
    if (kick) this.kick(t, action ? 0.4 : 0.3);
    if ((groove || action) && (s === 4 || s === 12)) this.clap(t);
    if (groove && s % 4 === 2) this.hat(t, 0.035);
    if (action) this.hat(t, s % 2 === 0 ? 0.03 : 0.05);
    if (action && s === 0 && sectionAt(bar - 1, mode, this.intensity) !== 'action') this.crashCymbal(t);

    // bass
    const root = ch[0]! / 2;
    if (sec === 'chill' && s === 0) this.tone('sine', root, t, 0.5, 0.2, this.music);
    if (groove && [0, 3, 6, 8, 10, 14].includes(s)) this.tone('sine', s === 6 || s === 14 ? root * 1.5 : root, t, 0.2, 0.24, this.music);
    if (action && s % 2 === 0) this.bass(s % 4 === 2 ? root * 2 : root, t);

    // lead
    if (action && s % 2 === 0) {
      const f = LEAD[bar % 4]![s >> 1]!;
      if (f) this.lead(f, t);
    }

    // build-up into the action
    if (riserBar(bar, mode) && this.intensity === 1) {
      if (s === 0) this.riser(t, STEP * 16);
      if (s >= 12) this.clap(t, 0.12 + (s - 12) * 0.04);
    }
  }

  private bass(f: number, t: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator(), lp = ctx.createBiquadFilter(), g = ctx.createGain();
    o.type = 'sawtooth'; o.frequency.value = f;
    lp.type = 'lowpass'; lp.frequency.setValueAtTime(900, t); lp.frequency.exponentialRampToValueAtTime(200, t + 0.15);
    g.gain.setValueAtTime(0.16, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    o.connect(lp); lp.connect(g); g.connect(this.music); o.start(t); o.stop(t + 0.2);
  }

  private lead(f: number, t: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator(), lp = ctx.createBiquadFilter(), g = ctx.createGain();
    o.type = 'square'; o.frequency.value = f;
    lp.type = 'lowpass'; lp.frequency.value = 2400;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.045, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, t + STEP * 2.2);
    o.connect(lp); lp.connect(g); g.connect(this.music); o.start(t); o.stop(t + STEP * 2.3);
  }

  private clap(t: number, vol = 0.18) {
    this.noiseHit(t, 'bandpass', 1800, 0.12, vol, this.music);
    this.tone('triangle', 190, t, 0.06, vol * 0.4, this.music);
  }

  private crashCymbal(t: number) { this.noiseHit(t, 'highpass', 5000, 1.1, 0.12, this.music); }

  private riser(t: number, len: number) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource(); src.buffer = this.noise; src.loop = true;
    const hp = ctx.createBiquadFilter(); hp.type = 'bandpass'; hp.Q.value = 2;
    hp.frequency.setValueAtTime(400, t); hp.frequency.exponentialRampToValueAtTime(7000, t + len);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, t); g.gain.exponentialRampToValueAtTime(0.12, t + len);
    src.connect(hp); hp.connect(g); g.connect(this.music); src.start(t); src.stop(t + len);
  }

  private pad(f: number, t: number, len: number, cutoff = 900) {
    const ctx = this.ctx!;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = cutoff;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.045, t + 0.4);
    g.gain.setValueAtTime(0.045, t + len - 0.3);
    g.gain.linearRampToValueAtTime(0, t + len);
    lp.connect(g); g.connect(this.music);
    for (const det of [-6, 6]) {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = det;
      o.connect(lp); o.start(t); o.stop(t + len + 0.05);
    }
  }

  private kick(t: number, vol = 0.35) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(120, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.15);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    o.connect(g); g.connect(this.music); o.start(t); o.stop(t + 0.2);
  }

  private hat(t: number, vol: number) { this.noiseHit(t, 'highpass', 7000, 0.035, vol, this.music); }

  // ---- building blocks ----------------------------------------------------
  private tone(type: OscillatorType, f: number, t: number, len: number, vol: number, out: AudioNode, toF?: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t);
    if (toF) o.frequency.exponentialRampToValueAtTime(toF, t + len);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0008, t + len);
    o.connect(g); g.connect(out); o.start(t); o.stop(t + len + 0.02);
  }

  private noiseHit(t: number, type: BiquadFilterType, f: number, len: number, vol: number, out: AudioNode, toF?: number) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource(); src.buffer = this.noise;
    const flt = ctx.createBiquadFilter(); flt.type = type; flt.frequency.setValueAtTime(f, t);
    if (toF) flt.frequency.exponentialRampToValueAtTime(toF, t + len);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0008, t + len);
    src.connect(flt); flt.connect(g); g.connect(out);
    src.start(t, Math.random() * 0.2); src.stop(t + len + 0.02);
  }

  /** Small random pitch change so repeated sounds do not feel mechanical. */
  private vary(f: number) { return f * (1 + (Math.random() - 0.5) * 0.03); }

  private dip(t: number, len: number) {
    this.duck.gain.cancelScheduledValues(t);
    this.duck.gain.setTargetAtTime(0.35, t, 0.02);
    this.duck.gain.setTargetAtTime(1, t + len, 0.25);
  }

  private ready(): number | null {
    if (!this.ctx || !this.enabled || this.ctx.state !== 'running') return null;
    return this.ctx.currentTime;
  }

  // ---- effects ------------------------------------------------------------
  play(c: Cue) {
    const t = this.ready();
    if (t === null) return;
    const out = this.sfx, n = c.note ?? 440;
    switch (c.cue) {
      case 'launch': this.tone('sine', this.vary(320), t, 0.1, 0.16, out, 660); break;
      case 'land':
        this.tone('triangle', n * 2, t, 0.28, 0.24, out);
        this.tone('sine', n, t, 0.2, 0.12, out);
        break;
      case 'perfect':
        this.tone('triangle', n * 2, t, 0.3, 0.24, out);
        this.tone('sine', n * 4, t + 0.05, 0.22, 0.09, out);
        this.tone('sine', n * 6, t + 0.1, 0.2, 0.06, out);
        break;
      case 'skip':
        this.tone('triangle', n * 2, t, 0.22, 0.22, out);
        this.tone('triangle', n * 3, t + 0.07, 0.3, 0.18, out);
        break;
      case 'boom':
        this.noiseHit(t, 'lowpass', 1400, 0.45, 0.4, out, 120);
        this.tone('sine', 110, t, 0.4, 0.32, out, 38);
        this.dip(t, 0.35);
        break;
      case 'crash': this.noiseHit(t, 'bandpass', this.vary(2600), 0.16, 0.3, out); break;
      case 'powerup':
        [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => this.tone('triangle', f, t + i * 0.05, 0.16, 0.11, out));
        break;
      case 'time':
        this.tone('sine', 880, t, 0.08, 0.12, out);
        this.tone('sine', 1320, t + 0.08, 0.12, 0.12, out);
        break;
      case 'fanfare':
        [523.25, 659.25, 783.99].forEach((f, i) => this.tone('sawtooth', f, t + i * 0.09, 0.16, 0.07, out));
        this.tone('sawtooth', 1046.5, t + 0.27, 0.7, 0.08, out);
        this.tone('triangle', 523.25, t + 0.27, 0.7, 0.12, out);
        this.dip(t, 1);
        break;
      case 'end':
        [440, 329.63, 261.63, 220].forEach((f, i) => this.tone('triangle', f, t + i * 0.12, 0.5, 0.15, out));
        break;
    }
  }

  /** Clock tick in the last seconds; higher pitch on the final one. */
  beep(secondsLeft: number) {
    const t = this.ready();
    if (t !== null) this.tone('sine', secondsLeft === 1 ? 1320 : 990, t, 0.09, 0.11, this.sfx);
  }

  /** Short click for buttons. */
  click() {
    const t = this.ready();
    if (t !== null) this.tone('square', 1500, t, 0.035, 0.035, this.sfx);
  }
}
