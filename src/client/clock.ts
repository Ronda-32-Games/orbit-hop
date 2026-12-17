/** Fixed-step game clock: how many simulation steps a frame of `d` seconds advances. */

/** Longest catch-up after a hitch, in seconds. */
export const MAX_FRAME_S = 0.25;

/**
 * Accumulator value at the start of a run or after a pause. Half a step keeps the remainder away
 * from the step boundary: starting at 0, a 60 Hz frame reported as 16.6 ms instead of 16.67 ms
 * ran 0 steps and the next one 2, so the ship moved in jerks on fast machines.
 */
export const START_ACC = (dt: number): number => dt / 2;

export function advance(acc: number, d: number, dt: number): { steps: number; acc: number } {
  acc += Math.min(d, MAX_FRAME_S);
  let steps = 0;
  while (acc >= dt) { acc -= dt; steps++; }
  return { steps, acc };
}
