// Desafío del Daily: amigos, grupos, rankings, avisos y tarjeta.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handle, type Env } from '../src/server/worker.ts';
import { signInitDataForTest } from '../src/server/telegram.ts';
import { replay } from '../src/rules/index.ts';
import { playBot } from '../tools/bot.ts';
import { makeD1 } from './d1.ts';

const T0 = Date.UTC(2026, 10, 1, 15, 0, 0);
const DAY = 86400000;
const ORIGIN = 'https://ronda-32-games.github.io';
const TOKEN = '123456:TEST-TOKEN';

type BotLog = { method: string; body: any }[];

function makeEnv(over: Partial<Env> = {}) {
  return {
    BOT_TOKEN: TOKEN, TOKEN_SECRET: 'token-secret-test', DAILY_SECRET: 'daily-secret-test',
    STATS_TOKEN: 'stats-test', ALLOWED_ORIGIN: ORIGIN, EVENTS_ENABLED: 'true', DB: makeD1(), ...over,
  } as Env & { DB: ReturnType<typeof makeD1> };
}

interface Who { uid: number; first?: string; last?: string; startParam?: string; chatType?: string; chatInstance?: string; write?: boolean }

async function initData(w: Who, nowMs: number) {
  const user: Record<string, unknown> = { id: w.uid, first_name: w.first ?? `P${w.uid}`, language_code: 'en' };
  if (w.last) user.last_name = w.last;
  if (w.write) user.allows_write_to_pm = true;
  const f: Record<string, string> = { auth_date: String(Math.floor(nowMs / 1000)), query_id: 'AAH-test', user: JSON.stringify(user) };
  if (w.startParam) f.start_param = w.startParam;
  if (w.chatType) f.chat_type = w.chatType;
  if (w.chatInstance) f.chat_instance = w.chatInstance;
  return signInitDataForTest(f, TOKEN);
}

/** Bot de Telegram falso: guarda las llamadas y responde lo que diga `reply`. */
function fakeBot(reply: (method: string, body: any) => { ok: boolean; status: number; result?: unknown } = () => ({ ok: true, status: 200, result: { id: 'prep-1' } })) {
  const log: BotLog = [];
  const bot = async (method: string, body: object) => { log.push({ method, body }); return reply(method, body); };
  return { log, bot };
}

function mk(env: Env, bot = fakeBot().bot) {
  const call = async (path: string, body: Record<string, unknown>, nowMs: number, who: Who | number = 10) => {
    const w = typeof who === 'number' ? { uid: who } : who;
    const req = new Request(`https://api.example.dev${path}`, {
      method: 'POST', headers: { 'Content-Type': 'text/plain', Origin: ORIGIN },
      body: JSON.stringify({ initData: await initData(w, nowMs), ...body }),
    });
    const pending: Promise<unknown>[] = [];
    const res = await handle(req, env, { now: () => nowMs, bot, defer: p => { pending.push(p); } });
    await Promise.all(pending);
    return { status: res.status, data: await res.json() as any };
  };
  const playDaily = async (who: Who | number = 10, now = T0, rngSeed = 9, skill = 0.7) => {
    const s = await call('/api/start', { mode: 'daily' }, now, who);
    assert.equal(s.status, 200, JSON.stringify(s.data));
    const taps = playBot(s.data.seed, { skill, greed: 0.2, panic: 0, rngSeed });
    const r = replay({ seed: s.data.seed, taps });
    assert.ok(r.ok);
    const end = now + (r.result.ticks / 60) * 1000 + 800;
    const f = await call('/api/finish', { token: s.data.token, taps, claim: { score: r.result.score, planet: r.result.planet, checksum: r.result.checksum } }, end, who);
    assert.equal(f.status, 200, JSON.stringify(f.data));
    return { f, r, end };
  };
  return { call, playDaily };
}

const rows = (env: ReturnType<typeof makeEnv>, sql: string, ...a: unknown[]) => env.DB.raw.prepare(sql).all(...(a as never[])) as any[];

// ---- Task 1 -------------------------------------------------------------------

