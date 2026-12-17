-- Desafío del Daily (docs/superpowers/specs/2026-12-17-daily-challenge-design.md).
-- Amigos por tarjeta, compañeros de grupo y permiso de avisos del bot.
-- Son datos del jugador: se borran con él (USER_TABLES y deleteMe en src/server/worker.ts).

-- Una fila por sentido: (A, B) y (B, A).
CREATE TABLE IF NOT EXISTS friends (
  user_id INTEGER NOT NULL,
  friend_id INTEGER NOT NULL,
  since INTEGER NOT NULL,           -- ms
  PRIMARY KEY (user_id, friend_id)
) WITHOUT ROWID;

-- Quien abrió el juego desde un grupo. chat_instance identifica el chat sin decir cuál es.
CREATE TABLE IF NOT EXISTS group_members (
  chat_instance TEXT NOT NULL,
  user_id INTEGER NOT NULL,
  joined_at INTEGER NOT NULL,       -- ms
  PRIMARY KEY (chat_instance, user_id)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS group_members_user ON group_members (user_id);

-- Código del jugador para el link de la tarjeta (no es su ID de Telegram).
ALTER TABLE users ADD COLUMN ref_code TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS users_ref_code ON users (ref_code);
-- 1 = recibe el aviso "te pasaron" (interruptor Alerts del menú).
ALTER TABLE users ADD COLUMN alerts_on INTEGER NOT NULL DEFAULT 1;
-- 1 = el jugador permitió que el bot le escriba (allows_write_to_pm o requestWriteAccess).
ALTER TABLE users ADD COLUMN can_write INTEGER NOT NULL DEFAULT 0;
-- Última tarjeta preparada (savePreparedInlineMessage): se reusa mientras sea el mismo día y planeta y no venza.
ALTER TABLE users ADD COLUMN share_key TEXT;
ALTER TABLE users ADD COLUMN share_id TEXT;
ALTER TABLE users ADD COLUMN share_exp INTEGER;      -- segundos (expiration_date de Telegram)
