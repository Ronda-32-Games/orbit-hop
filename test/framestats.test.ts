import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FrameStats } from '../src/client/framestats.ts';

test('frame stats report refresh rate, slow frames, worst frame and uneven steps', () => {
  const st = new FrameStats();
  for (let i = 0; i < 59; i++) st.record(1000 / 60, 1);
  st.record(50, 3);
  st.record(1000 / 60, 0);
  const s = st.summary();
  assert.equal(s.hz, 60);
  assert.equal(s.slow, 1);
  assert.equal(s.worstMs, 50);
  assert.equal(s.uneven, 2);
});

test('frame stats start empty and reset', () => {
  const st = new FrameStats();
  assert.deepEqual(st.summary(), { hz: 0, slow: 0, worstMs: 0, uneven: 0 });
  st.record(40, 2);
  st.reset();
  assert.deepEqual(st.summary(), { hz: 0, slow: 0, worstMs: 0, uneven: 0 });
});
