import { PublicKey } from "@solana/web3.js";

export function parseSolanaAddress(value: string): string | null {
  const trimmed = value.trim();
  try {
    const pubkey = new PublicKey(trimmed);
    return pubkey.toBase58();
  } catch {
    return null;
  }
}

export function commandPayload(text?: string): string {
  if (!text) return "";
  const [, ...parts] = text.trim().split(/\s+/);
  return parts.join(" ").trim();
}

export function parsePositiveNumber(value: string): number | null {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return parsed;
}
