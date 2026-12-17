import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../src/client/index.html', import.meta.url), 'utf8');

// game.js reads Telegram.WebApp.initData once at start-up. If the Telegram script loads
// after it (async), initData is empty: no Daily button and no request reaches the server.
test('Telegram script loads before game.js and is not async or deferred', () => {
  const tgTag = html.match(/<script[^>]*telegram-web-app\.js[^>]*>/)?.[0];
  assert.ok(tgTag, 'index.html must load telegram-web-app.js');
  assert.doesNotMatch(tgTag, /\basync\b|\bdefer\b/, 'telegram-web-app.js must load synchronously');
  const tgAt = html.indexOf(tgTag);
  const gameAt = html.search(/<script[^>]*game\.js/);
  assert.ok(gameAt > tgAt, 'telegram-web-app.js must come before game.js');
});

// Ignacio, 2026-12-17: "que siempre estén los 2 botones". Daily and Practice are always on the menu;
// Daily is never hidden while the server answers (a new player used to see only Practice).
test('menu always shows both Daily and Practice', () => {
  const daily = html.match(/<button[^>]*id="b-daily"[^>]*>/)?.[0];
  const practice = html.match(/<button[^>]*id="b-practice"[^>]*>/)?.[0];
  assert.ok(daily && practice, 'both buttons exist');
  assert.doesNotMatch(daily, /\bhidden\b/, 'Daily starts visible');
  assert.doesNotMatch(practice, /\bhidden\b/, 'Practice starts visible');
  const main = readFileSync(new URL('../src/client/main.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(main, /b-daily'\)\.hidden\s*=|\bb\.hidden\s*=\s*true/, 'main.ts never hides Daily');
});