test('borrar datos saca al jugador de amigos y grupos', async () => {
  const env = makeEnv(), { call } = mk(env);
  await call('/api/session', {}, T0, 10);
  await call('/api/session', {}, T0, 11);
  env.DB.raw.exec(`INSERT INTO friends (user_id, friend_id, since) VALUES (10, 11, 1), (11, 10, 1);
    INSERT INTO group_members (chat_instance, user_id, joined_at) VALUES ('chatA', 10, 1), ('chatA', 11, 1);`);
  const d = await call('/api/me/delete', {}, T0, 10);
  assert.equal(d.status, 200);
  assert.equal(rows(env, `SELECT * FROM friends WHERE user_id = 10`).length, 0);
  assert.equal(rows(env, `SELECT * FROM friends WHERE friend_id = 10`).length, 0);
  assert.equal(rows(env, `SELECT * FROM group_members WHERE user_id = 10`).length, 0);
  assert.equal(rows(env, `SELECT * FROM group_members WHERE user_id = 11`).length, 1);
});

// ---- Task 2 -------------------------------------------------------------------

test('abrir la tarjeta de otro deja a los dos como amigos', async () => {
  const env = makeEnv(), { call } = mk(env);
  const a = await call('/api/session', {}, T0, { uid: 10, first: 'Nacho', last: 'Rud' });
  assert.match(a.data.refCode, /^[a-z0-9]{10}$/);
  assert.equal(a.data.challenger, null);
  const b = await call('/api/session', {}, T0, { uid: 11, startParam: 'c_' + a.data.refCode });
  assert.equal(b.status, 200);
  assert.deepEqual(rows(env, `SELECT user_id, friend_id FROM friends ORDER BY user_id`).map(r => [r.user_id, r.friend_id]), [[10, 11], [11, 10]]);
  assert.equal(b.data.challenger.name, 'Nacho R.');
  assert.equal(b.data.challenger.planet, 0);
});

test('abrir tu propia tarjeta no te hace amigo de vos mismo', async () => {
  const env = makeEnv(), { call } = mk(env);
  const a = await call('/api/session', {}, T0, 10);
  const again = await call('/api/session', {}, T0, { uid: 10, startParam: 'c_' + a.data.refCode });
  assert.equal(again.status, 200);
  assert.equal(again.data.challenger, null);
  assert.equal(rows(env, `SELECT * FROM friends`).length, 0);
});

test('abrir dos veces la misma tarjeta no duplica', async () => {
  const env = makeEnv(), { call } = mk(env);
  const a = await call('/api/session', {}, T0, 10);
  await call('/api/session', {}, T0, { uid: 11, startParam: 'c_' + a.data.refCode });
  await call('/api/session', {}, T0 + 1000, { uid: 11, startParam: 'c_' + a.data.refCode });
  const b = await call('/api/session', {}, T0, 11);
  await call('/api/session', {}, T0, { uid: 10, startParam: 'c_' + b.data.refCode });
  assert.equal(rows(env, `SELECT * FROM friends`).length, 2);
});

test('abrir desde un grupo anota al jugador en ese grupo', async () => {
  const env = makeEnv(), { call } = mk(env);
  await call('/api/session', {}, T0, { uid: 10, chatType: 'group', chatInstance: '-555' });
  await call('/api/session', {}, T0, { uid: 11, chatType: 'supergroup', chatInstance: '-555' });
  await call('/api/session', {}, T0, { uid: 12, chatType: 'private', chatInstance: '-777' });
  assert.deepEqual(rows(env, `SELECT chat_instance, user_id FROM group_members ORDER BY user_id`).map(r => [r.chat_instance, r.user_id]), [['-555', 10], ['-555', 11]]);
});

test('allows_write_to_pm guarda el permiso del bot', async () => {
  const env = makeEnv(), { call } = mk(env);
  const a = await call('/api/session', {}, T0, { uid: 10, write: true });
  assert.equal(a.data.canWrite, true);
  assert.equal(a.data.alertsOn, true);
  assert.equal(rows(env, `SELECT can_write FROM users WHERE id = 10`)[0].can_write, 1);
  const b = await call('/api/session', {}, T0, 10);
  assert.equal(b.data.canWrite, true, 'abrir sin el campo no baja el permiso');
});

