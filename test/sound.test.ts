import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countdownBeep, cuesFor, landNote, musicIntensity, riserBar, SCALE, sectionAt } from '../src/client/cues.ts';
import type { SimEvent } from '../src/rules/index.ts';

const node = {} as Extract<SimEvent, { type: 'capture' }>['node'];

test('each game event maps to its sound cue', () => {
  const evs: SimEvent[] = [
    { type: 'launch', x: 0, y: 0 },
    { type: 'capture', x: 0, y: 0, perfect: false, depth: 1, pts: 100, node },
    { type: 'capture', x: 0, y: 0, perfect: true, depth: 1, pts: 100, node },
    { type: 'capture', x: 0, y: 0, perfect: false, depth: 3, pts: 300, node },
    { type: 'miss', x: 0, y: 0, cause: 'wall' },
    { type: 'asteroidBroken', x: 0, y: 0 },
    { type: 'powerup', x: 0, y: 0, pu: 'grav' },
    { type: 'timeBonus', x: 0, y: 0, ticks: 60 },
    { type: 'bonus32', x: 0, y: 0 },
    { type: 'end' },
  ];
  assert.deepEqual(cuesFor(evs, 2).map(c => c.cue),
    ['launch', 'land', 'perfect', 'skip', 'boom', 'crash', 'powerup', 'time', 'fanfare', 'end']);
});

test('landing notes climb the scale with the combo and stop at the top', () => {
  assert.equal(landNote(1), SCALE[0]);
  assert.ok(landNote(3) > landNote(2));
  assert.equal(landNote(99), SCALE[SCALE.length - 1]);
  const land = cuesFor([{ type: 'capture', x: 0, y: 0, perfect: false, depth: 1, pts: 100, node }], 3)[0]!;
  assert.equal(land.note, landNote(3));
});

test('countdown beeps once per whole second in the last 5 seconds', () => {
  const hz = 60;
  assert.equal(countdownBeep(6 * hz + 1, 6 * hz, hz), null, 'not at 6 s');
  assert.equal(countdownBeep(5 * hz + 1, 5 * hz, hz), 5);
  assert.equal(countdownBeep(5 * hz, 5 * hz - 1, hz), null, 'only when crossing the second');
  assert.equal(countdownBeep(1 * hz + 1, 1 * hz, hz), 1);
  assert.equal(countdownBeep(1, 0, hz), null, 'the end has its own sound');
});

test('in a match the music goes chill, groove, action and back to chill', () => {
  const at = (bar: number) => sectionAt(bar, 'play', 1);
  assert.deepEqual([0, 3].map(at), ['chill', 'chill']);
  assert.deepEqual([4, 11].map(at), ['groove', 'groove']);
  assert.deepEqual([12, 19].map(at), ['action', 'action']);
  assert.deepEqual([20, 23].map(at), ['chill', 'chill']);
  assert.equal(at(24), 'chill', 'the form loops');
  assert.equal(at(28), 'groove');
});

test('the menu stays chill and the last 10 seconds are always action', () => {
  assert.equal(sectionAt(14, 'menu', 1), 'chill');
  assert.equal(sectionAt(0, 'play', 2), 'action');
  assert.equal(sectionAt(21, 'play', 2), 'action');
});

test('a riser plays in the bar before the action starts', () => {
  assert.equal(riserBar(11, 'play'), true);
  assert.equal(riserBar(10, 'play'), false);
  assert.equal(riserBar(12, 'play'), false);
  assert.equal(riserBar(11, 'menu'), false);
});

test('music gets more intense in the last 10 seconds', () => {
  assert.equal(musicIntensity(30 * 60, 60), 1);
  assert.equal(musicIntensity(10 * 60, 60), 2);
  assert.equal(musicIntensity(3 * 60, 60), 2);
});
