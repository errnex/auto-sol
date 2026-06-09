import { env } from "../../config/env.js";

export type TradeSide = "buy" | "sell";

export interface PendingTrade {
  code: string;
  telegramId: string;
  side: TradeSide;
  inputMint: string;
  outputMint: string;
  inputAmountRaw: string;
  inputLabel: string;
  outputLabel: string;
  slippageBps: number;
  closePositionOnSuccess?: boolean;
  createdAt: Date;
  expiresAt: Date;
  order: JupiterOrder;
}

export interface JupiterOrder {
  requestId: string;
  transaction: string | null;
  inputMint: string;
  outputMint: string;
  inAmount?: string;
  outAmount?: string;
  otherAmountThreshold?: string;
  router?: string;
  mode?: string;
  slippageBps?: number;
  priceImpactPct?: string;
  lastValidBlockHeight?: string;
  raw: unknown;
}

export class PendingTradeStore {
  private trades = new Map<string, PendingTrade>();

  create(input: Omit<PendingTrade, "code" | "createdAt" | "expiresAt">): PendingTrade {
    this.cleanup();
    const code = Math.random().toString(36).slice(2, 8).toUpperCase();
    const now = new Date();
    const pending: PendingTrade = {
      ...input,
      code,
      createdAt: now,
      expiresAt: new Date(now.getTime() + env.TRADE_CONFIRM_TTL_SECONDS * 1000)
    };
    this.trades.set(code, pending);
    return pending;
  }

  get(code: string, telegramId: string): PendingTrade | null {
    this.cleanup();
    const pending = this.trades.get(code.toUpperCase());
    if (!pending || pending.telegramId !== telegramId) return null;
    return pending;
  }

  consume(code: string, telegramId: string): PendingTrade | null {
    const pending = this.get(code, telegramId);
    if (!pending) return null;
    this.trades.delete(pending.code);
    return pending;
  }

  cancel(code: string, telegramId: string): boolean {
    const pending = this.get(code, telegramId);
    if (!pending) return false;
    this.trades.delete(pending.code);
    return true;
  }

  private cleanup(): void {
    const now = Date.now();
    for (const [code, trade] of this.trades.entries()) {
      if (trade.expiresAt.getTime() <= now) this.trades.delete(code);
    }
  }
}
