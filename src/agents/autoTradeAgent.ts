import { env } from "../config/env.js";
import {
  closeOpenPositionsForToken,
  createOpenPosition,
  getSettings,
  listOpenPositions,
  recordTrade
} from "../db/repositories.js";
import { getBestTokenPair } from "../services/data/dexscreener.js";
import type { SolanaService } from "../services/solana/solanaService.js";
import { JupiterTradingService, percentOfRaw, rawToUiAmount, SOL_MINT, solToLamportsRaw, type ExecuteResult } from "../services/trading/jupiterService.js";
import type { PendingTrade } from "../services/trading/pendingTrades.js";
import { formatPercent, formatUsd } from "../utils/format.js";
import type { ScannerAgent } from "./scannerAgent.js";

function nowPending(input: Omit<PendingTrade, "code" | "createdAt" | "expiresAt">): PendingTrade {
  const now = new Date();
  return {
    ...input,
    code: "AUTO",
    createdAt: now,
    expiresAt: now
  };
}

export class AutoTradeAgent {
  constructor(
    private scanner: ScannerAgent,
    private trading: JupiterTradingService,
    private solana: SolanaService
  ) {}

  async runCycle(telegramId: string): Promise<string> {
    const settings = await getSettings(telegramId);
    const buyAmountSol = Number(settings.buyAmountSol);

    if (!Number.isFinite(buyAmountSol) || buyAmountSol <= 0) {
      return "Auto trade ditolak: buy amount tidak valid. Set dengan /setamount 0.02";
    }

    if (buyAmountSol > env.MAX_TRADE_SOL) {
      return `Auto trade ditolak: buy amount ${buyAmountSol} SOL melebihi MAX_TRADE_SOL ${env.MAX_TRADE_SOL} SOL.`;
    }

    const keypair = await this.trading.assertReady();
    const walletAddress = keypair.publicKey.toBase58();
    const startingSol = await this.solana.getSolBalance(walletAddress);

    if (startingSol <= env.MIN_SOL_RESERVE || startingSol < buyAmountSol + env.MIN_SOL_RESERVE) {
      return [
        "Auto trade tidak bisa jalan: balance SOL belum cukup.",
        `Wallet SOL: ${startingSol.toFixed(4)} SOL`,
        `Butuh minimal: ${(buyAmountSol + env.MIN_SOL_RESERVE).toFixed(4)} SOL`,
        "Isi SOL dulu ke wallet trading."
      ].join("\n");
    }

    const lines = [
      "AUTO TRADE CYCLE",
      `Wallet: ${walletAddress}`,
      `Balance: ${startingSol.toFixed(4)} SOL`,
      `Buy/position: ${buyAmountSol} SOL`,
      `Max positions: ${settings.maxOpenPositions}`,
      `TP/SL: ${settings.takeProfitPercent}% / ${settings.stopLossPercent}%`,
      `Min score: ${env.AUTO_TRADE_MIN_SCORE}`,
      ""
    ];

    const sellLines = await this.autoSell(telegramId, walletAddress, settings.takeProfitPercent, settings.stopLossPercent);
    lines.push(...sellLines);

    const openPositions = await listOpenPositions(telegramId);
    const slots = Math.max(0, settings.maxOpenPositions - openPositions.length);
    const availableSol = Math.max(0, (await this.solana.getSolBalance(walletAddress)) - env.MIN_SOL_RESERVE);
    const affordableSlots = Math.floor(availableSol / buyAmountSol);
    const buySlots = Math.min(slots, affordableSlots);

    if (buySlots <= 0) {
      lines.push("BUY: tidak ada slot atau SOL tidak cukup untuk buka posisi baru.");
      return lines.join("\n");
    }

    lines.push(`SCAN: mencari kandidat untuk ${buySlots} slot...`);
    const scanned = await this.scanner.scan(telegramId, env.AUTO_TRADE_SCAN_MODE);
    const existing = new Set(openPositions.map((position) => position.tokenAddress));
    const candidates = scanned
      .filter((token) => token.score >= env.AUTO_TRADE_MIN_SCORE)
      .filter((token) => token.risk.level !== "high")
      .filter((token) => !existing.has(token.market.address))
      .slice(0, buySlots);

    if (candidates.length === 0) {
      lines.push("BUY: tidak ada kandidat yang lolos filter auto trade.");
      return lines.join("\n");
    }

    for (const candidate of candidates) {
      lines.push(await this.autoBuy(telegramId, walletAddress, candidate.market.address, candidate.market.name, candidate.market.priceUsd ?? 0, buyAmountSol));
    }

    return lines.join("\n");
  }

  async status(telegramId: string): Promise<string> {
    const settings = await getSettings(telegramId);
    return [
      "AUTO TRADE SETTINGS",
      `Trading enabled: ${env.TRADING_ENABLED}`,
      `Jupiter key: ${env.JUPITER_API_KEY ? "configured" : "missing"}`,
      `Buy amount: ${settings.buyAmountSol} SOL`,
      `Max open positions: ${settings.maxOpenPositions}`,
      `TP: ${settings.takeProfitPercent}%`,
      `SL: ${settings.stopLossPercent}%`,
      `Min score: ${env.AUTO_TRADE_MIN_SCORE}`,
      `Scan mode: ${env.AUTO_TRADE_SCAN_MODE}`,
      `Max trade env cap: ${env.MAX_TRADE_SOL} SOL`,
      `Min SOL reserve: ${env.MIN_SOL_RESERVE} SOL`
    ].join("\n");
  }

