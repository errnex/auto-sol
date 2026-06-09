import type { Context, MiddlewareFn } from "telegraf";
import { env } from "../config/env.js";

export const authMiddleware: MiddlewareFn<Context> = async (ctx, next) => {
  if (env.AUTHORIZED_TELEGRAM_IDS.length === 0) return next();
  const id = ctx.from?.id?.toString();
  if (id && env.AUTHORIZED_TELEGRAM_IDS.includes(id)) return next();
  await ctx.reply("Akses ditolak. Tambahkan Telegram ID kamu ke AUTHORIZED_TELEGRAM_IDS di .env.");
};
