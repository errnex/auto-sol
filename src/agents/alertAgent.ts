import type { Telegraf } from "telegraf";
import { env } from "../config/env.js";
import { logger } from "../config/logger.js";
import { addAlert, getSettings, listAllWatchlist, updateWatchlistMarketState } from "../db/repositories.js";
import { getBestTokenPair } from "../services/data/dexscreener.js";
import { formatPercent, formatUsd } from "../utils/format.js";

export class AlertAgent {
  constructor(private bot: Telegraf) {}

  async checkWatchlistAlerts(): Promise<void> {
    const rows = await listAllWatchlist();

    for (const item of rows) {
      try {
        const userSettings = await getSettings(item.telegramId);
        if (!userSettings.alertsEnabled) continue;

        const market = await getBestTokenPair(item.tokenAddress);
        const currentPrice = market?.priceUsd;
        if (!market || currentPrice === undefined) continue;

        const baseline = Number(item.lastAlertPrice ?? item.lastPrice ?? currentPrice);
        const changePercent = baseline > 0 ? ((currentPrice - baseline) / baseline) * 100 : 0;
        const threshold =
          changePercent >= env.ALERT_PRICE_STEP_2 ? env.ALERT_PRICE_STEP_2 : changePercent >= env.ALERT_PRICE_STEP_1 ? env.ALERT_PRICE_STEP_1 : null;

        if (threshold !== null) {
          const message = [
            `Watchlist alert: ${market.name} (${market.symbol}) naik ${formatPercent(changePercent)}`,
            `Price: ${formatUsd(currentPrice)}`,
            `Liquidity: ${formatUsd(market.liquidityUsd)}`,
            `Volume 24h: ${formatUsd(market.volume24h)}`,
            `Contract: ${market.address}`
          ].join("\n");

          await this.bot.telegram.sendMessage(Number(item.telegramId), message);
          await addAlert({
            telegramId: item.telegramId,
            alertType: "price",
            message
          });

          await updateWatchlistMarketState({
            id: item.id,
            score: item.score,
            lastPrice: currentPrice,
            lastAlertPrice: currentPrice
          });
        } else {
          await updateWatchlistMarketState({
            id: item.id,
            score: item.score,
            lastPrice: currentPrice,
            lastAlertPrice: baseline
          });
        }
      } catch (error) {
        logger.warn({ error, token: item.tokenAddress, telegramId: item.telegramId }, "Watchlist alert check failed");
      }
    }
  }
}
