import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withTimeout, bannerText, boardLines, cardText, fallbackShareUrl, gameLink, parseChallenge, storyText } from '../src/client/challenge.ts';

test('parseChallenge reconoce solo c_<10 caracteres>', () => {
  assert.equal(parseChallenge('c_ab12cd34ef'), 'ab12cd34ef');
  assert.equal(parseChallenge('test_seed32'), null);
  assert.equal(parseChallenge('c_short'), null);
  assert.equal(parseChallenge('c_AB12CD34EF'), null);
  assert.equal(parseChallenge(''), null);
});

test('link del juego con y sin código', () => {
  assert.equal(gameLink(), 'https://t.me/ronda32games_bot/orbithop');
  assert.equal(gameLink('ab12cd34ef'), 'https://t.me/ronda32games_bot/orbithop?startapp=c_ab12cd34ef');
});

test('textos exactos de la tarjeta, el cartel y la historia', () => {
  assert.equal(cardText('Nacho R.', '21'), "Nacho R. reached planet 21 in today's Orbit Hop. Can you beat it?");
  assert.equal(bannerText('Nacho R.', '21'), 'Nacho R. challenged you: planet 21');
  assert.equal(bannerText('Nacho R.', null), 'Nacho R. challenged you!');
  assert.equal(storyText('21'), 'I reached planet 21 in today\'s Orbit Hop. Can you beat it? t.me/ronda32games_bot/orbithop');
});

test('link de respaldo t.me/share/url codificado', () => {
  const u = new URL(fallbackShareUrl('https://t.me/ronda32games_bot/orbithop?startapp=c_ab12cd34ef', "Nacho R. reached planet 21 & more"));
  assert.equal(u.origin + u.pathname, 'https://t.me/share/url');
  assert.equal(u.searchParams.get('url'), 'https://t.me/ronda32games_bot/orbithop?startapp=c_ab12cd34ef');
  assert.equal(u.searchParams.get('text'), 'Nacho R. reached planet 21 & more');
});

test('filas de la tabla con You y puntos de relleno', () => {
  assert.deepEqual(boardLines([
    { name: 'Nacho R.', planet: 21, label: '21', score: 2500, me: true },
    { name: 'Juan B.', planet: 18, label: null, score: 900, me: false },
    { name: 'Bartholomew Z.', planet: 12, label: '12', score: 10, me: false },
  ]), ['1. You ........ 21', '2. Juan B. .... 18', '3. Bartholom .. 12']);
});

test('withTimeout corta una promesa colgada y deja pasar una rápida', async () => {
  await assert.rejects(withTimeout(new Promise(() => {}), 20), /timeout/);
  assert.equal(await withTimeout(Promise.resolve(7), 20), 7);
});
