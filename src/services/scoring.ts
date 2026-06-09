import { env } from "../config/env.js";
import type { RiskLevel, RiskReport, ScoreCategory, TokenMarketData, TokenScoreBreakdown } from "../types/market.js";

function cap(value: number, max: number): number {
  return Math.max(0, Math.min(max, value));
}

function scaled(value: number | undefined, target: number, points: number): number {
  if (!value || value <= 0) return 0;
  return cap((value / target) * points, points);
}

function riskPoints(level: RiskLevel): number {
  if (level === "low") return 10;
  if (level === "medium") return 5;
  if (level === "unknown") return 3;
  return 0;
}

function category(score: number): ScoreCategory {
  if (score >= 80) return "STRONG CANDIDATE";
  if (score >= 60) return "INTERESTING";
  if (score >= 40) return "WATCH";
  return "AVOID";
}

export function scoreToken(market: TokenMarketData, risk: RiskReport) {
  const marketCapValue = market.marketCap ?? market.fdv;
  const marketCap =
    marketCapValue === undefined
      ? 3
      : marketCapValue <= env.MAX_MARKET_CAP_USD
        ? 10
        : marketCapValue <= env.MAX_MARKET_CAP_USD * 2
          ? 4
          : 0;

  const trendBase = Math.max(0, market.priceChange1h ?? market.priceChange5m ?? 0);
  const sourceBoost = market.sourceTags.some((tag) => tag.includes("trending")) ? 4 : 0;
  const boostScore = market.boostedAmount ? 2 : 0;

  const breakdown: TokenScoreBreakdown = {
    liquidity: scaled(market.liquidityUsd, 200_000, 20),
    volume: scaled(market.volume24h, 500_000, 20),
    transactions: scaled(market.txns24h, 5_000, 15),
    marketCap,
    trend: cap(scaled(trendBase, 25, 6) + sourceBoost + boostScore, 10),
    whale: cap(scaled(market.smartMoneyScore, 20, 15), 15),
    risk: riskPoints(risk.level)
  };

  const score = Math.round(Object.values(breakdown).reduce((sum, value) => sum + value, 0));

  return {
    score,
    category: category(score),
    breakdown
  };
}

export function passesScanFilter(market: TokenMarketData, mode: "normal" | "early" | "trending" | "whale"): boolean {
  if ((market.liquidityUsd ?? 0) < env.MIN_LIQUIDITY_USD) return false;
  if ((market.volume24h ?? 0) < env.MIN_VOLUME_USD && mode !== "early") return false;
  if ((market.txns24h ?? 0) < env.MIN_TXNS_24H && mode !== "early") return false;

  const marketCap = market.marketCap ?? market.fdv;
  if (marketCap !== undefined && marketCap > env.MAX_MARKET_CAP_USD) return false;

  if (mode === "early") {
    if (market.ageHours === undefined || market.ageHours > env.EARLY_MAX_AGE_HOURS) return false;
    return (market.volume24h ?? 0) > 0 || (market.priceChange1h ?? 0) > 0;
  }

  if (mode === "whale") {
    return (market.smartMoneyScore ?? 0) > 0;
  }

  return true;
}
