import axios, { type AxiosInstance } from "axios";
import { env } from "../../config/env.js";
import { logger } from "../../config/logger.js";
import type { AIProviderName, AIProviderStatus, AIRequest, AIResult } from "../../types/ai.js";
import type { RiskReport, ScoredToken, TokenMarketData } from "../../types/market.js";
import { formatAge, formatNumber, formatPercent, formatUsd } from "../../utils/format.js";

interface AIProvider {
  name: AIProviderName;
  model: string;
  isConfigured(): boolean;
  generate(request: AIRequest): Promise<string>;
}

class OpenAICompatibleProvider implements AIProvider {
  private client: AxiosInstance;

  constructor(
    public name: AIProviderName,
    private apiKey: string | undefined,
    private baseUrl: string,
    public model: string,
    private extraHeaders: Record<string, string> = {}
  ) {
    this.client = axios.create({
      baseURL: baseUrl,
      timeout: env.AI_TIMEOUT_MS,
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        ...extraHeaders
      }
    });
  }

  isConfigured(): boolean {
    return Boolean(this.apiKey);
  }

  async generate(request: AIRequest): Promise<string> {
    if (!this.apiKey) throw new Error(`${this.name} API key missing`);
    const response = await this.client.post(
      "/chat/completions",
      {
        model: this.model,
        messages: [
          { role: "system", content: request.system },
          { role: "user", content: request.prompt }
        ],
        temperature: request.temperature ?? env.AI_TEMPERATURE,
        max_tokens: request.maxTokens ?? env.AI_MAX_TOKENS
      },
      {
        headers: {
          Authorization: `Bearer ${this.apiKey}`
        }
      }
    );

    const text = response.data?.choices?.[0]?.message?.content;
    if (typeof text !== "string" || text.trim().length === 0) throw new Error(`${this.name} returned empty response`);
    return text.trim();
  }
}

class GeminiProvider implements AIProvider {
  name: AIProviderName = "gemini";
  model = env.GEMINI_MODEL;
  private client = axios.create({
    baseURL: "https://generativelanguage.googleapis.com/v1beta",
    timeout: env.AI_TIMEOUT_MS,
    headers: {
      "Content-Type": "application/json"
    }
  });

  isConfigured(): boolean {
    return Boolean(env.GEMINI_API_KEY);
  }

  async generate(request: AIRequest): Promise<string> {
    if (!env.GEMINI_API_KEY) throw new Error("Gemini API key missing");
    const response = await this.client.post(
      `/models/${encodeURIComponent(this.model)}:generateContent`,
      {
        systemInstruction: {
          parts: [{ text: request.system }]
        },
        contents: [
          {
            role: "user",
            parts: [{ text: request.prompt }]
          }
        ],
        generationConfig: {
          temperature: request.temperature ?? env.AI_TEMPERATURE,
          maxOutputTokens: request.maxTokens ?? env.AI_MAX_TOKENS
        }
      },
      {
        params: {
          key: env.GEMINI_API_KEY
        }
      }
    );

    const parts = response.data?.candidates?.[0]?.content?.parts ?? [];
    const text = parts.map((part: { text?: string }) => part.text ?? "").join("").trim();
    if (!text) throw new Error("Gemini returned empty response");
    return text;
  }
}

class ClaudeProvider implements AIProvider {
  name: AIProviderName = "claude";
  model = env.ANTHROPIC_MODEL;
  private client = axios.create({
    baseURL: "https://api.anthropic.com",
    timeout: env.AI_TIMEOUT_MS,
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      "anthropic-version": "2023-06-01"
    }
  });

  isConfigured(): boolean {
    return Boolean(env.ANTHROPIC_API_KEY);
  }

  async generate(request: AIRequest): Promise<string> {
    if (!env.ANTHROPIC_API_KEY) throw new Error("Anthropic API key missing");
    const response = await this.client.post(
      "/v1/messages",
      {
        model: this.model,
        system: request.system,
        messages: [{ role: "user", content: request.prompt }],
        temperature: request.temperature ?? env.AI_TEMPERATURE,
        max_tokens: request.maxTokens ?? env.AI_MAX_TOKENS
      },
      {
        headers: {
          "x-api-key": env.ANTHROPIC_API_KEY
        }
      }
    );

    const blocks = response.data?.content ?? [];
    const text = blocks.map((block: { text?: string }) => block.text ?? "").join("").trim();
    if (!text) throw new Error("Claude returned empty response");
    return text;
  }
}