test('código inválido se ignora', async () => {
  const env = makeEnv(), { call } = mk(env);
  const a = await call('/api/session', {}, T0, { uid: 10, startParam: 'c_zzzzzzzzzz' });
  assert.equal(a.status, 200);
  assert.equal(a.data.challenger, null);
  assert.equal(rows(env, `SELECT * FROM friends`).length, 0);
});

// ---- Task 3 -------------------------------------------------------------------

const D0 = '2026-11-01';
function seed(env: ReturnType<typeof makeEnv>, uid: number, name: string, planet: number, score: number, at = 1, day = D0) {
  env.DB.raw.prepare(`INSERT OR IGNORE INTO users (id, name, created_at, last_seen, can_write) VALUES (?1, ?2, 1, 1, 1)`).run(uid, name);
  env.DB.raw.prepare(`INSERT OR REPLACE INTO daily_best (day, user_id, planet, score, label, run_id, at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)`)
    .run(day, uid, planet, score, String(planet), `r${uid}${day}`, at);
}
function befriend(env: ReturnType<typeof makeEnv>, a: number, b: number) {
  env.DB.raw.prepare(`INSERT OR IGNORE INTO friends (user_id, friend_id, since) VALUES (?1, ?2, 1), (?2, ?1, 1)`).run(a, b);
}
function group(env: ReturnType<typeof makeEnv>, chat: string, ...uids: number[]) {
  for (const u of uids) env.DB.raw.prepare(`INSERT OR IGNORE INTO group_members (chat_instance, user_id, joined_at) VALUES (?1, ?2, 1)`).run(chat, u);
}

test('Friends muestra a vos y a tus amigos con puntaje hoy, en orden de ranking', async () => {
  const env = makeEnv(), { call } = mk(env);
  seed(env, 10, 'Me', 12, 900); seed(env, 11, 'Friend', 15, 100); seed(env, 12, 'Mate', 12, 950);
  seed(env, 13, 'Stranger', 30, 5000);
  env.DB.raw.prepare(`INSERT INTO users (id, name, created_at, last_seen) VALUES (14, 'Idle', 1, 1)`).run();
  befriend(env, 10, 11); befriend(env, 10, 14); group(env, '-1', 10, 12);
  const r = await call('/api/boards', {}, T0, 10);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.deepEqual(r.data.boards.friends.map((x: any) => [x.name, x.planet, x.me]), [['Friend', 15, false], ['Mate', 12, false], ['Me', 12, true]]);
  assert.equal(r.data.boards.friendRank, 3);
  assert.equal(r.data.boards.world[0].name, 'Stranger');
  const s = await call('/api/session', {}, T0, 10);
  assert.equal(s.data.boards.friends.length, 3);
});

test('abrir desde un grupo trae el ranking de ese grupo solo', async () => {
  const env = makeEnv(), { call } = mk(env);
  seed(env, 10, 'Me', 12, 900); seed(env, 11, 'Buddy', 15, 100); seed(env, 12, 'Other', 20, 100); seed(env, 13, 'Friend', 30, 100);
  group(env, '-1', 10, 11); group(env, '-2', 10, 12); befriend(env, 10, 13);
  const who = { uid: 10, chatType: 'supergroup', chatInstance: '-1' };
  const r = await call('/api/boards', {}, T0, who);
  assert.deepEqual(r.data.boards.group.map((x: any) => [x.name, x.me]), [['Buddy', false], ['Me', true]]);
  assert.equal(r.data.boards.friends.length, 4);
  const s = await call('/api/session', {}, T0, who);
  assert.deepEqual(s.data.boards.group.map((x: any) => x.name), ['Buddy', 'P10']);
});

