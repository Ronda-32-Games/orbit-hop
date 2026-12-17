# Desafío del Daily — plan de construcción

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Desafiar amigos sobre el Daily con una tarjeta de Telegram, tabla Friends/World y aviso del bot "te pasaron".

**Architecture:** El Worker suma amistades, grupos y avisos en D1 y llama a la Bot API (`savePreparedInlineMessage`, `sendMessage`) con una función inyectable para poder probarla. El juego suma la pantalla de rankings, el botón de desafío (con `shareMessage` y link de respaldo) y el interruptor de avisos. La lógica que no depende del navegador vive en módulos puros con pruebas.

**Tech Stack:** TypeScript, esbuild, Cloudflare Workers + D1, `node:test` con el D1 falso de `test/d1.ts`, Telegram Mini Apps (Bot API 8.0+).

**Spec:** `docs/superpowers/specs/2026-12-17-daily-challenge-design.md`

## Global Constraints

- Link directo del juego: `https://t.me/ronda32games_bot/orbithop`. Juego en Pages: `https://ronda-32-games.github.io/orbit-hop/`.
- Textos para el jugador en inglés, exactos:
  - Tarjeta: `{name} reached planet {label} in today's Orbit Hop. Can you beat it?` + botón `▶ Play`.
  - Aviso: `{name} just beat you in today's Orbit Hop: planet {theirLabel} vs your {yourLabel}. Take it back!` + botón `▶ Play`.
  - Cartel en el menú: `{name} challenged you: planet {label}`.
  - Sin amigos: `No friends yet. Challenge someone!`
  - Botones: `Challenge friends`, `Share to story`; pestañas `Friends`, `World`; links `Sound: on|off`, `Alerts: on|off`, `Privacy`.
- `start_param` del desafío: `c_<code>`, con `code` de 10 caracteres `[a-z0-9]` que no es el ID de Telegram. Convive con `test`, `seed32`, `round5`, `selftest`, `tutorial`.
- Tope de avisos: `MAX_ALERTS_PER_FINISH = 40`. 403 de Telegram → `can_write = 0`. 429 → no se reintenta.
- Solo cuentan puntajes de `daily_best` del día UTC. World = 50 primeros.
- Orden del ranking: planeta, luego puntaje, luego quién llegó antes (`compareResults` + `at`).
- Privacidad (DEC-064): amistades y grupos se borran con el jugador (borrado a pedido y purga de 12 meses sin entrar).
- Costo cero; sin webhook del bot.

## Review Focus

1. Un jugador abre su propia tarjeta → no queda amigo de sí mismo (prueba en Task 2).
2. Abrir la misma tarjeta dos veces o desde los dos lados → una sola amistad, sin duplicados (Task 2).
3. Empate exacto de planeta y puntaje con un amigo → no se avisa "te pasaron" (Task 4).
4. Telegram sin `shareMessage` (versión vieja) o que falla → cae al link `t.me/share/url` sin error visible (Task 6).
5. Jugador borra sus datos → desaparece de las tablas Friends de sus amigos y de los grupos (Task 1).

---

### Task 1: Esquema de amigos, grupos y avisos

**Files:**
- Create: `migrations/0003_challenge.sql`
- Modify: `src/server/worker.ts` (`deleteMe`)
- Test: `test/challenge.test.ts`

**Interfaces:**
- Produces: tablas `friends (user_id INTEGER, friend_id INTEGER, since INTEGER, PRIMARY KEY (user_id, friend_id)) WITHOUT ROWID` (una fila por sentido), `group_members (chat_instance TEXT, user_id INTEGER, joined_at INTEGER, PRIMARY KEY (chat_instance, user_id)) WITHOUT ROWID` con índice por `user_id`; columnas en `users`: `ref_code TEXT` (índice único), `alerts_on INTEGER NOT NULL DEFAULT 1`, `can_write INTEGER NOT NULL DEFAULT 0`.

