import { env } from "../config/env.js";
import { logger } from "../config/logger.js";
import { addScanHistory, listRecentScanTokenAddresses } from "../db/repositories.js";
import type { AIAnalysisService } from "../services/ai/aiService.js";
import { getBestTokenPair, getLatestTokenProfiles, getTopBoostedTokens, mergeMarketData } from "../services/data/dexscreener.js";
import { getEarlyTokens, getTrendingTokens, getWhaleTokens } from "../services/data/gmgn.js";
import { getRiskReport } from "../services/data/rugcheck.js";
import { passesScanFilter, scoreToken } from "../services/scoring.js";
import type { ScanMode, ScoredToken, TokenMarketData } from "../types/market.js";
import { mapLimit, uniqBy } from "../utils/async.js";

type PartialDiscovery = Pick<TokenMarketData, "address" | "chainId" | "sourceTags" | "boostedAmount" | "raw">;

function combineBaseWithEnriched(base: PartialDiscovery, enriched: TokenMarketData | null): TokenMarketData | null {
  if (!enriched) return null;
  return {
    ...enriched,
    boostedAmount: Math.max(enriched.boostedAmount ?? 0, base.boostedAmount ?? 0) || undefined,
    sourceTags: [...new Set([...enriched.sourceTags, ...base.sourceTags])]
  };
}

export class ScannerAgent {
  constructor(private ai: AIAnalysisService) {}

  async scan(telegramId: string, mode: ScanMode): Promise<ScoredToken[]> {
    const discovered = await this.discover(mode);
    const unique = uniqBy(discovered, (item) => item.address).slice(0, 40);

    const enriched = await mapLimit(unique, env.SCAN_CONCURRENCY, async (item) => {
      if ("priceUsd" in item && item.priceUsd !== undefined) return item as TokenMarketData;
      try {
        return combineBaseWithEnriched(item, await getBestTokenPair(item.address));
      } catch (error) {
        logger.warn({ error, token: item.address }, "Failed to enrich token from DexScreener");
        return null;
      }
    });

    const markets = mergeMarketData(
      enriched
        .filter((item): item is TokenMarketData => item !== null)
        .filter((market) => passesScanFilter(market, mode))
    );

    const scored = await mapLimit(markets, env.SCAN_CONCURRENCY, async (market) => {
      const risk = await getRiskReport(market.address);
      const scored = scoreToken(market, risk);
      return {
        market,
        risk,
        ...scored
      };
    });

    const sorted = scored.sort((a, b) => b.score - a.score);
    const recentAddresses = await listRecentScanTokenAddresses(telegramId, env.RECENT_SCAN_EXCLUDE_LIMIT);
    const fresh = sorted.filter((token) => !recentAddresses.has(token.market.address));
    const fallback = sorted.filter((token) => recentAddresses.has(token.market.address));
    const top: ScoredToken[] = [...fresh, ...fallback].slice(0, 10);
    const analyzeLimit = Math.min(env.AI_ANALYZE_LIMIT, top.length);

    await mapLimit(top.slice(0, analyzeLimit), 2, async (token, index) => {
      const result = await this.ai.analyzeToken(token);
      top[index] = {
        ...token,
        aiSummary: result.text,
        aiProvider: result.provider
      };

      await addScanHistory({
        telegramId,
        tokenAddress: token.market.address,
        tokenName: token.market.name,
        score: token.score,
        aiSummary: result.text
      });
    });

    return top;
  }

  private async discover(mode: ScanMode): Promise<(TokenMarketData | PartialDiscovery)[]> {
    if (mode === "early") {
      const [profiles, gmgnEarly] = await Promise.all([getLatestTokenProfiles().catch(() => []), getEarlyTokens()]);
      return [...gmgnEarly, ...profiles];
    }

    if (mode === "trending") {
      const [trending, boosted] = await Promise.all([getTrendingTokens("1h"), getTopBoostedTokens().catch(() => [])]);
      return [...trending, ...boosted];
    }

    if (mode === "whale") {
      const whales = await getWhaleTokens();
      if (whales.length > 0) return whales;
      logger.warn("Whale scan returned no GMGN smart-money candidates; falling back to trending discovery");
      const trending = await getTrendingTokens("1h");
      return trending.map((token) => ({
        ...token,
        sourceTags: [...new Set([...token.sourceTags, "whale-fallback-trending"])]
      }));
    }

    const [trending, profiles, boosted] = await Promise.all([
      getTrendingTokens("1h"),
      getLatestTokenProfiles().catch(() => []),
      getTopBoostedTokens().catch(() => [])
    ]);

    return [...trending, ...profiles, ...boosted];
  }
}
