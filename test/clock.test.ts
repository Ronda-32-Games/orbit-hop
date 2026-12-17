import { test } from 'node:test';
import assert from 'node:assert/strict';
import { advance, START_ACC } from '../src/client/clock.ts';

const DT = 1 / 60;

/** Frame times as the browser reports them: vsync period, rounded to 0.1 ms, with ±0.1 ms jitter. */
function frames(hz: number, n: number): number[] {
  const out: number[] = [];
  let prev = 0;
  for (let i = 1; i <= n; i++) {
    const jitter = (((i * 7919) % 21) - 10) / 100;
    const t = Math.round((i * 1000 / hz + jitter) * 10) / 10;
    out.push((t - prev) / 1000);
    prev = t;
  }
  return out;
}

function run(deltas: number[]) {
  let acc = START_ACC(DT);
  const steps: number[] = [];
  for (const d of deltas) { const r = advance(acc, d, DT); acc = r.acc; steps.push(r.steps); }
  return steps;
}

test('a 60 Hz screen advances exactly one step every frame', () => {
  const steps = run(frames(60, 600));
  assert.deepEqual(steps.filter(n => n !== 1).length, 0);
});

test('game time keeps up with real time on a 144 Hz screen', () => {
  const steps = run(frames(144, 1440));
  const total = steps.reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(total - 600) <= 1, `10 s should be 600 steps, got ${total}`);
  assert.ok(steps.every(n => n <= 1), 'never two steps in one frame');
});

test('a long hitch is capped at a quarter second of catch-up', () => {
  const r = advance(START_ACC(DT), 2, DT);
  assert.equal(r.steps, 15);
});