- [ ] **Step 1: Prueba que falla** — `test('borrar datos saca al jugador de amigos y grupos')`: insertar con `env.DB.raw` dos usuarios, `friends` en los dos sentidos y `group_members` de ambos en `'chatA'`; llamar `/api/me/delete` como el usuario 10; afirmar 0 filas con `10` en `friends.user_id`, 0 con `10` en `friends.friend_id`, 0 en `group_members` para 10, y que la fila del 11 en `group_members` sigue.
- [ ] **Step 2: Correr** `node --import tsx --test test/challenge.test.ts` → FAIL (tabla `friends` no existe).
- [ ] **Step 3: Migración y `deleteMe`** — sumar `'friends'` y `'group_members'` a `USER_TABLES` y un `DELETE FROM friends WHERE friend_id = ?1` en el mismo batch.
- [ ] **Step 4: Correr** la prueba y `npm test` → PASS.
- [ ] **Step 5: Commit** `feat(server): tablas de amigos, grupos y avisos`.

### Task 2: Vincular amigos y grupos al abrir

**Files:**
- Modify: `src/server/telegram.ts` (`TgUser.allows_write_to_pm?: boolean`; `verifyInitData` devuelve también `chatType?: string`, `chatInstance?: string`)
- Modify: `src/server/worker.ts` (`session`, `upsertUser`, `route`)
- Test: `test/challenge.test.ts`

**Interfaces:**
- Produces: `refCode(secret: string, uid: number): Promise<string>` en `src/server/token.ts` (HMAC-SHA256 con `TOKEN_SECRET`, base36, 10 caracteres); `session` responde además `{ refCode: string, alertsOn: boolean, canWrite: boolean, challenger: { name: string, planet: number, label: string | null } | null }`.

- [ ] **Step 1: Pruebas que fallan:**
  - `'abrir la tarjeta de otro deja a los dos como amigos'`: sesión del 10 → `refCode`; sesión del 11 con `start_param: 'c_' + refCode` en initData → `friends` tiene (10,11) y (11,10); `data.challenger.name === 'Nacho R.'`.
  - `'abrir tu propia tarjeta no te hace amigo de vos mismo'` → 0 filas.
  - `'abrir dos veces la misma tarjeta no duplica'` → 2 filas en total.
  - `'abrir desde un grupo anota al jugador en ese grupo'`: initData con `chat_type: 'group'`, `chat_instance: '-555'` → fila en `group_members`; con `chat_type: 'private'` no hay fila.
  - `'allows_write_to_pm guarda el permiso del bot'` → `users.can_write === 1` y `data.canWrite === true`.
  - `'código inválido se ignora'` (`c_zzzzzzzzzz`) → 200 y sin amistades.
- [ ] **Step 2: Correr** → FAIL.
- [ ] **Step 3: Implementar** — `upsertUser` guarda `ref_code` (si falta) y `can_write` cuando `allows_write_to_pm` es `true` (nunca lo baja a 0 por initData); `session` busca el código en `users.ref_code`, inserta amistad con `INSERT OR IGNORE` en los dos sentidos y grupo con `INSERT OR IGNORE`; `challenger` = nombre y mejor Daily de hoy del que desafió (o planeta 0 si no tiene).
- [ ] **Step 4: Correr** → PASS, y `npm test` completo.
- [ ] **Step 5: Commit** `feat(server): amigos por tarjeta y grupos por chat_instance`.

### Task 3: Rankings Friends y World

**Files:**
- Create: `src/server/boards.ts`
- Modify: `src/server/worker.ts` (`session`, `finishDaily`, ruta `POST /api/boards`)
- Test: `test/challenge.test.ts`

**Interfaces:**
- Produces: `interface BoardRow { name: string; planet: number; label: string | null; score: number; me: boolean }`; `boards(env: Env, uid: number, day: string): Promise<{ friends: BoardRow[]; world: BoardRow[]; friendRank: number | null }>`; `circle(env, uid): Promise<number[]>` = amigos ∪ compañeros de algún grupo (sin el propio). `session`, `/api/finish` y `/api/boards` devuelven `boards`.

- [ ] **Step 1: Pruebas que fallan:**
  - `'Friends muestra a vos y a tus amigos con puntaje hoy, en orden de ranking'` (usar `playDaily` con distintos `rngSeed`): un amigo, un compañero de grupo y un desconocido; Friends tiene 3 filas, sin el desconocido, `me` en la tuya, `friendRank` correcto.
  - `'World trae hasta 50'`: 55 jugadores insertados en `daily_best` → 50 filas, la primera es la mejor.
  - `'puntajes de ayer no cuentan'`.
