# Desafío del Daily, ranking de amigos y aviso "te pasaron" — diseño

Fecha: 2026-12-17 · Orbit Hop · Decide: Ignacio. Base: DEC-027 (desafiar es el motor de crecimiento), DEC-042 (premios gratis: highscores y aviso "te pasaron"), DEC-043 (1 vs 1 y desafío a un grupo con tabla del día).

## Para qué

Ignacio quiere empezar a traer gente desde las redes y que el juego se propague solo: cada jugador desafía a sus amigos, los amigos entran, y el aviso "te pasaron" los hace volver todos los días. Su referencia es playus, un minijuego diario jugado en grupos de amigos.

Éxito: un jugador termina su Daily, lo manda a un chat o a un grupo con dos toques, y quien lo recibe entra al mismo Daily con un toque. Cuando alguien lo supera, el bot se lo avisa.

## Metas

1. **El desafío es el Daily del día** (decisión de Ignacio). No hay partidas nuevas: el amigo juega el mismo Daily (misma semilla para todos ese día UTC, 3 intentos, ya validado por el servidor).
2. **Botón "Challenge friends"** en el resultado del Daily. Abre el selector de chats de Telegram y manda una **tarjeta**: imagen, texto con el planeta alcanzado y un botón **▶ Play** que abre Orbit Hop. Respaldo: link simple (decisión de Ignacio: "tarjeta").
3. **Amigos.** Quien abre el juego desde la tarjeta de otro queda vinculado con él como amigo, para siempre y en los dos sentidos.
4. **Grupo.** Quien abre el juego desde un grupo queda anotado en ese grupo, de forma permanente. Los compañeros de grupo **cuentan como amigos**: aparecen en la tabla Friends y disparan el aviso. No hay pestaña aparte de grupo. *Llamada de Claude: una sola tabla es más simple de entender; si después hace falta, se suma una pestaña "Group".*
5. **Rankings del Daily de hoy**, en el resultado del Daily y en el menú: **Friends** (vos y tus amigos) y **World** (los 50 primeros). Se reinician cada día UTC.
6. **Aviso "te pasaron"**: el bot le escribe a un jugador **cada vez** que un amigo o alguien de su grupo lo supera en el Daily de hoy (decisión de Ignacio).
7. **Compartir en historias de Telegram** desde el resultado (llegada a redes).

## No metas

- Desafíos con partida propia, revancha o un solo intento (camino B, descartado por ahora).
- Clanes (DEC-043, etapa posterior).
- Stars, anuncios, medallas o stickers.
- Desafiar desde Practice.
- Leer contactos de Telegram (no existe esa posibilidad).
- Cambios en Sum 32.

## Anti-metas (sería un fracaso aunque funcione)

- Que el bot moleste y lo bloqueen: avisa solo de amigos y del grupo, nunca del ranking mundial, y cada jugador puede apagarlo.
- Que el aviso o la tabla muestren datos que la página de privacidad no dice.
- Que compartir saque al jugador del juego o lo haga esperar: si falla la tarjeta, cae al link simple sin error visible.
- Que un puntaje sin validar aparezca en un ranking: solo cuentan partidas del Daily que el servidor rehízo (`daily_best`).

## Restricciones

- Juego en TypeScript web sin motor (DEC-059); servidor en Cloudflare Workers + D1 (DEC-052); se publica desde GitHub Actions o con `wrangler deploy`.
- Costo cero (Fase 0): plan gratis de Workers y D1.
- Textos que ve el jugador, en inglés (comunicación pública del estudio).
- Telegram:
  - La tarjeta usa `savePreparedInlineMessage` (Bot API, desde el servidor con `BOT_TOKEN`) y `Telegram.WebApp.shareMessage(id)` en el juego (Bot API 8.0 o más).
  - Los botones de un mensaje compartido no pueden ser `web_app`: el botón ▶ Play es un `url` al link directo `https://t.me/ronda32games_bot/orbithop?startapp=...`.
  - El juego abierto desde un link directo en un grupo recibe `chat_type` y `chat_instance` en initData; `chat_instance` identifica ese chat sin revelar cuál es.
  - El bot solo puede escribirle a quien lo permitió: `allows_write_to_pm` en initData, o pedirlo con `Telegram.WebApp.requestWriteAccess()`. Si `sendMessage` responde 403, se marca al jugador como sin permiso y no se reintenta.
  - `start_param` admite hasta 64 caracteres `A-Za-z0-9_-`.
- Privacidad (DEC-064): los vínculos de amistad y de grupo son datos del jugador; se borran con el resto (`USER_TABLES`, borrado a pedido y purga de 12 meses sin entrar). La página de privacidad agrega qué ven los amigos y el ranking, y que el bot manda avisos que se pueden apagar.

## Enfoques considerados

1. **Tarjeta preparada por el servidor, con link simple de respaldo** — **elegido por Ignacio.** El servidor arma el mensaje con `savePreparedInlineMessage`, el juego lo manda con `shareMessage`. En un grupo, una imagen con botón se toca mucho más que un link. No suma infraestructura: el servidor ya tiene el token del bot. Si el Telegram del jugador es viejo o falla, usa el 2.
2. **Solo link simple** (`openTelegramLink('https://t.me/share/url?...')`): funciona siempre y no necesita servidor, pero sale como texto sin imagen ni botón. Queda como respaldo.
3. **Modo inline del bot** (`@ronda32games_bot` en cualquier chat): necesita que el bot reciba mensajes las 24 horas (webhook), que hoy no existe. Más infraestructura para el mismo resultado.

