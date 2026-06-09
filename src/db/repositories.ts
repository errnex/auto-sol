import { and, desc, eq } from "drizzle-orm";
import { db } from "./client.js";
import { alerts, positions, scanHistory, settings, trades, users, watchlist } from "./schema.js";
import type { Position, Setting, WatchlistItem } from "./schema.js";

const DEFAULT_SETTINGS = {
  buyAmountSol: "0.05",
  takeProfitPercent: 50,
  stopLossPercent: 20,
  maxOpenPositions: 5,
  maxDailyLoss: "0",
  riskLevel: "medium" as const,
  alertsEnabled: true
};

export async function getOrCreateUser(telegramId: string, username?: string, walletAddress?: string | null) {
  await db
    .insert(users)
    .values({
      telegramId,
      username: username ?? null,
      walletAddress: walletAddress ?? null
    })
    .onConflictDoUpdate({
      target: users.telegramId,
      set: {
        username: username ?? null,
        walletAddress: walletAddress ?? null
      }
    });

  await ensureSettings(telegramId);
  const [user] = await db.select().from(users).where(eq(users.telegramId, telegramId)).limit(1);
  return user;
}

export async function ensureSettings(telegramId: string): Promise<Setting> {
  await db
    .insert(settings)
    .values({
      telegramId,
      ...DEFAULT_SETTINGS
    })
    .onConflictDoNothing({ target: settings.telegramId });

  const [row] = await db.select().from(settings).where(eq(settings.telegramId, telegramId)).limit(1);
  return row;
}

export async function getSettings(telegramId: string): Promise<Setting> {
  return ensureSettings(telegramId);
}

export async function updateSettings(
  telegramId: string,
  values: Partial<Pick<Setting, "buyAmountSol" | "takeProfitPercent" | "stopLossPercent" | "maxOpenPositions" | "riskLevel" | "alertsEnabled">>
): Promise<Setting> {
  await ensureSettings(telegramId);
  await db.update(settings).set(values).where(eq(settings.telegramId, telegramId));
  return getSettings(telegramId);
}

export async function getDashboardCounts(telegramId: string) {
  const [openPositions, watchItems] = await Promise.all([
    db.select().from(positions).where(and(eq(positions.telegramId, telegramId), eq(positions.status, "open"))),
    db.select().from(watchlist).where(eq(watchlist.telegramId, telegramId))
  ]);

  return {
    openPositions: openPositions.length,
    watchlist: watchItems.length
  };
}

export async function listOpenPositions(telegramId: string): Promise<Position[]> {
  return db
    .select()
    .from(positions)
    .where(and(eq(positions.telegramId, telegramId), eq(positions.status, "open")))
    .orderBy(desc(positions.openedAt));
}

export async function listAllPositions(telegramId: string): Promise<Position[]> {
  return db.select().from(positions).where(eq(positions.telegramId, telegramId)).orderBy(desc(positions.openedAt));
}

export async function updatePositionPrice(id: number, currentPrice: number, profitLossPercent: number) {
  await db
    .update(positions)
    .set({
      currentPrice: currentPrice.toString(),
      profitLossPercent: profitLossPercent.toFixed(4)
    })
    .where(eq(positions.id, id));
}

export async function createOpenPosition(input: {
  telegramId: string;
  tokenAddress: string;
  tokenName: string;
  entryPrice: number;
  currentPrice: number;
  amountToken: string;
  amountSol: number;
}) {
  await db.insert(positions).values({
    telegramId: input.telegramId,
    tokenAddress: input.tokenAddress,
    tokenName: input.tokenName,
    entryPrice: input.entryPrice.toString(),
    currentPrice: input.currentPrice.toString(),
    amountToken: input.amountToken,
    amountSol: input.amountSol.toString(),
    status: "open",
    profitLossPercent: "0"
  });
}

export async function closeOpenPositionsForToken(telegramId: string, tokenAddress: string, currentPrice: number) {
  const rows = await db
    .select()
    .from(positions)
    .where(and(eq(positions.telegramId, telegramId), eq(positions.tokenAddress, tokenAddress), eq(positions.status, "open")));

  for (const position of rows) {
    const entry = Number(position.entryPrice);
    const profitLossPercent = entry > 0 ? ((currentPrice - entry) / entry) * 100 : 0;
    await db
      .update(positions)
      .set({
        status: "closed",
        currentPrice: currentPrice.toString(),
        profitLossPercent: profitLossPercent.toFixed(4),
        closedAt: new Date()
      })
      .where(eq(positions.id, position.id));
  }
}

