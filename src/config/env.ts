import "dotenv/config";
import { z } from "zod";

const csv = z
  .string()
  .optional()
  .transform((value) =>
    value
      ? value
          .split(",")
          .map((item) => item.trim())
          .filter(Boolean)
      : []
  );

const csvWithDefault = (value: string) =>
  z
    .string()
    .default(value)
    .transform((raw) =>
      raw
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean)
    );

const boolFromString = z.preprocess((value) => {
  if (typeof value !== "string") return value;
  return ["1", "true", "yes", "on"].includes(value.toLowerCase());
}, z.boolean());

const optionalKey = z
  .string()
  .optional()
  .transform((value) => (value && value.trim().length > 0 ? value.trim() : undefined));

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  LOG_LEVEL: z.string().default("info"),

  BOT_TOKEN: z.string().min(1, "BOT_TOKEN wajib diisi"),
  AUTHORIZED_TELEGRAM_IDS: csv,
  DROP_PENDING_UPDATES: boolFromString.default(true),

  SOLANA_RPC_URL: z.string().url().default("https://api.mainnet-beta.solana.com"),
  PRIVATE_KEY: optionalKey,
  WALLET_ADDRESS: optionalKey,

  TRADING_ENABLED: boolFromString.default(false),
  JUPITER_API_KEY: optionalKey,
  JUPITER_BASE_URL: z.string().url().default("https://api.jup.ag/swap/v2"),
  DEFAULT_SLIPPAGE_BPS: z.coerce.number().int().positive().max(5000).default(100),
  MAX_TRADE_SOL: z.coerce.number().positive().default(0.1),
  MIN_SOL_RESERVE: z.coerce.number().nonnegative().default(0.03),
  TRADE_CONFIRM_TTL_SECONDS: z.coerce.number().int().positive().default(90),
  AUTO_TRADE_MIN_SCORE: z.coerce.number().int().min(0).max(100).default(70),
  AUTO_TRADE_SCAN_MODE: z.enum(["normal", "early", "trending", "whale"]).default("normal"),
  USE_HELIUS_RPC: boolFromString.default(false),
  HELIUS_API_KEY: optionalKey,
  HELIUS_RPC_URL: optionalKey,
  HELIUS_BASE_URL: z.string().url().default("https://api-mainnet.helius-rpc.com"),
  HELIUS_WEBHOOK_URL: optionalKey,
  HELIUS_WEBHOOK_AUTH_HEADER: optionalKey,

  SUPABASE_URL: z.string().url("SUPABASE_URL wajib URL valid"),
  SUPABASE_ANON_KEY: z.string().min(1, "SUPABASE_ANON_KEY wajib diisi"),
  SUPABASE_DB_URL: z.string().min(1, "SUPABASE_DB_URL wajib diisi untuk Drizzle ORM"),
  DB_SSL: boolFromString.default(true),

  AI_PROVIDER_ORDER: csvWithDefault("gemini,groq,claude,openai,openrouter,deepseek,qwen"),
  AI_TIMEOUT_MS: z.coerce.number().int().positive().default(30000),
  AI_ANALYZE_LIMIT: z.coerce.number().int().positive().default(10),
  AI_TEMPERATURE: z.coerce.number().min(0).max(2).default(0.2),
  AI_MAX_TOKENS: z.coerce.number().int().positive().default(900),

  GEMINI_API_KEY: optionalKey,
  GEMINI_MODEL: z.string().default("gemini-2.5-flash"),

  GROQ_API_KEY: optionalKey,
  GROQ_MODEL: z.string().default("llama-3.3-70b-versatile"),

  ANTHROPIC_API_KEY: optionalKey,
  ANTHROPIC_MODEL: z.string().default("claude-sonnet-4-5"),

  OPENAI_API_KEY: optionalKey,
  GPT_API_KEY: optionalKey,
  OPENAI_MODEL: z.string().default("chat-latest"),

  OPENROUTER_API_KEY: optionalKey,
  OPENROUTER_MODEL: z.string().default("openai/gpt-5-mini"),
  OPENROUTER_SITE_URL: optionalKey,
  OPENROUTER_APP_NAME: z.string().default("Solana Meme Intelligence Agent"),

  DEEPSEEK_API_KEY: optionalKey,
  DEEPSEEK_MODEL: z.string().default("deepseek-chat"),

  QWEN_API_KEY: optionalKey,
  QWEN_MODEL: z.string().default("qwen-plus"),
  QWEN_BASE_URL: z.string().url().default("https://dashscope-intl.aliyuncs.com/compatible-mode/v1"),

  DEXSCREENER_BASE_URL: z.string().url().default("https://api.dexscreener.com"),
  GMGN_BASE_URL: z.string().url().default("https://gmgn.ai/defi/quotation/v1"),
  GMGN_API_KEY: optionalKey,
  RUGCHECK_BASE_URL: z.string().url().default("https://api.rugcheck.xyz/v1"),
  RUGCHECK_API_KEY: optionalKey,
  HTTP_TIMEOUT_MS: z.coerce.number().int().positive().default(20000),

  MIN_LIQUIDITY_USD: z.coerce.number().nonnegative().default(20000),
  MIN_VOLUME_USD: z.coerce.number().nonnegative().default(50000),
  MIN_TXNS_24H: z.coerce.number().int().nonnegative().default(500),
  MAX_MARKET_CAP_USD: z.coerce.number().positive().default(50000000),
  EARLY_MAX_AGE_HOURS: z.coerce.number().positive().default(6),
  SCAN_CONCURRENCY: z.coerce.number().int().positive().default(4),
  RECENT_SCAN_EXCLUDE_LIMIT: z.coerce.number().int().nonnegative().default(30),

  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60000),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(20),

  ALERT_CRON: z.string().default("*/5 * * * *"),
  ALERT_PRICE_STEP_1: z.coerce.number().positive().default(20),
  ALERT_PRICE_STEP_2: z.coerce.number().positive().default(50)
});

export const env = envSchema.parse(process.env);

export type AppEnv = typeof env;