test('sin grupo (chat privado) el ranking de grupo es null', async () => {
  const env = makeEnv(), { call } = mk(env);
  seed(env, 10, 'Me', 12, 900); group(env, '-1', 10);
  const r = await call('/api/boards', {}, T0, { uid: 10, chatType: 'private', chatInstance: '-1' });
  assert.equal(r.data.boards.group, null);
  const n = await call('/api/boards', {}, T0, 10);
  assert.equal(n.data.boards.group, null);
});

test('terminar el Daily desde un grupo devuelve el ranking del grupo', async () => {
  const env = makeEnv(), { playDaily } = mk(env);
  seed(env, 11, 'Buddy', 999, 100); group(env, '-1', 11);
  const { f } = await playDaily({ uid: 10, chatType: 'group', chatInstance: '-1' });
  assert.deepEqual(f.data.boards.group.map((x: any) => [x.name, x.me]), [['Buddy', false], ['P10', true]]);
});

test('World trae hasta 50', async () => {
  const env = makeEnv(), { call } = mk(env);
  for (let i = 0; i < 55; i++) seed(env, 100 + i, `P${i}`, i, i * 10);
  const r = await call('/api/boards', {}, T0, 10);
  assert.equal(r.data.boards.world.length, 50);
  assert.equal(r.data.boards.world[0].name, 'P54');
  assert.equal(r.data.boards.friendRank, null);
  assert.deepEqual(r.data.boards.friends, []);
});

test('puntajes de ayer no cuentan', async () => {
  const env = makeEnv(), { call } = mk(env);
  seed(env, 11, 'Old', 40, 9000, 1, '2026-10-31'); befriend(env, 10, 11);
  const r = await call('/api/boards', {}, T0, 10);
  assert.deepEqual(r.data.boards.world, []);
  assert.deepEqual(r.data.boards.friends, []);
});

test('terminar el Daily devuelve los rankings', async () => {
  const env = makeEnv(), { playDaily } = mk(env);
  const { f } = await playDaily(10);
  assert.equal(f.data.boards.friends.length, 1);
  assert.equal(f.data.boards.friends[0].me, true);
  assert.equal(f.data.boards.friendRank, 1);
});

// ---- Task 4 -------------------------------------------------------------------

import { dailySeed } from '../src/server/token.ts';

/** Resultado que va a sacar playDaily(…, T0, rngSeed) sin jugarlo. */
async function expected(rngSeed = 9) {
  const seedN = await dailySeed(D0, 'daily-secret-test');
  const r = replay({ seed: seedN, taps: playBot(seedN, { skill: 0.7, greed: 0.2, panic: 0, rngSeed }) });
  assert.ok(r.ok && r.result.planet >= 3, 'la partida de prueba tiene que llegar al menos al planeta 3');
  return r.result;
}
const sends = (log: BotLog) => log.filter(c => c.method === 'sendMessage');
const NACHO: Who = { uid: 10, first: 'Nacho', last: 'Rud' };

test('pasar a un amigo le manda el aviso con el texto exacto', async () => {
  const env = makeEnv(), fb = fakeBot(), { playDaily } = mk(env, fb.bot);
  const e = await expected();
  seed(env, 11, 'Juan B.', e.planet - 1, e.score, 1); befriend(env, 10, 11);
  await playDaily(NACHO);
  const s = sends(fb.log);
  assert.equal(s.length, 1);
  assert.equal(s[0]!.body.chat_id, 11);
  assert.equal(s[0]!.body.text, `Nacho R. just beat you in today's Orbit Hop: planet ${e.label} vs your ${e.planet - 1}. Take it back!`);
  assert.deepEqual(s[0]!.body.reply_markup, { inline_keyboard: [[{ text: '▶ Play', url: 'https://t.me/ronda32games_bot/orbithop' }]] });
});

