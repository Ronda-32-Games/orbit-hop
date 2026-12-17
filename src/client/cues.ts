/**
 * Which sound each game event plays. Pure functions (no Web Audio), so they are testable
 * in Node; audio.ts turns the cues into sound.
 */
import type { SimEvent } from '../rules/index.ts';

/** A minor pentatonic, two octaves (Hz). Landings climb it as the combo grows. */
export const SCALE = [220, 261.63, 293.66, 329.63, 392, 440, 523.25, 587.33, 659.25, 783.99] as const;

export type CueName = 'launch' | 'land' | 'perfect' | 'skip' | 'boom' | 'crash' | 'powerup' | 'time' | 'fanfare' | 'end';
export interface Cue { cue: CueName; note?: number }

/** Note for a landing with the given combo (1 = no combo). */
export function landNote(combo: number): number {
  const i = Math.max(0, Math.min(SCALE.length - 1, Math.floor(combo) - 1));
  return SCALE[i]!;
}

/** Sound cues for the events of one tick. `combo` is the combo after those events. */
export function cuesFor(evs: readonly SimEvent[], combo: number): Cue[] {
  const out: Cue[] = [];
  for (const e of evs) {
    switch (e.type) {
      case 'launch': out.push({ cue: 'launch' }); break;
      case 'capture':
        if (e.depth > 1) out.push({ cue: 'skip', note: landNote(combo) });
        else out.push({ cue: e.perfect ? 'perfect' : 'land', note: landNote(combo) });
        break;
      case 'miss': out.push({ cue: 'boom' }); break;
      case 'asteroidBroken': out.push({ cue: 'crash' }); break;
      case 'powerup': out.push({ cue: 'powerup' }); break;
      case 'timeBonus': out.push({ cue: 'time' }); break;
      case 'bonus32': out.push({ cue: 'fanfare' }); break;
      case 'end': out.push({ cue: 'end' }); break;
    }
  }
  return out;
}

/** Seconds left to beep (5..1) when the clock crosses a whole second, else null. */
export function countdownBeep(prevTicksLeft: number, ticksLeft: number, hz: number): number | null {
  const before = Math.ceil(prevTicksLeft / hz), now = Math.ceil(ticksLeft / hz);
  if (now === before || now < 1 || now > 5) return null;
  return now;
}

export type Section = 'chill' | 'groove' | 'action';

/** Song form in a match, one entry per bar (24 bars ≈ 51 s at 112 BPM), then it loops. */
const FORM: readonly Section[] = [
  ...Array<Section>(4).fill('chill'),
  ...Array<Section>(8).fill('groove'),
  ...Array<Section>(8).fill('action'),
  ...Array<Section>(4).fill('chill'),
];

/** Section that plays at a bar. The menu stays chill; the last 10 seconds are always action. */
export function sectionAt(bar: number, mode: 'menu' | 'play', intensity: 1 | 2): Section {
  if (mode === 'menu') return 'chill';
  if (intensity === 2) return 'action';
  return FORM[bar % FORM.length]!;
}

/** True in the bar right before the action starts: a noise riser builds into it. */
export function riserBar(bar: number, mode: 'menu' | 'play'): boolean {
  if (mode === 'menu') return false;
  const i = bar % FORM.length;
  return FORM[i] !== 'action' && FORM[(i + 1) % FORM.length] === 'action';
}

/** Music layers: 1 normal, 2 in the last 10 seconds (forces the action section). */
export function musicIntensity(ticksLeft: number, hz: number): 1 | 2 {
  return ticksLeft <= 10 * hz ? 2 : 1;
}
