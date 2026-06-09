import axios from "axios";
import { env } from "../../config/env.js";
import { logger } from "../../config/logger.js";
import type { RiskLevel, RiskReport } from "../../types/market.js";

const client = axios.create({
  baseURL: env.RUGCHECK_BASE_URL,
  timeout: env.HTTP_TIMEOUT_MS,
  headers: {
    Accept: "application/json",
    ...(env.RUGCHECK_API_KEY ? { Authorization: `Bearer ${env.RUGCHECK_API_KEY}` } : {})
  }
});

function asNumber(value: unknown): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function readWarnings(data: Record<string, unknown>): string[] {
  const risks = Array.isArray(data.risks) ? data.risks : Array.isArray(data.warnings) ? data.warnings : [];
  return risks
    .map((risk) => {
      if (typeof risk === "string") return risk;
      const item = risk as Record<string, unknown>;
      return String(item.name ?? item.description ?? item.message ?? "").trim();
    })
    .filter(Boolean)
    .slice(0, 8);
}

function inferLevel(data: Record<string, unknown>, score?: number): RiskLevel {
  if (data.rugged === true) return "high";
  const warnings = readWarnings(data).join(" ").toLowerCase();
  if (warnings.includes("mint authority") || warnings.includes("freeze authority") || warnings.includes("rugged")) return "high";
  if (score === undefined) return warnings.length > 0 ? "medium" : "unknown";
  if (score >= 700) return "high";
  if (score >= 350) return "medium";
  return "low";
}

function mapReport(data: unknown): RiskReport {
  const root = data as Record<string, unknown>;
  const score = asNumber(root.score ?? root.riskScore ?? root.rugScore);
  const warnings = readWarnings(root);
  const topHolderPercent =
    asNumber(root.topHolderPercent) ??
    asNumber((root.topHolders as Record<string, unknown>[] | undefined)?.[0]?.pct) ??
    asNumber((root.topHolders as Record<string, unknown>[] | undefined)?.[0]?.percentage);

  return {
    available: true,
    level: inferLevel(root, score),
    score,
    rugged: root.rugged === true,
    warnings,
    mintAuthority: typeof root.mintAuthority === "string" ? root.mintAuthority : null,
    freezeAuthority: typeof root.freezeAuthority === "string" ? root.freezeAuthority : null,
    topHolderPercent,
    raw: data
  };
}

export async function getRiskReport(tokenAddress: string): Promise<RiskReport> {
  try {
    const response = await client.get(`/tokens/${encodeURIComponent(tokenAddress)}/report/summary`);
    return mapReport(response.data);
  } catch (summaryError) {
    try {
      const response = await client.get(`/tokens/${encodeURIComponent(tokenAddress)}/report`);
      return mapReport(response.data);
    } catch (reportError) {
      logger.warn({ summaryError, reportError, tokenAddress }, "RugCheck request failed");
      return {
        available: false,
        level: "unknown",
        warnings: ["RugCheck unavailable for this token"]
      };
    }
  }
}
