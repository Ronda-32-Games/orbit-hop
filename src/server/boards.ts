/**
 * Rankings del Daily de hoy: Friends (vos, tus amigos por tarjeta y tus compañeros de grupo), World (50 primeros)
 * y Group (solo el grupo desde el que se abrió el juego; null si se abrió fuera de un grupo).
 * Mismo orden que dailyState: planeta, puntaje, quién llegó antes. Solo cuentan puntajes de daily_best.
 */
import type { D1 } from './d1.ts';

export interface BoardRow { name: string; planet: number; label: string | null; score: number; me: boolean }
export interface Boards { friends: BoardRow[]; world: BoardRow[]; group: BoardRow[] | null; friendRank: number | null }

export const WORLD_SIZE = 50;
export const FRIENDS_SIZE = 50;
export const GROUP_SIZE = 50;
const ORDER = `ORDER BY b.planet DESC, b.score DESC, b.at`;

/** Ids del círculo de uid (sin él): amigos por tarjeta ∪ compañeros de algún grupo. ?1 = uid. */
export const CIRCLE_SQL = `SELECT friend_id FROM friends WHERE user_id = ?1
  UNION SELECT g2.user_id FROM group_members g1 JOIN group_members g2 ON g2.chat_instance = g1.chat_instance
  WHERE g1.user_id = ?1 AND g2.user_id != ?1`;

type Raw = { name: string; planet: number; label: string | null; score: number; user_id: number };

/** chat = chat_instance del grupo desde el que se abrió el juego, o null. */
export async function boards(db: D1, uid: number, day: string, chat: string | null = null): Promise<Boards> {
  const row = (r: Raw): BoardRow => ({ name: r.name, planet: r.planet, label: r.label, score: r.score, me: r.user_id === uid });
  const cols = `u.name, b.planet, b.label, b.score, b.user_id FROM daily_best b JOIN users u ON u.id = b.user_id`;
  const circle = `b.day = ?2 AND (b.user_id = ?1 OR b.user_id IN (${CIRCLE_SQL}))`;
  const friends = (await db.prepare(`SELECT ${cols} WHERE ${circle} ${ORDER} LIMIT ${FRIENDS_SIZE}`).bind(uid, day).all<Raw>()).results;
  const world = (await db.prepare(`SELECT ${cols} WHERE b.day = ?1 ${ORDER} LIMIT ${WORLD_SIZE}`).bind(day).all<Raw>()).results;
  const group = chat === null ? null : (await db.prepare(
    `SELECT ${cols} WHERE b.day = ?2 AND (b.user_id = ?1 OR b.user_id IN (SELECT user_id FROM group_members WHERE chat_instance = ?3)) ${ORDER} LIMIT ${GROUP_SIZE}`,
  ).bind(uid, day, chat).all<Raw>()).results.map(row);
  const mine = await db.prepare(`SELECT planet, score, at FROM daily_best WHERE day = ?2 AND user_id = ?1`).bind(uid, day)
    .first<{ planet: number; score: number; at: number }>();
  let friendRank: number | null = null;
  if (mine) {
    const ahead = Number(await db.prepare(
      `SELECT COUNT(*) AS n FROM daily_best b WHERE ${circle} AND b.user_id != ?1
       AND (b.planet > ?3 OR (b.planet = ?3 AND (b.score > ?4 OR (b.score = ?4 AND b.at < ?5))))`,
    ).bind(uid, day, mine.planet, mine.score, mine.at).first('n') ?? 0);
    friendRank = ahead + 1;
  }
  return { friends: friends.map(row), world: world.map(row), group, friendRank };
}
