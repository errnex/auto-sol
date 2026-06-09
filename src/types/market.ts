export type ScanMode = "normal" | "early" | "trending" | "whale";
export type RiskLevel = "low" | "medium" | "high" | "unknown";
export type ScoreCategory = "AVOID" | "WATCH" | "INTERESTING" | "STRONG CANDIDATE";

export interface TokenMarketData {
  address: string;
  name: string;
  symbol: string;
  chainId: string;
  pairAddress?: string;
  dexId?: string;
  url?: string;
  priceUsd?: number;
  liquidityUsd?: number;
  volume24h?: number;
  volume1h?: number;
  txns24h?: number;
  txns1h?: number;
  marketCap?: number;
  fdv?: number;
  priceChange1m?: number;
  priceChange5m?: number;
  priceChange1h?: number;
  priceChange24h?: number;
  pairCreatedAt?: Date;
  ageHours?: number;
  holders?: number;
  smartMoneyScore?: number;
  boostedAmount?: number;
  sourceTags: string[];
  raw?: unknown;
}

export interface RiskReport {
  available: boolean;
  level: RiskLevel;
  score?: number;
  rugged?: boolean;
  warnings: string[];
  mintAuthority?: string | null;
  freezeAuthority?: string | null;
  topHolderPercent?: number;
  raw?: unknown;
}

export interface TokenScoreBreakdown {
  liquidity: number;
  volume: number;
  transactions: number;
  marketCap: number;
  trend: number;
  whale: number;
  risk: number;
}

export interface ScoredToken {
  market: TokenMarketData;
  risk: RiskReport;
  score: number;
  category: ScoreCategory;
  breakdown: TokenScoreBreakdown;
  aiSummary?: string;
  aiProvider?: string;
}