## Lo decidido sobre cómo se hace

- **Quién es amigo:** quien abre el juego desde una tarjeta de otro queda vinculado con quien la mandó. El `startapp` de la tarjeta lleva un código del que desafía, nunca su ID de Telegram en claro (ver "Para el constructor").
- **Nombres:** se muestra el nombre que ya se guarda (`users.name`: primer nombre e inicial del apellido, sin @usuario). *Llamada de Claude; Ignacio la puede cambiar.*
- **Aviso:** lo manda el servidor en el momento en que alguien termina un Daily que mejora su mejor puntaje del día, sin bot escuchando mensajes. Lleva un botón ▶ Play al Daily. Texto de ejemplo: "Juan just beat you in today's Orbit Hop: planet 23 vs your 21. Take it back!".
- **Quién recibe el aviso:** solo quienes **ya jugaron el Daily hoy**. Cada amigo o compañero de grupo cuyo mejor Daily de hoy quedó **por detrás** del nuevo puntaje y **antes estaba adelante o empatado** (o el que mejora no tenía puntaje). Orden de comparación: el mismo del ranking (planeta, después puntaje, después quién llegó primero). Nunca se avisa a quien no tiene permiso, lo apagó o no jugó hoy. *Llamada de Claude.*
- **Tope por partida:** como máximo 40 avisos por cada Daily terminado (el plan gratis de Workers permite 50 pedidos externos por pedido, y Telegram limita la velocidad). Primero los amigos por tarjeta, después los del grupo, en orden de ranking. Los que pasen del tope no reciben ese aviso. A la escala actual no debería pasar; si pasa, se agrega una cola. *Llamada de Claude: mantiene costo cero.*
- **Qué hace ▶ Play:** abre el juego en el **menú**, nunca arranca el Daily solo (no gasta un intento sin que el jugador toque). Arriba aparece "Nacho challenged you: planet 21" y el botón Daily resaltado. Si es la primera vez, el tutorial fantasma corre al tocar Daily, como hoy. Si no le quedan intentos, ve la tabla y "Back tomorrow". Abrir tu propia tarjeta no hace nada especial. *Llamada de Claude.*
- **La tarjeta muestra** el mejor planeta del día de quien desafía, no el de la última partida.
- **Apagar avisos:** interruptor "Alerts: on/off" en el menú del juego. *Llamada de Claude.*
- **Pedir permiso:** la primera vez que el jugador toca "Challenge friends" o termina un Daily con amigos, el juego pide `requestWriteAccess` una sola vez si `allows_write_to_pm` no está. *Llamada de Claude.*
- **Historias:** botón secundario "Share to story" con `shareToStory(media_url, { text, widget_link })` hacia el link directo; imagen vertical publicada en Pages.

## Pantallas

Resultado del Daily:

```
        Daily 17 Dec
        Planet 21
   2500 pts · 7 perfect
  #3 of 40 today · #1 friends

 [ Challenge friends ]  [ Menu ]
        Share to story

  [Friends] [World]
  1. You ........ 21
  2. Juan B. .... 18
  3. Caro ....... 12
```

Tarjeta en el chat:

```
 ┌───────────────────────────┐
 │  [portada ORBIT HOP]       │
 │  Nacho reached planet 21  │
 │  in today's Orbit Hop.    │
 │  Can you beat it?         │
 │      [ ▶ Play ]           │
 └───────────────────────────┘
```

Menú: debajo de Daily y Practice, la misma tabla Friends/World (si el jugador ya jugó hoy o tiene amigos con puntaje), y en la fila de links "Sound: on · Alerts: on · Privacy".

Si no tiene amigos todavía, en lugar de la tabla Friends: "No friends yet. Challenge someone!".

## Lo que queda para el constructor

- Esquema de D1 (migración `0003`): tablas de amistad (par de usuarios, desde cuándo, de qué tarjeta) y de pertenencia a grupo por día (`chat_instance`, día, usuario); columna en `users` para avisos (`alerts_on`, `can_write`). Sumarlas a `USER_TABLES`, al borrado y a la purga.
- El código del que desafía en `startapp`: un identificador corto que no exponga el ID de Telegram (por ejemplo, un HMAC truncado con `TOKEN_SECRET` o una tabla de códigos). Formato que conviva con el modo de prueba (`test`, `seed32`, …) y con `cleanSource`.
- Endpoints nuevos: preparar la tarjeta (`savePreparedInlineMessage` con `allow_user_chats`, `allow_group_chats`), leer rankings Friends/World y el grupo, y cambiar `alerts_on`. Los rankings también pueden volver en `/api/session` y `/api/finish`.
- Envío de avisos desde `finishDaily` sin demorar la respuesta (`ctx.waitUntil`), con manejo de 403 y de límites de Telegram (429: no reintentar en el momento).
- Imágenes: tarjeta 640 × 360 (la portada de Orbit Hop que Ignacio subió a BotFather; él la guarda en `src/client/pages/share-card.jpg`) e imagen vertical 1080 × 1920 para historias (se arma a partir de esa portada), servidas desde Pages (`https://ronda-32-games.github.io/orbit-hop/`, ya publicado). `build.mjs` copia las imágenes a `dist/`.
- Pruebas: vínculo por tarjeta, grupo por `chat_instance`, rankings, quién recibe el aviso y quién no (sin permiso, apagado, del ranking mundial, ya estaba adelante), y respaldo cuando `shareMessage` no existe.
- Privacidad: actualizar `privacy.html` con lo de "Restricciones".
