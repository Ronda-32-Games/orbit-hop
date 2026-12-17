/**
 * Bot API de Telegram desde el Worker: tarjeta del desafío y aviso "te pasaron".
 * Se inyecta en handle() (Deps.bot) para que las pruebas no llamen a Telegram.
 */
export type BotReply = { ok: boolean; status: number; result?: unknown };
export type BotCall = (method: string, body: object) => Promise<BotReply>;

import type { D1 } from './d1.ts';
import { CIRCLE_SQL } from './boards.ts';

export const GAME_LINK = 'https://t.me/ronda32games_bot/orbithop';
export const MAX_ALERTS_PER_FINISH = 40;
const PLAY_BUTTON = (url: string) => ({ inline_keyboard: [[{ text: '▶ Play', url }]] });

/** Bot API real. Un fallo de red cuenta como status 0. */
export function botCall(token: string): BotCall {
  return async (method, body) => {
    try {
      const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
      const j = await res.json().catch(() => ({})) as { ok?: boolean; result?: unknown };
      return { ok: res.ok && j.ok === true, status: res.status, result: j.result };
    } catch {
      return { ok: false, status: 0 };
    }
  };
}

type Score = { planet: number; score: number };
export interface Recipient { id: number; planet: number; label: string | null }

/**
 * A quién avisar "te pasaron" cuando uid deja su mejor Daily de hoy en `now` (antes `prev`):
 * círculo de uid que ya jugó hoy, con avisos y permiso, que `now` supera estrictamente (empatar no es pasar)
 * y que `prev` no superaba. Primero amigos por tarjeta, después grupo; dentro de cada uno, orden de ranking.
 */
export async function alertRecipients(db: D1, uid: number, day: string, prev: Score | null, now: Score): Promise<Recipient[]> {
  return (await db.prepare(
    `SELECT b.user_id AS id, b.planet, b.label,
       EXISTS (SELECT 1 FROM friends f WHERE f.user_id = ?1 AND f.friend_id = b.user_id) AS card
     FROM daily_best b JOIN users u ON u.id = b.user_id
     WHERE b.day = ?2 AND b.user_id != ?1 AND u.alerts_on = 1 AND u.can_write = 1
       AND b.user_id IN (${CIRCLE_SQL})
       AND (?3 > b.planet OR (?3 = b.planet AND ?4 > b.score))
       AND (?5 IS NULL OR NOT (?5 > b.planet OR (?5 = b.planet AND ?6 > b.score)))
     ORDER BY card DESC, b.planet DESC, b.score DESC, b.at
     LIMIT ${MAX_ALERTS_PER_FINISH}`,
  ).bind(uid, day, now.planet, now.score, prev?.planet ?? null, prev?.score ?? null).all<Recipient & { card: number }>())
    .results.map(r => ({ id: r.id, planet: r.planet, label: r.label }));
}

/** Nombre que el bot puede mostrar: si parece un link o una cuenta, "A friend" (el bot no difunde links ajenos). */
export function safeName(name: string): string {
  return /https?:|t\.me|telegram\.(me|dog)|@|www\.|\.[a-z]{2,}(\/|\s|$)/i.test(name) ? 'A friend' : name;
}

export function alertText(name: string, theirLabel: string, yourLabel: string): string {
  return `${name} just beat you in today's Orbit Hop: planet ${theirLabel} vs your ${yourLabel}. Take it back!`;
}

/** Manda los avisos de a uno. 403 = el jugador bloqueó al bot: se apaga su permiso. 429 = se corta, sin reintentar. */
export async function sendAlerts(db: D1, bot: BotCall, name: string, label: string, to: Recipient[]): Promise<number> {
  let sent = 0;
  for (const r of to) {
    const res = await bot('sendMessage', { chat_id: r.id, text: alertText(safeName(name), label, r.label ?? String(r.planet)), reply_markup: PLAY_BUTTON(GAME_LINK) });
    if (res.ok) sent++;
    else if (res.status === 403) await db.prepare(`UPDATE users SET can_write = 0 WHERE id = ?1`).bind(r.id).run();
    else if (res.status === 429) break;
  }
  return sent;
}

export const PAGES = 'https://ronda-32-games.github.io/orbit-hop/';
export const CARD_IMAGE = `${PAGES}share-card.jpg`;

export function cardCaption(name: string, label: string): string {
  return `${name} reached planet ${label} in today's Orbit Hop. Can you beat it?`;
}

/** Mensaje de la tarjeta para savePreparedInlineMessage: foto, texto y ▶ Play con c_<código>. */
export function cardMessage(uid: number, now: number, name: string, label: string, code: string) {
  return {
    user_id: uid, allow_user_chats: true, allow_group_chats: true,
    result: {
      type: 'photo', id: `c${uid}-${now}`, photo_url: CARD_IMAGE, thumbnail_url: CARD_IMAGE,
      caption: cardCaption(safeName(name), label), reply_markup: PLAY_BUTTON(`${GAME_LINK}?startapp=c_${code}`),
    },
  };
}
