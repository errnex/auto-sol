import { listAllPositions, listOpenPositions, updatePositionPrice } from "../db/repositories.js";
import { getBestTokenPair } from "../services/data/dexscreener.js";
import type { Position } from "../db/schema.js";

export interface PositionView {
  position: Position;
  currentPrice: number;
  profitLossPercent: number;
  currentValueUsd: number;
}

function numeric(value: string | null): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

export class PortfolioAgent {
  async getOpenPositionViews(telegramId: string): Promise<PositionView[]> {
    const rows = await listOpenPositions(telegramId);
    return Promise.all(rows.map((position) => this.enrichPosition(position)));
  }

  async getPortfolioSummary(telegramId: string) {
    const rows = await listAllPositions(telegramId);
    const views = await Promise.all(rows.map((position) => this.enrichPosition(position)));
    const totalValueUsd = views.reduce((sum, item) => sum + item.currentValueUsd, 0);
    const wins = views.filter((item) => item.profitLossPercent > 0).length;
    const losses = views.filter((item) => item.profitLossPercent < 0).length;
    const totalProfitPercent = views.reduce((sum, item) => sum + Math.max(0, item.profitLossPercent), 0);
    const totalLossPercent = views.reduce((sum, item) => sum + Math.min(0, item.profitLossPercent), 0);

    return {
      totalPositions: views.length,
      openPositions: views.filter((item) => item.position.status === "open").length,
      totalValueUsd,
      totalProfitPercent,
      totalLossPercent,
      winRate: views.length ? (wins / views.length) * 100 : 0,
      wins,
      losses
    };
  }

  private async enrichPosition(position: Position): Promise<PositionView> {
    const market = await getBestTokenPair(position.tokenAddress).catch(() => null);
    const entryPrice = numeric(position.entryPrice);
    const amountToken = numeric(position.amountToken);
    const currentPrice = market?.priceUsd ?? numeric(position.currentPrice);
    const profitLossPercent = entryPrice > 0 ? ((currentPrice - entryPrice) / entryPrice) * 100 : 0;
    const currentValueUsd = currentPrice * amountToken;

    if (position.status === "open" && market?.priceUsd !== undefined) {
      await updatePositionPrice(position.id, currentPrice, profitLossPercent);
    }

    return {
      position,
      currentPrice,
      profitLossPercent,
      currentValueUsd
    };
  }
}
