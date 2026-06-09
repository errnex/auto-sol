import cron from "node-cron";
import { Telegraf } from "telegraf";
import { AlertAgent } from "./agents/alertAgent.js";
import { AutoTradeAgent } from "./agents/autoTradeAgent.js";
import { PortfolioAgent } from "./agents/portfolioAgent.js";
import { ScannerAgent } from "./agents/scannerAgent.js";
import { authMiddleware } from "./bot/auth.js";
import { registerCommands } from "./bot/commands.js";
import { env } from "./config/env.js";
import { logger } from "./config/logger.js";
import { closeDatabase } from "./db/client.js";
import { AIAnalysisService } from "./services/ai/aiService.js";
import { HeliusService } from "./services/helius/heliusService.js";
import { SolanaService } from "./services/solana/solanaService.js";
import { JupiterTradingService } from "./services/trading/jupiterService.js";
import { PendingTradeStore } from "./services/trading/pendingTrades.js";
import { createRateLimiter } from "./utils/rateLimiter.js";

const bot = new Telegraf(env.BOT_TOKEN);
const ai = new AIAnalysisService();
const solana = new SolanaService();
const helius = new HeliusService();
const trading = new JupiterTradingService(solana);
const pendingTrades = new PendingTradeStore();
const scanner = new ScannerAgent(ai);
const autoTrade = new AutoTradeAgent(scanner, trading, solana);
const portfolio = new PortfolioAgent();
const alerts = new AlertAgent(bot);

bot.use(authMiddleware);
bot.use(createRateLimiter(env.RATE_LIMIT_WINDOW_MS, env.RATE_LIMIT_MAX));

registerCommands(bot, {
  scanner,
  portfolio,
  ai,
  solana,
  trading,
  pendingTrades,
  autoTrade,
  helius
});

bot.catch((error, ctx) => {
  logger.error(
    {
      err: error,
      errorMessage: error instanceof Error ? error.message : String(error),
      update: ctx.update
    },
    "Telegram bot error"
  );
  ctx.reply("Terjadi error runtime. Cek log server untuk detail.").catch(() => undefined);
});

cron.schedule(env.ALERT_CRON, () => {
  alerts.checkWatchlistAlerts().catch((error) => {
    logger.error({ error }, "Alert scheduler failed");
  });
});

async function shutdown(signal: string): Promise<void> {
  logger.info({ signal }, "Shutting down bot");
  bot.stop(signal);
  await closeDatabase();
  process.exit(0);
}

process.once("SIGINT", () => void shutdown("SIGINT"));
process.once("SIGTERM", () => void shutdown("SIGTERM"));

await bot.launch({
  dropPendingUpdates: env.DROP_PENDING_UPDATES
});

logger.info("Solana Meme Intelligence Telegram Agent is running");
