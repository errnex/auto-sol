import type { Context, MiddlewareFn } from "telegraf";

export function createRateLimiter(windowMs: number, maxRequests: number): MiddlewareFn<Context> {
  const buckets = new Map<number, number[]>();

  return async (ctx, next) => {
    const userId = ctx.from?.id;
    if (!userId) return next();

    const now = Date.now();
    const bucket = buckets.get(userId)?.filter((time) => now - time < windowMs) ?? [];
    bucket.push(now);
    buckets.set(userId, bucket);

    if (bucket.length > maxRequests) {
      await ctx.reply("Rate limit aktif. Tunggu sebentar sebelum kirim command lagi.");
      return;
    }

    return next();
  };
}