export async function addWatchlistItem(input: {
  telegramId: string;
  tokenAddress: string;
  tokenName: string;
  tokenSymbol?: string;
  score: number;
  lastPrice?: number;
}): Promise<void> {
  await db
    .insert(watchlist)
    .values({
      telegramId: input.telegramId,
      tokenAddress: input.tokenAddress,
      tokenName: input.tokenName,
      tokenSymbol: input.tokenSymbol ?? null,
      score: input.score,
      lastPrice: input.lastPrice?.toString(),
      lastAlertPrice: input.lastPrice?.toString(),
      lastCheckedAt: new Date()
    })
    .onConflictDoUpdate({
      target: [watchlist.telegramId, watchlist.tokenAddress],
      set: {
        tokenName: input.tokenName,
        tokenSymbol: input.tokenSymbol ?? null,
        score: input.score,
        lastPrice: input.lastPrice?.toString(),
        lastCheckedAt: new Date()
      }
    });
}

export async function removeWatchlistItem(telegramId: string, tokenAddress: string): Promise<number> {
  const rows = await db
    .delete(watchlist)
    .where(and(eq(watchlist.telegramId, telegramId), eq(watchlist.tokenAddress, tokenAddress)))
    .returning({ id: watchlist.id });
  return rows.length;
}

export async function listWatchlist(telegramId: string): Promise<WatchlistItem[]> {
  return db.select().from(watchlist).where(eq(watchlist.telegramId, telegramId)).orderBy(desc(watchlist.createdAt));
}

export async function listAllWatchlist(): Promise<WatchlistItem[]> {
  return db.select().from(watchlist).orderBy(desc(watchlist.createdAt));
}

export async function updateWatchlistMarketState(input: {
  id: number;
  score?: number;
  lastPrice?: number;
  lastAlertPrice?: number;
}) {
  await db
    .update(watchlist)
    .set({
      score: input.score,
      lastPrice: input.lastPrice?.toString(),
      lastAlertPrice: input.lastAlertPrice?.toString(),
      lastCheckedAt: new Date()
    })
    .where(eq(watchlist.id, input.id));
}

export async function addScanHistory(input: {
  telegramId: string;
  tokenAddress: string;
  tokenName: string;
  score: number;
  aiSummary: string;
}) {
  await db.insert(scanHistory).values(input);
}

export async function listScanHistory(telegramId: string, limit = 10) {
  return db
    .select()
    .from(scanHistory)
    .where(eq(scanHistory.telegramId, telegramId))
    .orderBy(desc(scanHistory.createdAt))
    .limit(limit);
}

export async function listRecentScanTokenAddresses(telegramId: string, limit = 30): Promise<Set<string>> {
  if (limit <= 0) return new Set();
  const rows = await db
    .select({ tokenAddress: scanHistory.tokenAddress })
    .from(scanHistory)
    .where(eq(scanHistory.telegramId, telegramId))
    .orderBy(desc(scanHistory.createdAt))
    .limit(limit);
  return new Set(rows.map((row) => row.tokenAddress));
}

export async function addAlert(input: { telegramId: string; alertType: "price" | "whale" | "volume" | "liquidity" | "score" | "system"; message: string }) {
  await db.insert(alerts).values(input);
}

export async function recordTrade(input: {
  telegramId: string;
  side: "buy" | "sell";
  inputMint: string;
  outputMint: string;
  inputAmountRaw: string;
  outputAmountRaw?: string;
  expectedOutputRaw?: string;
  status: "success" | "failed";
  signature?: string;
  router?: string;
  mode?: string;
  error?: string;
}) {
  await db.insert(trades).values({
    telegramId: input.telegramId,
    side: input.side,
    inputMint: input.inputMint,
    outputMint: input.outputMint,
    inputAmountRaw: input.inputAmountRaw,
    outputAmountRaw: input.outputAmountRaw,
    expectedOutputRaw: input.expectedOutputRaw,
    status: input.status,
    signature: input.signature,
    router: input.router,
    mode: input.mode,
    error: input.error
  });
}

export async function listTrades(telegramId: string, limit = 10) {
  return db.select().from(trades).where(eq(trades.telegramId, telegramId)).orderBy(desc(trades.createdAt)).limit(limit);
}