- [ ] **Step 2: Correr** → FAIL.
- [ ] **Step 3: Implementar** con el mismo `ORDER BY planet DESC, score DESC, at` que `dailyState`.
- [ ] **Step 4: Correr** → PASS.
- [ ] **Step 5: Commit** `feat(server): rankings Friends y World del Daily`.

### Task 4: Aviso "te pasaron"

**Files:**
- Create: `src/server/bot.ts`
- Modify: `src/server/worker.ts` (`Deps`, `finishDaily`, `export default`, ruta `POST /api/alerts`)
- Test: `test/challenge.test.ts`

**Interfaces:**
- Produces: `type BotCall = (method: string, body: object) => Promise<{ ok: boolean; status: number; result?: unknown }>`; `botCall(token: string): BotCall` (fetch a `https://api.telegram.org/bot<token>/<method>`); `Deps` suma `bot?: BotCall` y `defer?: (p: Promise<unknown>) => void` (en producción `ctx.waitUntil`; en pruebas se espera la promesa); `alertRecipients(env, uid, day, prev: {planet, score} | null, now: {planet, score}): Promise<{ id: number; planet: number; label: string | null }[]>`; `POST /api/alerts` con `{ on?: boolean, canWrite?: boolean }` responde `{ ok, alertsOn, canWrite }`. `MAX_ALERTS_PER_FINISH = 40`.

- [ ] **Step 1: Pruebas que fallan** (bot falso que guarda las llamadas):
  - `'pasar a un amigo le manda el aviso con el texto exacto'`: amigo 11 con permiso juega primero y queda adelante; el 10 lo supera → una llamada `sendMessage` a `chat_id 11` con el texto de Global Constraints y un botón `url` al link directo.
  - `'no avisa si el amigo no jugó hoy, lo apagó, no dio permiso o es del ranking mundial'` → 0 llamadas en cada caso.
  - `'empatar no es pasar'`: mismo planeta y puntaje → 0 llamadas.
  - `'si ya lo había pasado antes, no vuelve a avisar'`: el 10 mejora otra vez → 0 llamadas nuevas.
  - `'cada vez que lo pasan avisa'`: el 11 retoma la punta y el 10 lo pasa de nuevo → otra llamada.
  - `'403 apaga el permiso'`: bot responde 403 → `users.can_write = 0`.
  - `'como máximo 40 avisos por partida'`: 45 amigos superados → 40 llamadas, primero los amigos por tarjeta y después los del grupo.
  - `'POST /api/alerts cambia alerts_on y can_write'`.
- [ ] **Step 2: Correr** → FAIL.
- [ ] **Step 3: Implementar** — en `finishDaily`, solo si `improved`, calcular destinatarios con el `prev` leído antes del batch y mandar con `deps.defer`; nunca reintentar 429.
- [ ] **Step 4: Correr** → PASS.
- [ ] **Step 5: Commit** `feat(server): aviso del bot cuando un amigo te pasa`.

### Task 5: Tarjeta preparada

**Files:**
- Modify: `src/server/worker.ts` (ruta `POST /api/share`)
- Test: `test/challenge.test.ts`

**Interfaces:**
- Consumes: `BotCall`, `refCode`.
- Produces: `POST /api/share` → `{ ok: true, id: string }` (id de `savePreparedInlineMessage`) o `409 no_daily` si el jugador no tiene Daily hoy, `502 bot` si Telegram falla.

- [ ] **Step 1: Pruebas que fallan:**
  - `'arma la tarjeta con foto, texto y botón Play con el código del que desafía'`: después de `playDaily`, `/api/share` → una llamada `savePreparedInlineMessage` con `user_id: 10`, `allow_user_chats: true`, `allow_group_chats: true`, `result.type: 'photo'`, `photo_url` y `thumbnail_url` = `…/orbit-hop/share-card.jpg`, `caption` exacta, botón `url` = link directo + `?startapp=c_<refCode>`; respuesta `{ ok: true, id }`.
  - `'sin Daily hoy no hay tarjeta'` → 409.
  - `'si Telegram falla responde 502'`.
- [ ] **Step 2: Correr** → FAIL.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Correr** → PASS.
- [ ] **Step 5: Commit** `feat(server): tarjeta del desafío con savePreparedInlineMessage`.

### Task 6: Juego — desafiar, rankings y avisos

