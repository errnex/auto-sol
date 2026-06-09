import {
  boolean,
  integer,
  numeric,
  pgEnum,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex
} from "drizzle-orm/pg-core";

export const riskLevelEnum = pgEnum("risk_level", ["low", "medium", "high"]);
export const positionStatusEnum = pgEnum("position_status", ["open", "closed"]);
export const alertTypeEnum = pgEnum("alert_type", ["price", "whale", "volume", "liquidity", "score", "system"]);
export const tradeSideEnum = pgEnum("trade_side", ["buy", "sell"]);
export const tradeStatusEnum = pgEnum("trade_status", ["success", "failed"]);

export const users = pgTable(
  "users",
  {
    id: serial("id").primaryKey(),
    telegramId: text("telegram_id").notNull(),
    username: text("username"),
    walletAddress: text("wallet_address"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
  },
  (table) => ({
    telegramIdIdx: uniqueIndex("users_telegram_id_idx").on(table.telegramId)
  })
);

export const settings = pgTable(
  "settings",
  {
    id: serial("id").primaryKey(),
    telegramId: text("telegram_id").notNull(),
    buyAmountSol: numeric("buy_amount_sol", { precision: 20, scale: 9 }).default("0.05").notNull(),
    takeProfitPercent: integer("take_profit_percent").default(50).notNull(),
    stopLossPercent: integer("stop_loss_percent").default(20).notNull(),
    maxOpenPositions: integer("max_open_positions").default(5).notNull(),
    maxDailyLoss: numeric("max_daily_loss", { precision: 20, scale: 9 }).default("0").notNull(),
    riskLevel: riskLevelEnum("risk_level").default("medium").notNull(),
    alertsEnabled: boolean("alerts_enabled").default(true).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
  },
  (table) => ({
    telegramIdIdx: uniqueIndex("settings_telegram_id_idx").on(table.telegramId)
  })
);

export const positions = pgTable("positions", {
  id: serial("id").primaryKey(),
  telegramId: text("telegram_id").notNull(),
  tokenAddress: text("token_address").notNull(),
  tokenName: text("token_name").notNull(),
  entryPrice: numeric("entry_price", { precision: 30, scale: 12 }).notNull(),
  currentPrice: numeric("current_price", { precision: 30, scale: 12 }).notNull(),
  amountToken: numeric("amount_token", { precision: 30, scale: 12 }).notNull(),
  amountSol: numeric("amount_sol", { precision: 20, scale: 9 }).notNull(),
  status: positionStatusEnum("status").default("open").notNull(),
  openedAt: timestamp("opened_at", { withTimezone: true }).defaultNow().notNull(),
  closedAt: timestamp("closed_at", { withTimezone: true }),
  profitLossPercent: numeric("profit_loss_percent", { precision: 12, scale: 4 }).default("0").notNull()
});

export const watchlist = pgTable(
  "watchlist",
  {
    id: serial("id").primaryKey(),
    telegramId: text("telegram_id").notNull(),
    tokenAddress: text("token_address").notNull(),
    tokenName: text("token_name").notNull(),
    tokenSymbol: text("token_symbol"),
    score: integer("score").default(0).notNull(),
    lastPrice: numeric("last_price", { precision: 30, scale: 12 }),
    lastAlertPrice: numeric("last_alert_price", { precision: 30, scale: 12 }),
    lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
  },
  (table) => ({
    tokenUserIdx: uniqueIndex("watchlist_telegram_token_idx").on(table.telegramId, table.tokenAddress)
  })
);

export const scanHistory = pgTable("scan_history", {
  id: serial("id").primaryKey(),
  telegramId: text("telegram_id").notNull(),
  tokenAddress: text("token_address").notNull(),
  tokenName: text("token_name").notNull(),
  score: integer("score").notNull(),
  aiSummary: text("ai_summary").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
});

export const alerts = pgTable("alerts", {
  id: serial("id").primaryKey(),
  telegramId: text("telegram_id").notNull(),
  alertType: alertTypeEnum("alert_type").notNull(),
  message: text("message").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
});

export const trades = pgTable("trades", {
  id: serial("id").primaryKey(),
  telegramId: text("telegram_id").notNull(),
  side: tradeSideEnum("side").notNull(),
  inputMint: text("input_mint").notNull(),
  outputMint: text("output_mint").notNull(),
  inputAmountRaw: text("input_amount_raw").notNull(),
  outputAmountRaw: text("output_amount_raw"),
  expectedOutputRaw: text("expected_output_raw"),
  status: tradeStatusEnum("status").notNull(),
  signature: text("signature"),
  router: text("router"),
  mode: text("mode"),
  error: text("error"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
});

export type User = typeof users.$inferSelect;
export type Setting = typeof settings.$inferSelect;
export type Position = typeof positions.$inferSelect;
export type WatchlistItem = typeof watchlist.$inferSelect;
export type ScanHistory = typeof scanHistory.$inferSelect;
export type Alert = typeof alerts.$inferSelect;
export type Trade = typeof trades.$inferSelect;