  private async autoSell(telegramId: string, walletAddress: string, tp: number, sl: number): Promise<string[]> {
    const positions = await listOpenPositions(telegramId);
    const lines: string[] = ["SELL CHECK:"];

    if (positions.length === 0) {
      lines.push("Tidak ada posisi aktif.");
      return lines;
    }

    for (const position of positions) {
      const market = await getBestTokenPair(position.tokenAddress).catch(() => null);
      if (!market?.priceUsd) {
        lines.push(`${position.tokenName}: skip, price live tidak tersedia.`);
        continue;
      }

      const entry = Number(position.entryPrice);
      const pnl = entry > 0 ? ((market.priceUsd - entry) / entry) * 100 : 0;
      const shouldSell = pnl >= tp || pnl <= -sl;

      if (!shouldSell) {
        lines.push(`${position.tokenName}: hold ${formatPercent(pnl)}`);
        continue;
      }

      const holding = await this.solana.getTokenHolding(position.tokenAddress, walletAddress).catch(() => null);
      if (!holding || BigInt(holding.amountRaw) <= 0n) {
        lines.push(`${position.tokenName}: sell gagal, token balance kosong.`);
        continue;
      }

      const inputAmountRaw = percentOfRaw(holding.amountRaw, 100);
      const order = await this.trading.getOrder({
        inputMint: position.tokenAddress,
        outputMint: SOL_MINT,
        amountRaw: inputAmountRaw,
        taker: walletAddress,
        slippageBps: env.DEFAULT_SLIPPAGE_BPS
      });

      const pending = nowPending({
        telegramId,
        side: "sell",
        inputMint: position.tokenAddress,
        outputMint: SOL_MINT,
        inputAmountRaw,
        inputLabel: `${rawToUiAmount(inputAmountRaw, holding.decimals)} token`,
        outputLabel: "SOL",
        slippageBps: env.DEFAULT_SLIPPAGE_BPS,
        closePositionOnSuccess: true,
        order
      });

      const result: ExecuteResult = await this.trading.executePendingTrade(pending).catch((error: unknown): ExecuteResult => ({
        status: "failed" as const,
        error: error instanceof Error ? error.message : String(error),
        raw: error
      }));

      await recordTrade({
        telegramId,
        side: "sell",
        inputMint: position.tokenAddress,
        outputMint: SOL_MINT,
        inputAmountRaw,
        outputAmountRaw: result.outputAmountResult,
        expectedOutputRaw: order.outAmount,
        status: result.status,
        signature: result.signature,
        router: order.router,
        mode: order.mode,
        error: result.error
      });

      if (result.status === "success") {
        await closeOpenPositionsForToken(telegramId, position.tokenAddress, market.priceUsd);
        lines.push(`${position.tokenName}: SELL ${formatPercent(pnl)} | ${result.signature ?? "no signature"}`);
      } else {
        lines.push(`${position.tokenName}: SELL gagal | ${result.error ?? "unknown error"}`);
      }
    }

    return lines;
  }

  private async autoBuy(
    telegramId: string,
    walletAddress: string,
    tokenAddress: string,
    tokenName: string,
    entryPrice: number,
    buyAmountSol: number
  ): Promise<string> {
    const amountRaw = solToLamportsRaw(buyAmountSol);
    const order = await this.trading.getOrder({
      inputMint: SOL_MINT,
      outputMint: tokenAddress,
      amountRaw,
      taker: walletAddress,
      slippageBps: env.DEFAULT_SLIPPAGE_BPS
    });

    const pending = nowPending({
      telegramId,
      side: "buy",
      inputMint: SOL_MINT,
      outputMint: tokenAddress,
      inputAmountRaw: amountRaw,
      inputLabel: `${buyAmountSol} SOL`,
      outputLabel: tokenName,
      slippageBps: env.DEFAULT_SLIPPAGE_BPS,
      order
    });

    const result: ExecuteResult = await this.trading.executePendingTrade(pending).catch((error: unknown): ExecuteResult => ({
      status: "failed" as const,
      error: error instanceof Error ? error.message : String(error),
      raw: error
    }));

    await recordTrade({
      telegramId,
      side: "buy",
      inputMint: SOL_MINT,
      outputMint: tokenAddress,
      inputAmountRaw: amountRaw,
      outputAmountRaw: result.outputAmountResult,
      expectedOutputRaw: order.outAmount,
      status: result.status,
      signature: result.signature,
      router: order.router,
      mode: order.mode,
      error: result.error
    });

    if (result.status !== "success") {
      return `${tokenName}: BUY gagal | ${result.error ?? "unknown error"}`;
    }

    const holding = await this.solana.getTokenHolding(tokenAddress, walletAddress).catch(() => null);
    const amountToken = rawToUiAmount(result.outputAmountResult ?? order.outAmount, holding?.decimals ?? 0);
    await createOpenPosition({
      telegramId,
      tokenAddress,
      tokenName,
      entryPrice,
      currentPrice: entryPrice,
      amountToken,
      amountSol: buyAmountSol
    });

    return `${tokenName}: BUY ${formatUsd(entryPrice)} | ${result.signature ?? "no signature"}`;
  }
}
