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