function buildProviders(): AIProvider[] {
  return [
    new GeminiProvider(),
    new OpenAICompatibleProvider("groq", env.GROQ_API_KEY, "https://api.groq.com/openai/v1", env.GROQ_MODEL),
    new ClaudeProvider(),
    new OpenAICompatibleProvider("openai", env.OPENAI_API_KEY ?? env.GPT_API_KEY, "https://api.openai.com/v1", env.OPENAI_MODEL),
    new OpenAICompatibleProvider("openrouter", env.OPENROUTER_API_KEY, "https://openrouter.ai/api/v1", env.OPENROUTER_MODEL, {
      ...(env.OPENROUTER_SITE_URL ? { "HTTP-Referer": env.OPENROUTER_SITE_URL } : {}),
      "X-Title": env.OPENROUTER_APP_NAME
    }),
    new OpenAICompatibleProvider("deepseek", env.DEEPSEEK_API_KEY, "https://api.deepseek.com", env.DEEPSEEK_MODEL),
    new OpenAICompatibleProvider("qwen", env.QWEN_API_KEY, env.QWEN_BASE_URL, env.QWEN_MODEL)
  ];
}

const SYSTEM_PROMPT = [
  "You are a cautious senior Solana meme-coin intelligence analyst.",
  "Use only the supplied live market and risk data. Never invent liquidity, market cap, holders, or risk signals.",
  "Do not provide direct financial advice, guaranteed profit claims, or buy/sell instructions.",
  "Focus on opportunity, risk, missing data, and what should be verified before any trade.",
  "Never request, mention, expose, or infer private keys."
].join(" ");

function promptForToken(token: ScoredToken): string {
  const market = token.market;
  const risk = token.risk;

  return [
    "Analyze this Solana meme token for a Telegram intelligence report.",
    "",
    `TOKEN: ${market.name} (${market.symbol})`,
    `CONTRACT: ${market.address}`,
    `PRICE_USD: ${formatUsd(market.priceUsd)}`,
    `LIQUIDITY_USD: ${formatUsd(market.liquidityUsd)}`,
    `MARKET_CAP_USD: ${formatUsd(market.marketCap ?? market.fdv)}`,
    `VOLUME_24H: ${formatUsd(market.volume24h)}`,
    `TXNS_24H: ${formatNumber(market.txns24h)}`,
    `AGE: ${formatAge(market.ageHours)}`,
    `PRICE_CHANGE_1H: ${formatPercent(market.priceChange1h)}`,
    `HOLDERS: ${formatNumber(market.holders)}`,
    `SMART_MONEY_SCORE: ${formatNumber(market.smartMoneyScore)}`,
    `DATA_SOURCES: ${market.sourceTags.join(", ")}`,
    "",
    `RUGCHECK_AVAILABLE: ${risk.available}`,
    `RISK_LEVEL: ${risk.level}`,
    `RISK_SCORE: ${risk.score ?? "n/a"}`,
    `RUGGED: ${risk.rugged ?? "unknown"}`,
    `WARNINGS: ${risk.warnings.length ? risk.warnings.join("; ") : "none"}`,
    "",
    `INTERNAL_SCORE: ${token.score}/100`,
    `CATEGORY: ${token.category}`,
    `BREAKDOWN: ${JSON.stringify(token.breakdown)}`,
    "",
    "Return exactly this structure:",
    "TOKEN:",
    "CONTRACT:",
    "PRICE:",
    "LIQUIDITY:",
    "MARKETCAP:",
    "RISK:",
    "SCORE:",
    "SUMMARY:",
    "OPPORTUNITY:",
    "RISK:"
  ].join("\n");
}

