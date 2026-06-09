import axios from "axios";
import { env } from "../../config/env.js";
import { logger } from "../../config/logger.js";
import type { TokenMarketData } from "../../types/market.js";

const client = axios.create({
  baseURL: env.GMGN_BASE_URL,
  timeout: env.HTTP_TIMEOUT_MS,
  headers: {
    Accept: "application/json",
    ...(env.GMGN_API_KEY ? { "x-route-key": env.GMGN_API_KEY } : {})
  }
});

type GmgnRecord = Record<string, unknown>;

function asNumber(value: unknown): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function extractRecords(data: unknown): GmgnRecord[] {
  if (Array.isArray(data)) return data as GmgnRecord[];
  const root = data as Record<string, unknown>;
  const nested = root?.data as Record<string, unknown> | undefined;
  const candidates = [
    nested?.rank,
    nested?.ranks,
    nested?.list,
    nested?.items,
    nested?.data,
    root?.rank,
    root?.ranks,
    root?.list,
    root?.items
  ];
  const found = candidates.find(Array.isArray);
  return (found as GmgnRecord[] | undefined) ?? [];
}

function mapRecord(record: GmgnRecord, sourceTag: string): TokenMarketData | null {
  const address =
    asString(record.address) ??
    asString(record.token_address) ??
    asString(record.base_address) ??
    asString(record.mint) ??
    asString(record.contract_address);

  if (!address) return null;

  const openTimestamp = asNumber(record.open_timestamp) ?? asNumber(record.created_at) ?? asNumber(record.pool_creation_timestamp);
  const pairCreatedAt = openTimestamp
    ? new Date(openTimestamp > 1_000_000_000_000 ? openTimestamp : openTimestamp * 1000)
    : undefined;
  const ageHours = pairCreatedAt ? (Date.now() - pairCreatedAt.getTime()) / 3_600_000 : undefined;

  const txns24h =
    asNumber(record.swaps_24h) ??
    asNumber(record.swaps) ??
    asNumber(record.txns_24h) ??
    asNumber(record.transactions_24h);

  const smartMoney =
    asNumber(record.smartmoney) ??
    asNumber(record.smart_money) ??
    asNumber(record.smart_degen_count) ??
    asNumber(record.smartmoney_count);

  return {
    address,
    name: asString(record.name) ?? asString(record.token_name) ?? asString(record.symbol) ?? "Unknown",
    symbol: asString(record.symbol) ?? asString(record.token_symbol) ?? "UNKNOWN",
    chainId: "solana",
    priceUsd: asNumber(record.price) ?? asNumber(record.price_usd),
    liquidityUsd: asNumber(record.liquidity) ?? asNumber(record.liquidity_usd),
    volume24h: asNumber(record.volume) ?? asNumber(record.volume_24h) ?? asNumber(record.volume24h),
    volume1h: asNumber(record.volume_1h) ?? asNumber(record.volume1h),
    txns24h,
    txns1h: asNumber(record.swaps_1h) ?? asNumber(record.txns_1h),
    marketCap: asNumber(record.marketcap) ?? asNumber(record.market_cap) ?? asNumber(record.mc),
    priceChange1m: asNumber(record.change1m) ?? asNumber(record.price_change_1m),
    priceChange5m: asNumber(record.change5m) ?? asNumber(record.price_change_5m),
    priceChange1h: asNumber(record.change1h) ?? asNumber(record.price_change_1h),
    priceChange24h: asNumber(record.change24h) ?? asNumber(record.price_change_24h),
    pairCreatedAt,
    ageHours,
    holders: asNumber(record.holder_count) ?? asNumber(record.holders),
    smartMoneyScore: smartMoney,
    sourceTags: [sourceTag],
    raw: record
  };
}

async function fetchRank(timeframe: string, orderBy: string, sourceTag: string): Promise<TokenMarketData[]> {
  const params = new URLSearchParams({
    orderby: orderBy,
    direction: "desc"
  });
  params.append("filters[]", "not_honeypot");

  try {
    const response = await client.get(`/rank/sol/swaps/${encodeURIComponent(timeframe)}?${params.toString()}`);
    return extractRecords(response.data)
      .map((record) => mapRecord(record, sourceTag))
      .filter((item: TokenMarketData | null): item is TokenMarketData => item !== null);
  } catch (error) {
    logger.warn({ error, timeframe, orderBy }, "GMGN request failed");
    return [];
  }
}

export async function getTrendingTokens(timeframe = "1h"): Promise<TokenMarketData[]> {
  return fetchRank(timeframe, "swaps", "gmgn-trending");
}

export async function getEarlyTokens(): Promise<TokenMarketData[]> {
  return fetchRank("24h", "open_timestamp", "gmgn-early");
}

export async function getWhaleTokens(): Promise<TokenMarketData[]> {
  const orderCandidates = ["smartmoney", "smartmoney_count", "smart_degen_count", "buy_smartmoney_24h", "net_inflow"];

  for (const orderBy of orderCandidates) {
    const tokens = await fetchRank("24h", orderBy, "gmgn-whale");
    const withSmartMoney = tokens.filter((token) => (token.smartMoneyScore ?? 0) > 0);
    if (withSmartMoney.length > 0) return withSmartMoney;
    if (tokens.length > 0 && orderBy === "smartmoney") return tokens;
  }

  logger.warn("GMGN whale endpoints returned no candidates");
  return [];
}
