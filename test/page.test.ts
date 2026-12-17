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