**Files:**
- Create: `src/client/challenge.ts` (puro)
- Create: `test/challenge-client.test.ts`
- Modify: `src/client/api.ts`, `src/client/track.ts`, `src/client/main.ts`, `src/client/index.html`, `src/client/env.ts` (tipos `shareMessage`, `shareToStory`, `requestWriteAccess`, `openTelegramLink`, `isVersionAtLeast`, `initDataUnsafe.user.allows_write_to_pm`)

**Interfaces:**
- Consumes: respuestas de Tasks 2–5.
- Produces: `parseChallenge(startParam: string): string | null` (código o null); `fallbackShareUrl(link: string, text: string): string` (`https://t.me/share/url?url=…&text=…` codificado); `cardText(name, label)`, `bannerText(name, label)` con los textos de Global Constraints; `boardLines(rows: BoardRow[]): string[]` (`'1. You ........ 21'`, nombre propio como `You`).

- [ ] **Step 1: Pruebas que fallan** de las cinco funciones puras (incluye `parseChallenge('test_seed32') === null`, `parseChallenge('c_ab12cd34ef') === 'ab12cd34ef'`).
- [ ] **Step 2: Correr** → FAIL.
- [ ] **Step 3: Implementar `challenge.ts`.**
- [ ] **Step 4: Cablear la interfaz** (Spec, sección Pantallas):
  - Resultado del Daily: `Challenge friends` llama `/api/share` y `shareMessage(id)`; si no existe `shareMessage`, la llamada falla o `isVersionAtLeast('8.0')` es falso, `openTelegramLink(fallbackShareUrl(...))`.
  - `Share to story` con `shareToStory('…/orbit-hop/share-story.jpg', { text, widget_link: { url, name: 'Play' } })`, oculto si no existe.
  - Tabla con pestañas Friends/World en el resultado y en el menú; sin amigos, el texto de Global Constraints.
  - Cartel del que desafió en el menú y botón Daily resaltado; nunca arranca el Daily solo.
  - Link `Alerts: on|off` → `/api/alerts`.
  - Pedir `requestWriteAccess` una sola vez (guardado en `storage`) al tocar `Challenge friends` o al terminar un Daily con amigos, si `canWrite` es falso; si acepta, `/api/alerts { canWrite: true }`.
- [ ] **Step 5: Correr** `npm test`, `npm run typecheck`, `npm run build` → PASS. Probar en el navegador con initData simulado (`#tgWebAppData=…`): aparecen los botones y la tabla, y el respaldo abre `t.me/share/url`.
- [ ] **Step 6: Commit** `feat(client): desafiar amigos, rankings y avisos`.

### Task 7: Imágenes, privacidad y documentación

**Files:**
- Add: `src/client/pages/share-card.jpg` (640 × 360, la portada de BotFather que guarda Ignacio), `src/client/pages/share-story.jpg` (1080 × 1920, armada a partir de la portada)
- Modify: `tools/build.mjs` (copiar los `.jpg` de `pages/` a `dist/`), `src/client/pages/privacy.html`, `README.md`

- [ ] **Step 1:** Si `share-card.jpg` no está, frenar y pedírselo a Ignacio (o armar una con el arte del juego si él lo prefiere).
- [ ] **Step 2:** `npm run build` → `dist/share-card.jpg` y `dist/share-story.jpg` existen.
- [ ] **Step 3: Privacidad:** qué ven los amigos y el ranking (nombre e inicial del apellido, planeta y puntaje del día), que abrir desde un grupo te suma a la tabla de ese grupo, y que el bot avisa cuando te pasan, con `Alerts: off` para apagarlo.
- [ ] **Step 4: README:** rutas nuevas en la tabla del servidor y una sección corta "Desafío".
- [ ] **Step 5: Commit** `docs: privacidad y README del desafío; imágenes de la tarjeta`.

### Task 8: Publicar

- [ ] **Step 1:** `npx wrangler@4 d1 migrations apply orbit-hop --remote` (con el id real en `wrangler.toml` solo durante el comando).
- [ ] **Step 2:** `npx wrangler@4 deploy` y `curl …/api/health` → `ok: true`.
- [ ] **Step 3:** Con el permiso de Ignacio: merge a `main` y push; esperar el workflow en verde.
- [ ] **Step 4:** Prueba real con Ignacio y un segundo teléfono: tarjeta en un chat, el amigo entra, aparece en Friends, el amigo lo pasa y llega el aviso.
