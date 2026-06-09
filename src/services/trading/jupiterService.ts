import { VersionedTransaction, type Keypair } from "@solana/web3.js";
import axios, { type AxiosInstance } from "axios";
import { env } from "../../config/env.js";
import type { SolanaService } from "../solana/solanaService.js";
import type { JupiterOrder, PendingTrade } from "./pendingTrades.js";

export const SOL_MINT = "So11111111111111111111111111111111111111112";

export interface ExecuteResult {
  status: "success" | "failed";
  signature?: string;
  code?: number;
  inputAmountResult?: string;
  outputAmountResult?: string;
  error?: string;
  raw: unknown;
}

export class JupiterTradingService {
  private client: AxiosInstance;

  constructor(private solana: SolanaService) {
    this.client = axios.create({
      baseURL: env.JUPITER_BASE_URL,
      timeout: env.HTTP_TIMEOUT_MS,
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        ...(env.JUPITER_API_KEY ? { "x-api-key": env.JUPITER_API_KEY } : {})
      }
    });
  }

  isConfigured(): boolean {
    return Boolean(env.TRADING_ENABLED && env.JUPITER_API_KEY);
  }

  async assertReady(): Promise<Keypair> {
    if (!env.TRADING_ENABLED) throw new Error("TRADING_ENABLED masih false. Aktifkan di .env jika benar-benar ingin trade real.");
    if (!env.JUPITER_API_KEY) throw new Error("JUPITER_API_KEY wajib diisi untuk trading Jupiter Swap V2.");
    const keypair = this.solana.requireTradingKeypair();
    const balance = await this.solana.getSolBalance(keypair.publicKey.toBase58());
    if (balance <= env.MIN_SOL_RESERVE) {
      throw new Error(`SOL balance terlalu rendah. Sisakan minimal ${env.MIN_SOL_RESERVE} SOL untuk fee dan reserve.`);
    }
    return keypair;
  }

  async getOrder(input: {
    inputMint: string;
    outputMint: string;
    amountRaw: string;
    taker: string;
    slippageBps?: number;
  }): Promise<JupiterOrder> {
    const params = new URLSearchParams({
      inputMint: input.inputMint,
      outputMint: input.outputMint,
      amount: input.amountRaw,
      taker: input.taker
    });

    if (input.slippageBps) params.set("slippageBps", input.slippageBps.toString());

    const response = await this.client.get(`/order?${params.toString()}`);
    const data = response.data as Record<string, unknown>;

    return {
      requestId: String(data.requestId ?? ""),
      transaction: typeof data.transaction === "string" ? data.transaction : null,
      inputMint: String(data.inputMint ?? input.inputMint),
      outputMint: String(data.outputMint ?? input.outputMint),
      inAmount: data.inAmount ? String(data.inAmount) : input.amountRaw,
      outAmount: data.outAmount ? String(data.outAmount) : undefined,
      otherAmountThreshold: data.otherAmountThreshold ? String(data.otherAmountThreshold) : undefined,
      router: data.router ? String(data.router) : undefined,
      mode: data.mode ? String(data.mode) : undefined,
      slippageBps: data.slippageBps ? Number(data.slippageBps) : input.slippageBps,
      priceImpactPct: data.priceImpactPct ? String(data.priceImpactPct) : undefined,
      lastValidBlockHeight: data.lastValidBlockHeight ? String(data.lastValidBlockHeight) : undefined,
      raw: response.data
    };
  }

  async executePendingTrade(pending: PendingTrade): Promise<ExecuteResult> {
    const keypair = await this.assertReady();
    if (!pending.order.transaction) throw new Error("Jupiter order tidak memiliki transaction. Quote tidak bisa dieksekusi.");

    const signedTransaction = this.signTransaction(pending.order.transaction, keypair);
    const response = await this.client.post("/execute", {
      signedTransaction,
      requestId: pending.order.requestId,
      ...(pending.order.lastValidBlockHeight ? { lastValidBlockHeight: pending.order.lastValidBlockHeight } : {})
    });

    const data = response.data as Record<string, unknown>;
    const statusText = String(data.status ?? "").toLowerCase();
    const code = typeof data.code === "number" ? data.code : undefined;
    const success = statusText === "success" || code === 0;

    return {
      status: success ? "success" : "failed",
      signature: typeof data.signature === "string" ? data.signature : undefined,
      code,
      inputAmountResult: data.inputAmountResult ? String(data.inputAmountResult) : data.totalInputAmount ? String(data.totalInputAmount) : undefined,
      outputAmountResult: data.outputAmountResult ? String(data.outputAmountResult) : data.totalOutputAmount ? String(data.totalOutputAmount) : undefined,
      error: typeof data.error === "string" ? data.error : undefined,
      raw: data
    };
  }

  private signTransaction(transactionBase64: string, keypair: Keypair): string {
    const transaction = VersionedTransaction.deserialize(Buffer.from(transactionBase64, "base64"));
    transaction.sign([keypair]);
    return Buffer.from(transaction.serialize()).toString("base64");
  }
}

export function solToLamportsRaw(sol: number): string {
  return Math.round(sol * 1_000_000_000).toString();
}

export function rawToUiAmount(raw: string | undefined, decimals: number): string {
  if (!raw) return "0";
  const value = BigInt(raw);
  const divisor = 10n ** BigInt(decimals);
  const whole = value / divisor;
  const fraction = value % divisor;
  if (fraction === 0n) return whole.toString();
  const fractionText = fraction.toString().padStart(decimals, "0").replace(/0+$/, "");
  return `${whole.toString()}.${fractionText}`;
}

export function percentOfRaw(raw: string, percent: number): string {
  const value = BigInt(raw);
  const bps = BigInt(Math.round(percent * 100));
  return ((value * bps) / 10_000n).toString();
}
