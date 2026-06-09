import axios from "axios";
import { env } from "../../config/env.js";
import { logger } from "../../config/logger.js";
import type { TokenMarketData } from "../../types/market.js";

const client = axios.create({
  baseURL: env.DEXSCREENER_BASE_URL,
  timeout: env.HTTP_TIMEOUT_MS,
  headers: {
    Accept: "application/json"
  }
});

interface DexPair {
  chainId?: string;
  dexId?: string;
  url?: string;
  pairAddress?: string;
  baseToken?: { address?: string; name?: string; symbol?: string };
  quoteToken?: { address?: string; name?: string; symbol?: string };
  priceUsd?: string;
  liquidity?: { usd?: number };
  volume?: Record<string, number>;
  txns?: Record<string, { buys?: number; sells?: number }>;
  priceChange?: Record<string, number>;
  fdv?: number;
  marketCap?: number;
  pairCreatedAt?: number;
  boosts?: { active?: number };
}

interface DexProfile {
  chainId?: string;
  tokenAddress?: string;
  url?: string;
  description?: string;
  totalAmount?: number;
  amount?: number;
}

function sumTxns(value?: { buys?: number; sells?: number }): number | undefined {
  if (!value) return undefined;
  return (value.buys ?? 0) + (value.sells ?? 0);
}

function toNumber(value: unknown): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function mapPair(pair: DexPair, sourceTags: string[] = ["dexscreener"]): TokenMarketData | null {
  const address = pair.baseToken?.address;
  if (!address || pair.chainId !== "solana") return null;

  const pairCreatedAt = pair.pairCreatedAt ? new Date(pair.pairCreatedAt) : undefined;
  const ageHours = pairCreatedAt ? (Date.now() - pairCreatedAt.getTime()) / 3_600_000 : undefined;

  return {
    address,
    name: pair.baseToken?.name ?? pair.baseToken?.symbol ?? "Unknown",
    symbol: pair.baseToken?.symbol ?? "UNKNOWN",
    chainId: pair.chainId,
    pairAddress: pair.pairAddress,
    dexId: pair.dexId,
    url: pair.url,
    priceUsd: toNumber(pair.priceUsd),
    liquidityUsd: toNumber(pair.liquidity?.usd),
    volume24h: toNumber(pair.volume?.h24),
    volume1h: toNumber(pair.volume?.h1),
    txns24h: sumTxns(pair.txns?.h24),
    txns1h: sumTxns(pair.txns?.h1),
    marketCap: toNumber(pair.marketCap),
    fdv: toNumber(pair.fdv),
    priceChange1m: toNumber(pair.priceChange?.m1),
    priceChange5m: toNumber(pair.priceChange?.m5),
    priceChange1h: toNumber(pair.priceChange?.h1),
    priceChange24h: toNumber(pair.priceChange?.h24),
    pairCreatedAt,
    ageHours,
    boostedAmount: pair.boosts?.active,
    sourceTags,
    raw: pair
  };
}

export async function getTokenPairs(tokenAddress: string): Promise<TokenMarketData[]> {
  const response = await client.get(`/token-pairs/v1/solana/${encodeURIComponent(tokenAddress)}`);
  const pairs = Array.isArray(response.data) ? response.data : response.data?.pairs ?? [];
  return pairs.map((pair: DexPair) => mapPair(pair)).filter((pair: TokenMarketData | null): pair is TokenMarketData => pair !== null);
}

export async function getBestTokenPair(tokenAddress: string): Promise<TokenMarketData | null> {
  const pairs = await getTokenPairs(tokenAddress);
  return (
    pairs.sort((a, b) => (b.liquidityUsd ?? 0) - (a.liquidityUsd ?? 0) || (b.volume24h ?? 0) - (a.volume24h ?? 0))[0] ?? null
  );
}

export async function searchPairs(query: string): Promise<TokenMarketData[]> {
  const response = await client.get("/latest/dex/search", { params: { q: query } });
  const pairs = response.data?.pairs ?? [];
  return pairs.map((pair: DexPair) => mapPair(pair)).filter((pair: TokenMarketData | null): pair is TokenMarketData => pair !== null);
}

export async function getLatestTokenProfiles(): Promise<Pick<TokenMarketData, "address" | "chainId" | "sourceTags" | "raw">[]> {
  const response = await client.get("/token-profiles/latest/v1");
  const profiles = Array.isArray(response.data) ? response.data : [];
  return profiles
    .filter((profile: DexProfile) => profile.chainId === "solana" && profile.tokenAddress)
    .map((profile: DexProfile) => ({
      address: profile.tokenAddress as string,
      chainId: "solana",
      sourceTags: ["dexscreener-profile"],
      raw: profile
    }));
}

export async function getTopBoostedTokens(): Promise<Pick<TokenMarketData, "address" | "chainId" | "boostedAmount" | "sourceTags" | "raw">[]> {
  const response = await client.get("/token-boosts/top/v1");
  const tokens = Array.isArray(response.data) ? response.data : [];
  return tokens
    .filter((profile: DexProfile) => profile.chainId === "solana" && profile.tokenAddress)
    .map((profile: DexProfile) => ({
      address: profile.tokenAddress as string,
      chainId: "solana",
      boostedAmount: profile.totalAmount ?? profile.amount,
      sourceTags: ["dexscreener-boost"],
      raw: profile
    }));
}

export async function getSolUsdPrice(): Promise<number | null> {
  try {
    const pairs = await searchPairs("SOL USDC");
    const best = pairs
      .filter((pair) => pair.symbol.toUpperCase() === "SOL" || pair.name.toUpperCase().includes("SOLANA"))
      .sort((a, b) => (b.liquidityUsd ?? 0) - (a.liquidityUsd ?? 0))[0];
    return best?.priceUsd ?? null;
  } catch (error) {
    logger.warn({ error }, "Failed to fetch SOL USD price from DexScreener");
    return null;
  }
}

export function mergeMarketData(items: TokenMarketData[]): TokenMarketData[] {
  const map = new Map<string, TokenMarketData>();

  for (const item of items) {
    const existing = map.get(item.address);
    if (!existing) {
      map.set(item.address, { ...item, sourceTags: [...new Set(item.sourceTags)] });
      continue;
    }

    const betterPair = (item.liquidityUsd ?? 0) > (existing.liquidityUsd ?? 0);
    const base = betterPair ? item : existing;
    const extra = betterPair ? existing : item;

    map.set(item.address, {
      ...base,
      holders: base.holders ?? extra.holders,
      smartMoneyScore: Math.max(base.smartMoneyScore ?? 0, extra.smartMoneyScore ?? 0) || undefined,
      boostedAmount: Math.max(base.boostedAmount ?? 0, extra.boostedAmount ?? 0) || undefined,
      sourceTags: [...new Set([...existing.sourceTags, ...item.sourceTags])]
    });
  }

  return [...map.values()];
}