function templateAnalysis(token: ScoredToken): string {
  const market = token.market;
  const risk = token.risk;
  return [
    `TOKEN: ${market.name} (${market.symbol})`,
    `CONTRACT: ${market.address}`,
    `PRICE: ${formatUsd(market.priceUsd)}`,
    `LIQUIDITY: ${formatUsd(market.liquidityUsd)}`,
    `MARKETCAP: ${formatUsd(market.marketCap ?? market.fdv)}`,
    `RISK: ${risk.level.toUpperCase()}`,
    `SCORE: ${token.score}/100`,
    `SUMMARY: Template analysis digunakan karena semua AI provider gagal atau belum dikonfigurasi. Data live menunjukkan liquidity ${formatUsd(
      market.liquidityUsd
    )}, volume 24h ${formatUsd(market.volume24h)}, dan tx 24h ${formatNumber(market.txns24h)}.`,
    `OPPORTUNITY: Kategori internal ${token.category}. Perhatikan momentum ${formatPercent(
      market.priceChange1h
    )}, umur ${formatAge(market.ageHours)}, dan sumber data ${market.sourceTags.join(", ")}.`,
    `RISK: ${risk.warnings.length ? risk.warnings.join("; ") : "Tidak ada warning eksplisit, tetapi tetap verifikasi manual. Ini bukan sinyal beli."}`
  ].join("\n");
}

export class AIAnalysisService {
  private providers = buildProviders();

  getStatus(): AIProviderStatus[] {
    return this.providers.map((provider) => ({
      name: provider.name,
      configured: provider.isConfigured(),
      model: provider.model
    }));
  }

  async analyzeToken(token: ScoredToken): Promise<AIResult> {
    const orderedProviders = this.orderedProviders();
    const request: AIRequest = {
      system: SYSTEM_PROMPT,
      prompt: promptForToken(token),
      temperature: env.AI_TEMPERATURE,
      maxTokens: env.AI_MAX_TOKENS
    };

    for (const provider of orderedProviders) {
      if (!provider.isConfigured()) continue;
      try {
        const text = await provider.generate(request);
        return {
          provider: provider.name,
          model: provider.model,
          text,
          fallback: false
        };
      } catch (error) {
        logger.warn({ error, provider: provider.name }, "AI provider failed, trying next provider");
      }
    }

    return {
      provider: "template",
      text: templateAnalysis(token),
      fallback: true
    };
  }

  private orderedProviders(): AIProvider[] {
    const byName = new Map(this.providers.map((provider) => [provider.name, provider]));
    const ordered = env.AI_PROVIDER_ORDER.map((name) => byName.get(name as AIProviderName)).filter(
      (provider): provider is AIProvider => provider !== undefined
    );
    const missing = this.providers.filter((provider) => !ordered.includes(provider));
    return [...ordered, ...missing];
  }
}

export function summarizeProviderStatus(status: AIProviderStatus[]): string {
  return status
    .map((provider) => `${provider.name}: ${provider.configured ? "configured" : "missing"} (${provider.model})`)
    .join("\n");
}

export function buildTokenAiInput(market: TokenMarketData, risk: RiskReport): string {
  return [
    `TOKEN: ${market.name} (${market.symbol})`,
    `CONTRACT: ${market.address}`,
    `PRICE: ${formatUsd(market.priceUsd)}`,
    `LIQUIDITY: ${formatUsd(market.liquidityUsd)}`,
    `MARKETCAP: ${formatUsd(market.marketCap ?? market.fdv)}`,
    `RISK: ${risk.level.toUpperCase()}`
  ].join("\n");
}
