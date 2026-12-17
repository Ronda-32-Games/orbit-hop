/**
 * Bot API de Telegram desde el Worker: tarjeta del desafío y aviso "te pasaron".
 * Se inyecta en handle() (Deps.bot) para que las pruebas no llamen a Telegram.
 */
export type BotReply = { ok: boolean; status: number; result?: unknown };
export type BotCall = (method: string, body: object) => Promise<BotReply>;
