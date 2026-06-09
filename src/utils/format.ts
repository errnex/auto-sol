import type { ScoredToken, TokenMarketData } from "../types/market.js";

export function formatUsd(value?: number): string {
  if (value === undefined || Number.isNaN(value)) return "n/a";
  if (value === 0) return "$0";
  if (Math.abs(value) < 0.0001) return `$${value.toExponential(2)}`;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: value < 1 ? 8 : 2
  }).format(value);
}

export function formatNumber(value?: number): string {
  if (value === undefined || Number.isNaN(value)) return "n/a";
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(value);
}

export function formatPercent(value?: number): string {
  if (value === undefined || Number.isNaN(value)) return "n/a";
  return `${value >= 0 ? "+" : ""}${value.toFixed(2)}%`;
}

export function formatAge(hours?: number): string {
  if (hours === undefined || Number.isNaN(hours)) return "n/a";
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))}m`;
  if (hours < 48) return `${hours.toFixed(1)}h`;
  return `${(hours / 24).toFixed(1)}d`;
}

export function formatDuration(from: Date, to = new Date()): string {
  const diffMs = Math.max(0, to.getTime() - from.getTime());
  const hours = diffMs / 3_600_000;
  return formatAge(hours);
}

export function compactAddress(address: string): string {
  if (address.length <= 12) return address;
  return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

export function formatTokenLine(token: ScoredToken, rank?: number): string {
  const market = token.market;
  const prefix = rank ? `${rank}. ` : "";
  return [
    `${prefix}${market.symbol || market.name} (${token.category})`,
    `Score: ${token.score}/100 | Risk: ${token.risk.level.toUpperCase()}`,
    `Price: ${formatUsd(market.priceUsd)} | Liq: ${formatUsd(market.liquidityUsd)} | Vol24h: ${formatUsd(market.volume24h)}`,
    `Tx24h: ${formatNumber(market.txns24h)} | MC: ${formatUsd(market.marketCap)} | Age: ${formatAge(market.ageHours)}`,
    `CA: ${market.address}`
  ].join("\n");
}

export function formatMarketBrief(market: TokenMarketData): string {
  return [
    `Token: ${market.name} (${market.symbol})`,
    `Contract: ${market.address}`,
    `Price: ${formatUsd(market.priceUsd)}`,
    `Liquidity: ${formatUsd(market.liquidityUsd)}`,
    `Market Cap: ${formatUsd(market.marketCap)}`,
    `Volume 24h: ${formatUsd(market.volume24h)}`,
    `Tx 24h: ${formatNumber(market.txns24h)}`,
    `Age: ${formatAge(market.ageHours)}`
  ].join("\n");
}

export function chunkMessage(message: string, maxLength = 3900): string[] {
  if (message.length <= maxLength) return [message];
  const chunks: string[] = [];
  let remaining = message;

  while (remaining.length > maxLength) {
    const cutAt = remaining.lastIndexOf("\n", maxLength);
    const index = cutAt > 0 ? cutAt : maxLength;
    chunks.push(remaining.slice(0, index));
    remaining = remaining.slice(index).trimStart();
  }

  if (remaining.length > 0) chunks.push(remaining);
  return chunks;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