test('no avisa si el amigo no jugó hoy, lo apagó, no dio permiso o es del ranking mundial', async () => {
  const env = makeEnv(), fb = fakeBot(), { playDaily } = mk(env, fb.bot);
  const e = await expected();
  env.DB.raw.prepare(`INSERT INTO users (id, name, created_at, last_seen, can_write) VALUES (11, 'Idle', 1, 1, 1)`).run();
  seed(env, 12, 'Off', e.planet - 1, 0); seed(env, 13, 'NoPerm', e.planet - 1, 0); seed(env, 14, 'Stranger', e.planet - 1, 0);
  env.DB.raw.exec(`UPDATE users SET alerts_on = 0 WHERE id = 12; UPDATE users SET can_write = 0 WHERE id = 13;`);
  befriend(env, 10, 11); befriend(env, 10, 12); group(env, '-9', 10, 13);
  await playDaily(NACHO);
  assert.equal(sends(fb.log).length, 0);
});

test('empatar no es pasar', async () => {
  const env = makeEnv(), fb = fakeBot(), { playDaily } = mk(env, fb.bot);
  const e = await expected();
  seed(env, 11, 'Twin', e.planet, e.score); befriend(env, 10, 11);
  await playDaily(NACHO);
  assert.equal(sends(fb.log).length, 0);
});

test('si ya lo había pasado antes, no vuelve a avisar', async () => {
  const env = makeEnv(), fb = fakeBot(), { playDaily } = mk(env, fb.bot);
  const e = await expected();
  seed(env, 10, 'Nacho R.', e.planet - 1, 0); seed(env, 11, 'Behind', e.planet - 2, 0); befriend(env, 10, 11);
  const { f } = await playDaily(NACHO);
  assert.equal(f.data.improved, true);
  assert.equal(sends(fb.log).length, 0);
});

test('cada vez que lo pasan avisa', async () => {
  const env = makeEnv(), fb = fakeBot(), { playDaily } = mk(env, fb.bot);
  const e = await expected();
  // El 11 había retomado la punta sobre el mejor anterior del 10; el 10 lo vuelve a pasar.
  seed(env, 10, 'Nacho R.', e.planet - 3, 0); seed(env, 11, 'Back', e.planet - 1, 0); befriend(env, 10, 11);
  await playDaily(NACHO);
  assert.equal(sends(fb.log).length, 1);
});

test('403 apaga el permiso', async () => {
  const env = makeEnv(), fb = fakeBot(m => m === 'sendMessage' ? { ok: false, status: 403 } : { ok: true, status: 200 }), { playDaily } = mk(env, fb.bot);
  const e = await expected();
  seed(env, 11, 'Blocked', e.planet - 1, 0); befriend(env, 10, 11);
  await playDaily(NACHO);
  assert.equal(sends(fb.log).length, 1);
  assert.equal(rows(env, `SELECT can_write FROM users WHERE id = 11`)[0].can_write, 0);
});

test('como máximo 40 avisos por partida', async () => {
  const env = makeEnv(), fb = fakeBot(), { playDaily } = mk(env, fb.bot);
  const e = await expected();
  for (let i = 0; i < 25; i++) { seed(env, 200 + i, `G${i}`, e.planet - 1, 1000 - i); group(env, '-7', 10, 200 + i); }
  for (let i = 0; i < 20; i++) { seed(env, 300 + i, `F${i}`, e.planet - 2, 1000 - i); befriend(env, 10, 300 + i); }
  await playDaily(NACHO);
  const ids = sends(fb.log).map(c => c.body.chat_id);
  assert.equal(ids.length, 40);
  assert.deepEqual(ids.slice(0, 20), Array.from({ length: 20 }, (_, i) => 300 + i), 'primero los amigos por tarjeta, en orden de ranking');
  assert.deepEqual(ids.slice(20), Array.from({ length: 20 }, (_, i) => 200 + i), 'después los del grupo, en orden de ranking');
});

test('POST /api/alerts cambia alerts_on y can_write', async () => {
  const env = makeEnv(), { call } = mk(env);
  await call('/api/session', {}, T0, 10);
  const off = await call('/api/alerts', { on: false }, T0, 10);
  assert.deepEqual([off.status, off.data.alertsOn, off.data.canWrite], [200, false, false]);
  const w = await call('/api/alerts', { canWrite: true }, T0, 10);
  assert.deepEqual([w.data.alertsOn, w.data.canWrite], [false, true]);
  assert.deepEqual({ ...rows(env, `SELECT alerts_on, can_write FROM users WHERE id = 10`)[0] }, { alerts_on: 0, can_write: 1 });
  const bad = await call('/api/alerts', { on: 'yes' }, T0, 10);
  assert.equal(bad.status, 400);
});

