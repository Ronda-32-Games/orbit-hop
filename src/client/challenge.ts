/**
 * Desafío del Daily, parte pura (sin DOM ni Telegram): textos, links y filas de la tabla.
 * Los textos son los del diseño (docs/superpowers/specs/2026-12-17-daily-challenge-design.md).
 */
export const GAME_LINK = 'https://t.me/ronda32games_bot/orbithop';
export const PAGES = 'https://ronda-32-games.github.io/orbit-hop/';
export const STORY_IMAGE = `${PAGES}share-story.jpg`;

export interface BoardRow { name: string; planet: number; label: string | null; score: number; me: boolean }
/** group: ranking del grupo desde el que se abrió el juego; null fuera de un grupo. */
export interface Boards { friends: BoardRow[]; world: BoardRow[]; group?: BoardRow[] | null; friendRank: number | null }

/** Código del que desafía en start_param (c_<10 caracteres a-z0-9>), o null. */
export function parseChallenge(startParam: string): string | null {
  return /^c_([a-z0-9]{10})$/.exec(startParam)?.[1] ?? null;
}

export function gameLink(code?: string): string {
  return code ? `${GAME_LINK}?startapp=c_${code}` : GAME_LINK;
}

export function cardText(name: string, label: string): string {
  return `${name} reached planet ${label} in today's Orbit Hop. Can you beat it?`;
}

export function bannerText(name: string, label: string | null): string {
  return label ? `${name} challenged you: planet ${label}` : `${name} challenged you!`;
}

/** Texto de la historia: lleva el link escrito porque widget_link es solo para Premium. */
export function storyText(label: string): string {
  return `I reached planet ${label} in today's Orbit Hop. Can you beat it? ${GAME_LINK.replace('https://', '')}`;
}

/** Rechaza con 'timeout' si p no termina en ms (para no dejar al jugador esperando). */
export function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((ok, fail) => {
    const t = setTimeout(() => fail(new Error('timeout')), ms);
    p.then(v => { clearTimeout(t); ok(v); }, e => { clearTimeout(t); fail(e); });
  });
}

export function fallbackShareUrl(link: string, text: string): string {
  return `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(text)}`;
}

const LINE = 18, NAME = 9;
/** '1. You ........ 21': posición, nombre (el propio como You), puntos de relleno y planeta. */
export function boardLines(rows: BoardRow[]): string[] {
  return rows.map((r, i) => {
    const left = `${i + 1}. ${(r.me ? 'You' : r.name).slice(0, NAME)} `;
    const right = ` ${r.label ?? r.planet}`;
    return left + '.'.repeat(Math.max(2, LINE - left.length - right.length)) + right;
  });
}