// ---- Task 5 -------------------------------------------------------------------

test('arma la tarjeta con foto, texto y botón Play con el código del que desafía', async () => {
  const env = makeEnv(), fb = fakeBot(), { call, playDaily } = mk(env, fb.bot);
  const { r, end } = await playDaily(NACHO);
  const code = (await call('/api/session', {}, end, NACHO)).data.refCode;
  const res = await call('/api/share', {}, end, NACHO);
  assert.deepEqual([res.status, res.data], [200, { ok: true, id: 'prep-1' }]);
  const c = fb.log.filter(x => x.method === 'savePreparedInlineMessage');
  assert.equal(c.length, 1);
  const b = c[0]!.body;
  assert.equal(b.user_id, 10);
  assert.equal(b.allow_user_chats, true);
  assert.equal(b.allow_group_chats, true);
  assert.notEqual(b.allow_channel_chats, true, 'en canales cualquiera que toque quedaría amigo de quien la puso');
  assert.equal(b.result.type, 'photo');
  assert.equal(b.result.photo_url, 'https://ronda-32-games.github.io/orbit-hop/share-card.jpg');
  assert.equal(b.result.thumbnail_url, 'https://ronda-32-games.github.io/orbit-hop/share-card.jpg');
  assert.equal(b.result.caption, `Nacho R. reached planet ${r.result.label} in today's Orbit Hop. Can you beat it?`);
  assert.deepEqual(b.result.reply_markup, { inline_keyboard: [[{ text: '▶ Play', url: `https://t.me/ronda32games_bot/orbithop?startapp=c_${code}` }]] });
  assert.ok(b.result.id.length > 0 && b.result.id.length <= 64);
});

test('sin Daily hoy no hay tarjeta', async () => {
  const env = makeEnv(), fb = fakeBot(), { call } = mk(env, fb.bot);
  await call('/api/session', {}, T0, 10);
  const res = await call('/api/share', {}, T0, 10);
  assert.deepEqual([res.status, res.data.reason], [409, 'no_daily']);
  assert.equal(fb.log.length, 0);
});

test('si Telegram falla responde 502', async () => {
  const env = makeEnv(), fb = fakeBot(() => ({ ok: false, status: 400 })), { call, playDaily } = mk(env, fb.bot);
  const { end } = await playDaily(10);
  const res = await call('/api/share', {}, end, 10);
  assert.deepEqual([res.status, res.data.reason], [502, 'bot']);
});

// ---- Revisión final -------------------------------------------------------------

test('un nombre con link no llega al aviso: dice A friend', async () => {
  const env = makeEnv(), fb = fakeBot(), { playDaily } = mk(env, fb.bot);
  const e = await expected();
  seed(env, 11, 'Juan B.', e.planet - 1, 0); befriend(env, 10, 11);
  await playDaily({ uid: 10, first: 't.me/scam_bot' });
  const s = sends(fb.log);
  assert.equal(s.length, 1);
  assert.ok(s[0]!.body.text.startsWith('A friend just beat you'), s[0]!.body.text);
});

test('pedir la tarjeta dos veces el mismo día reusa la preparada', async () => {
  const env = makeEnv();
  const fb = fakeBot(() => ({ ok: true, status: 200, result: { id: 'prep-1', expiration_date: Math.floor(T0 / 1000) + 86400 } }));
  const { call, playDaily } = mk(env, fb.bot);
  const { end } = await playDaily(10);
  const a = await call('/api/share', {}, end, 10);
  const b = await call('/api/share', {}, end + 60000, 10);
  assert.deepEqual([a.data.id, b.data.id], ['prep-1', 'prep-1']);
  assert.equal(fb.log.filter(x => x.method === 'savePreparedInlineMessage').length, 1);
});
