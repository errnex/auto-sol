import type { Context, Telegraf } from "telegraf";
import { env } from "../config/env.js";
import { checkDatabase } from "../db/client.js";
import {
  addWatchlistItem,
  closeOpenPositionsForToken,
  createOpenPosition,
  getDashboardCounts,
  getOrCreateUser,
  getSettings,
  listTrades,
  listScanHistory,
  listWatchlist,
  removeWatchlistItem,
  recordTrade,
  updateSettings
} from "../db/repositories.js";
import { PortfolioAgent } from "../agents/portfolioAgent.js";
import { ScannerAgent } from "../agents/scannerAgent.js";
import type { AutoTradeAgent } from "../agents/autoTradeAgent.js";
import type { AIAnalysisService } from "../services/ai/aiService.js";
import { summarizeProviderStatus } from "../services/ai/aiService.js";
import { getBestTokenPair } from "../services/data/dexscreener.js";
import { getRiskReport } from "../services/data/rugcheck.js";
import type { HeliusEnhancedTransaction, HeliusService } from "../services/helius/heliusService.js";
import { scoreToken } from "../services/scoring.js";
import type { SolanaService } from "../services/solana/solanaService.js";
import { JupiterTradingService, percentOfRaw, rawToUiAmount, SOL_MINT, solToLamportsRaw, type ExecuteResult } from "../services/trading/jupiterService.js";
import type { PendingTradeStore, PendingTrade } from "../services/trading/pendingTrades.js";
import type { ScanMode, ScoredToken } from "../types/market.js";
import {
  chunkMessage,
  compactAddress,
  escapeHtml,
  formatDuration,
  formatMarketBrief,
  formatNumber,
  formatPercent,
  formatTokenLine,
  formatUsd
} from "../utils/format.js";
import { commandPayload, parsePositiveNumber, parseSolanaAddress } from "../utils/validation.js";

interface CommandDeps {
  scanner: ScannerAgent;
  portfolio: PortfolioAgent;
  ai: AIAnalysisService;
  solana: SolanaService;
  trading: JupiterTradingService;
  pendingTrades: PendingTradeStore;
  autoTrade: AutoTradeAgent;
  helius: HeliusService;
}

async function ensureUser(ctx: Context, solana: SolanaService): Promise<string> {
  const telegramId = ctx.from?.id?.toString();
  if (!telegramId) throw new Error("Telegram user id missing");
  await getOrCreateUser(telegramId, ctx.from?.username, solana.getWalletAddress());
  return telegramId;
}

async function replyLong(ctx: Context, text: string): Promise<void> {
  for (const chunk of chunkMessage(text)) {
    await ctx.reply(chunk);
  }
}

async function replyHtmlLong(ctx: Context, html: string): Promise<void> {
  for (const chunk of chunkMessage(html)) {
    await ctx.reply(chunk, {
      parse_mode: "HTML"
    });
  }
}

function extractAiSummary(text?: string): string {
  if (!text) return "AI summary belum tersedia.";
  const summaryMatch = text.match(/SUMMARY:\s*([\s\S]*?)(?:\n[A-Z ]+:|$)/i);
  const opportunityMatch = text.match(/OPPORTUNITY:\s*([\s\S]*?)(?:\n[A-Z ]+:|$)/i);
  const riskMatch = text.match(/RISK:\s*([\s\S]*?)(?:\n[A-Z ]+:|$)/i);
  const parts = [summaryMatch?.[1], opportunityMatch?.[1], riskMatch?.[1]]
    .map((part) => part?.trim())
    .filter((part): part is string => Boolean(part));
  const joined = parts.join(" | ");
  return joined.length > 260 ? `${joined.slice(0, 257)}...` : joined || text.slice(0, 260);
}

function formatEnhancedTx(tx: HeliusEnhancedTransaction, index: number): string {
  const date = tx.timestamp ? new Date(tx.timestamp * 1000).toISOString() : "n/a";
  const signature = tx.signature ?? "n/a";
  const shortSig = signature.length > 16 ? `${signature.slice(0, 8)}...${signature.slice(-8)}` : signature;
  return [
    `${index + 1}. ${tx.type ?? "UNKNOWN"} | ${tx.source ?? "UNKNOWN"}`,
    tx.description ?? "No description",
    `Fee payer: ${tx.feePayer ?? "n/a"}`,
    `Time: ${date}`,
    `Signature: ${shortSig}`,
    signature !== "n/a" ? `Solscan: https://solscan.io/tx/${signature}` : ""
  ]
    .filter(Boolean)
    .join("\n");
}

function formatScanResultsHtml(mode: ScanMode, tokens: ScoredToken[]): string {
  if (tokens.length === 0) {
    return [
      `<b>SCAN ${escapeHtml(mode.toUpperCase())}</b>`,
      "Tidak ada kandidat yang lolos filter real-time.",
      "Tidak ada data demo yang dibuat. Longgarkan filter di .env kalau sumber data terlalu ketat."
    ].join("\n");
  }

  const lines = [`<b>SCAN ${escapeHtml(mode.toUpperCase())} - TOP ${tokens.length}</b>`, ""];
  tokens.forEach((token, index) => {
    const market = token.market;
    lines.push(
      [
        `<b>${index + 1}. ${escapeHtml(market.symbol || market.name)} - ${token.score}/100 ${escapeHtml(token.category)}</b>`,
        `Risk: <b>${escapeHtml(token.risk.level.toUpperCase())}</b> | Price: ${escapeHtml(formatUsd(market.priceUsd))}`,
        `Liq: ${escapeHtml(formatUsd(market.liquidityUsd))} | Vol24h: ${escapeHtml(formatUsd(market.volume24h))} | Tx: ${escapeHtml(
          formatNumber(market.txns24h)
        )}`,
        `AI: ${escapeHtml(extractAiSummary(token.aiSummary))}`,
        "CA:",
        `<code>${escapeHtml(market.address)}</code>`
      ].join("\n")
    );
    lines.push("");
  });
  return lines.join("\n");
}

function parseSlippage(parts: string[], fallback = env.DEFAULT_SLIPPAGE_BPS): number {
  const raw = parts[3] ?? parts[2];
  if (!raw) return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.round(parsed);
}

function formatPendingTrade(pending: PendingTrade): string {
  const expected =
    pending.outputMint === SOL_MINT
      ? `${rawToUiAmount(pending.order.outAmount, 9)} SOL`
      : `${pending.order.outAmount ?? "n/a"} raw token units`;

  return [
    `REAL TRADE ${pending.side.toUpperCase()} siap dikonfirmasi.`,
    `Code: ${pending.code}`,
    `Input: ${pending.inputLabel}`,
    `Expected Output: ${expected}`,
    `Input Mint: ${pending.inputMint}`,
    `Output Mint: ${pending.outputMint}`,
    `Router: ${pending.order.router ?? "n/a"}`,
    `Mode: ${pending.order.mode ?? "n/a"}`,
    `Slippage: ${pending.slippageBps} bps`,
    `Expires: ${pending.expiresAt.toISOString()}`,
    "",
    `Eksekusi transaksi sungguhan: /confirmtrade ${pending.code}`,
    `Batalkan: /canceltrade ${pending.code}`
  ].join("\n");
}

export function registerCommands(bot: Telegraf, deps: CommandDeps): void {
  bot.start(async (ctx) => {
    const telegramId = await ensureUser(ctx, deps.solana);
    const [settings, counts, balance] = await Promise.all([
      getSettings(telegramId),
      getDashboardCounts(telegramId),
      deps.solana.getBalanceSnapshot().catch(() => null)
    ]);

    await ctx.reply(
      [
        "Solana Meme Intelligence Agent aktif.",
        "",
        `Wallet: ${balance?.walletAddress ?? deps.solana.getWalletAddress() ?? "belum dikonfigurasi"}`,
        `SOL Balance: ${balance ? formatNumber(balance.solBalance) : "n/a"}`,
        `Total Position: ${counts.openPositions}`,
        `Total Watchlist: ${counts.watchlist}`,
        "Bot Status: live data mode",
        `Risk Setting: ${settings.riskLevel}`,
        `Buy Amount: ${settings.buyAmountSol} SOL`,
        `Take Profit: ${settings.takeProfitPercent}%`,
        `Stop Loss: ${settings.stopLossPercent}%`,
        "",
        "Gunakan /help untuk daftar command."
      ].join("\n")
    );
  });

  bot.help(async (ctx) => {
    await ctx.reply(
      [
        "COMMANDS",
        "/start - status awal wallet dan bot",
        "/balance - saldo SOL dan token holdings",
        "/position - posisi aktif",
        "/scan - scan normal",
        "/scanearly - token baru",
        "/scantrending - token trending",
        "/scanwhale - smart money / whale candidates",
        "/token [contract] - analisis token live",
        "/watchlist - lihat watchlist",
        "/addwatch [contract] - tambah watchlist",
        "/removewatch [contract] - hapus watchlist",
        "/portfolio - ringkasan portfolio",
        "/settings - lihat setting",
        "/setamount 0.05 - ubah modal per transaksi",
        "/setmaxpos 3 - ubah max posisi auto trade",
        "/settp 50 - ubah take profit",
        "/setsl 20 - ubah stop loss",
        "/setrisk low|medium|high - ubah risk level",
        "/alerts - status alert",
        "/alert on|off - aktif/nonaktif alert",
        "/history - histori scan",
        "/status - cek API, AI, database, RPC",
        "/helius - status Helius RPC/webhook",
        "/txhistory - parsed wallet transactions dari Helius",
        "/heliuswebhook - create Helius webhook untuk wallet",
        "/autotrade - auto screening + auto buy/sell satu siklus",
        "/autostatus - lihat setting auto trade",
        "/trade - status dan format command trading real",
        "/quotebuy [contract] [amount_sol] [slippage_bps]",
        "/quotesell [contract] [percent] [slippage_bps]",
        "/buy [contract] [amount_sol] [slippage_bps]",
        "/sell [contract] [percent] [slippage_bps]",
        "/confirmtrade [code] - eksekusi transaksi real",
        "/canceltrade [code] - batalkan pending trade",
        "/trades - histori trade"
      ].join("\n")
    );
  });

  bot.command("balance", async (ctx) => {
    await ensureUser(ctx, deps.solana);
    const balance = await deps.solana.getBalanceSnapshot();
    if (!balance) {
      await ctx.reply("Wallet belum dikonfigurasi. Isi WALLET_ADDRESS atau PRIVATE_KEY di .env.");
      return;
    }

    const holdings = balance.tokenHoldings.slice(0, 15).map((item, index) => `${index + 1}. ${compactAddress(item.mint)}: ${formatNumber(item.amount)}`);
    await replyLong(
      ctx,
      [
        "BALANCE",
        `Wallet: ${balance.walletAddress}`,
        `SOL Balance: ${formatNumber(balance.solBalance)}`,
        `USD Value: ${balance.usdValue === null ? "n/a" : formatUsd(balance.usdValue)}`,
        `SOL Price: ${balance.solUsdPrice === null ? "n/a" : formatUsd(balance.solUsdPrice)}`,
        `Token Holdings: ${balance.tokenHoldings.length}`,
        holdings.length ? holdings.join("\n") : "Tidak ada token holding yang terbaca.",
        `Last Update: ${balance.updatedAt.toISOString()}`
      ].join("\n")
    );
  });

  bot.command("position", async (ctx) => {
    const telegramId = await ensureUser(ctx, deps.solana);
    const views = await deps.portfolio.getOpenPositionViews(telegramId);
    if (views.length === 0) {
      await ctx.reply("Tidak ada posisi aktif di database.");
      return;
    }

    await replyLong(
      ctx,
      views
        .map((view, index) =>
          [
            `${index + 1}. ${view.position.tokenName}`,
            `Entry: ${formatUsd(Number(view.position.entryPrice))}`,
            `Current: ${formatUsd(view.currentPrice)}`,
            `PnL: ${formatPercent(view.profitLossPercent)}`,
            `Duration: ${formatDuration(view.position.openedAt)}`,
            `Status: ${view.position.status}`,
            `CA: ${view.position.tokenAddress}`
          ].join("\n")
        )
        .join("\n\n")
    );
  });

  async function runScanCommand(ctx: Context, mode: ScanMode): Promise<void> {
    const telegramId = await ensureUser(ctx, deps.solana);
    try {
      await ctx.reply(`Menjalankan scan ${mode} dengan data real-time...`);
      const tokens = await deps.scanner.scan(telegramId, mode);
      await replyHtmlLong(ctx, formatScanResultsHtml(mode, tokens));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await ctx.reply(
        [
          `SCAN ${mode.toUpperCase()} GAGAL`,
          message,
          "",
          "Coba lagi beberapa menit lagi atau cek:",
          "- GMGN/DexScreener sedang normal",
          "- GMGN_API_KEY jika endpoint butuh key",
          "- Filter scan tidak terlalu ketat"
        ].join("\n")
      );
    }
  }

  bot.command("scan", async (ctx) => {
    await runScanCommand(ctx, "normal");
  });

  bot.command("scanearly", async (ctx) => {
    await runScanCommand(ctx, "early");
  });

  bot.command("scantrending", async (ctx) => {
    await runScanCommand(ctx, "trending");
  });

  bot.command("scanwhale", async (ctx) => {
    await runScanCommand(ctx, "whale");
  });

  bot.command("autotrade", async (ctx) => {
    const telegramId = await ensureUser(ctx, deps.solana);

    try {
      await ctx.reply("Auto trade cycle dimulai. Bot akan cek TP/SL, scan kandidat, lalu buy otomatis sesuai setting.");
      const result = await deps.autoTrade.runCycle(telegramId);
      await replyLong(ctx, result);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await ctx.reply(
        [
          "AUTO TRADE GAGAL",
          message,
          "",
          "Cek cepat:",
          "- TRADING_ENABLED=true",
          "- JUPITER_API_KEY sudah diisi",
          "- PRIVATE_KEY valid",
          "- WALLET_ADDRESS cocok dengan PRIVATE_KEY",
          "- Wallet punya SOL untuk trade dan fee"
        ].join("\n")
      );
    }
  });

  bot.command("autostatus", async (ctx) => {
    const telegramId = await ensureUser(ctx, deps.solana);
    await ctx.reply(await deps.autoTrade.status(telegramId));
  });

  bot.command("trade", async (ctx) => {
    await ensureUser(ctx, deps.solana);
    const wallet = deps.solana.getWalletAddress();
    await ctx.reply(
      [
        "REAL TRADING STATUS",
        `Trading Enabled: ${env.TRADING_ENABLED ? "true" : "false"}`,
        `Jupiter API Key: ${env.JUPITER_API_KEY ? "configured" : "missing"}`,
        `Wallet: ${wallet ?? "belum dikonfigurasi"}`,
        `Max Trade: ${env.MAX_TRADE_SOL} SOL`,
        `Min SOL Reserve: ${env.MIN_SOL_RESERVE} SOL`,
        `Default Slippage: ${env.DEFAULT_SLIPPAGE_BPS} bps`,
        `Auto Min Score: ${env.AUTO_TRADE_MIN_SCORE}`,
        `Auto Scan Mode: ${env.AUTO_TRADE_SCAN_MODE}`,
        `Signer Wallet: ${wallet ?? "belum dikonfigurasi"}`,
        "",
        "Commands:",
        "/quotebuy [contract] [amount_sol] [slippage_bps]",
        "/quotesell [contract] [percent] [slippage_bps]",
        "/buy [contract] [amount_sol] [slippage_bps]",
        "/sell [contract] [percent] [slippage_bps]",
        "/confirmtrade [code]",
        "/canceltrade [code]",
        "/trades",
        "",
        "Catatan: /buy dan /sell membuat pending trade. Transaksi real baru dikirim setelah /confirmtrade.",
        "Transaksi ditandatangani oleh wallet PRIVATE_KEY/WALLET_ADDRESS, bukan oleh Telegram bot."
      ].join("\n")
    );
  });

  bot.command("quotebuy", async (ctx) => {
    await ensureUser(ctx, deps.solana);
    const [tokenRaw, amountRaw, slippageRaw] = commandPayload(ctx.message?.text).split(/\s+/);
    const tokenAddress = parseSolanaAddress(tokenRaw ?? "");
    const slippageBps = slippageRaw ? Math.round(Number(slippageRaw)) : env.DEFAULT_SLIPPAGE_BPS;

    if (!tokenAddress || !amountRaw || !Number.isFinite(slippageBps)) {
      await ctx.reply("Format: /quotebuy [contract] [amount_sol] [slippage_bps]");
      return;
    }

    const keypair = await deps.trading.assertReady();

    const amountSol = parsePositiveNumber(amountRaw);
    if (amountSol === null) {
      await ctx.reply("Amount SOL tidak valid.");
      return;
    }
    if (amountSol > env.MAX_TRADE_SOL) {
      await ctx.reply(`Trade ditolak: amount melebihi MAX_TRADE_SOL (${env.MAX_TRADE_SOL} SOL).`);
      return;
    }
    const solBalance = await deps.solana.getSolBalance(keypair.publicKey.toBase58());
    if (solBalance - amountSol < env.MIN_SOL_RESERVE) {
      await ctx.reply(`Trade ditolak: sisakan minimal ${env.MIN_SOL_RESERVE} SOL setelah buy.`);
      return;
    }
    const order = await deps.trading.getOrder({
      inputMint: SOL_MINT,
      outputMint: tokenAddress,
      amountRaw: solToLamportsRaw(amountSol),
      taker: keypair.publicKey.toBase58(),
      slippageBps
    });
    await ctx.reply(
      [
        "QUOTE BUY",
        `Input: ${amountSol} SOL`,
        `Expected Output Raw: ${order.outAmount ?? "n/a"}`,
        `Router: ${order.router ?? "n/a"}`,
        `Mode: ${order.mode ?? "n/a"}`,
        `Slippage: ${order.slippageBps ?? slippageBps} bps`,
        `Request ID: ${order.requestId || "n/a"}`,
        "Ini hanya quote. Untuk membuat pending trade gunakan /buy."
      ].join("\n")
    );
  });

  bot.command("quotesell", async (ctx) => {
    await ensureUser(ctx, deps.solana);
    const [tokenRaw, amountRaw, slippageRaw] = commandPayload(ctx.message?.text).split(/\s+/);
    const tokenAddress = parseSolanaAddress(tokenRaw ?? "");
    const slippageBps = slippageRaw ? Math.round(Number(slippageRaw)) : env.DEFAULT_SLIPPAGE_BPS;

    if (!tokenAddress || !amountRaw || !Number.isFinite(slippageBps)) {
      await ctx.reply("Format: /quotesell [contract] [percent] [slippage_bps]");
      return;
    }

    const keypair = await deps.trading.assertReady();

    const percent = parsePositiveNumber(amountRaw);
    if (percent === null || percent > 100) {
      await ctx.reply("Percent sell harus > 0 dan <= 100.");
      return;
    }
    const holding = await deps.solana.getTokenHolding(tokenAddress, keypair.publicKey.toBase58());
    if (!holding || BigInt(holding.amountRaw) <= 0n) {
      await ctx.reply("Token balance tidak ditemukan di wallet trading.");
      return;
    }
    const inputAmountRaw = percentOfRaw(holding.amountRaw, percent);
    if (BigInt(inputAmountRaw) <= 0n) {
      await ctx.reply("Amount sell terlalu kecil.");
      return;
    }
    const order = await deps.trading.getOrder({
      inputMint: tokenAddress,
      outputMint: SOL_MINT,
      amountRaw: inputAmountRaw,
      taker: keypair.publicKey.toBase58(),
      slippageBps
    });
    await ctx.reply(
      [
        "QUOTE SELL",
        `Input: ${percent}% (${rawToUiAmount(inputAmountRaw, holding.decimals)} token)`,
        `Expected Output: ${rawToUiAmount(order.outAmount, 9)} SOL`,
        `Router: ${order.router ?? "n/a"}`,
        `Mode: ${order.mode ?? "n/a"}`,
        `Slippage: ${order.slippageBps ?? slippageBps} bps`,
        `Request ID: ${order.requestId || "n/a"}`,
        "Ini hanya quote. Untuk membuat pending trade gunakan /sell."
      ].join("\n")
    );
  });

  bot.command("buy", async (ctx) => {
    const telegramId = await ensureUser(ctx, deps.solana);
    const [tokenRaw, amountRaw, slippageRaw] = commandPayload(ctx.message?.text).split(/\s+/);
    const tokenAddress = parseSolanaAddress(tokenRaw ?? "");
    const amountSol = parsePositiveNumber(amountRaw ?? "");
    const slippageBps = slippageRaw ? Math.round(Number(slippageRaw)) : env.DEFAULT_SLIPPAGE_BPS;

    if (!tokenAddress || amountSol === null || !Number.isFinite(slippageBps)) {
      await ctx.reply("Format: /buy [contract] [amount_sol] [slippage_bps]");
      return;
    }
    if (amountSol > env.MAX_TRADE_SOL) {
      await ctx.reply(`Trade ditolak: amount melebihi MAX_TRADE_SOL (${env.MAX_TRADE_SOL} SOL).`);
      return;
    }

    const keypair = await deps.trading.assertReady();
    const solBalance = await deps.solana.getSolBalance(keypair.publicKey.toBase58());
    if (solBalance - amountSol < env.MIN_SOL_RESERVE) {
      await ctx.reply(`Trade ditolak: sisakan minimal ${env.MIN_SOL_RESERVE} SOL setelah buy.`);
      return;
    }

    const market = await getBestTokenPair(tokenAddress).catch(() => null);
    const risk = await getRiskReport(tokenAddress).catch(() => null);
    const order = await deps.trading.getOrder({
      inputMint: SOL_MINT,
      outputMint: tokenAddress,
      amountRaw: solToLamportsRaw(amountSol),
      taker: keypair.publicKey.toBase58(),
      slippageBps
    });
    if (!order.transaction) {
      await ctx.reply("Jupiter tidak mengembalikan transaction untuk order ini. Trade tidak dibuat.");
      return;
    }

    const pending = deps.pendingTrades.create({
      telegramId,
      side: "buy",
      inputMint: SOL_MINT,
      outputMint: tokenAddress,
      inputAmountRaw: solToLamportsRaw(amountSol),
      inputLabel: `${amountSol} SOL`,
      outputLabel: market ? `${market.name} (${market.symbol})` : tokenAddress,
      slippageBps,
      order
    });

    await ctx.reply(
      [
        formatPendingTrade(pending),
        "",
        `DexScreener: ${market ? `${market.name} (${market.symbol}) | Liq ${formatUsd(market.liquidityUsd)} | Vol24h ${formatUsd(market.volume24h)}` : "n/a"}`,
        `RugCheck: ${risk ? `${risk.level.toUpperCase()} ${risk.warnings.length ? risk.warnings.join("; ") : ""}` : "n/a"}`
      ].join("\n")
    );
  });

  bot.command("sell", async (ctx) => {
    const telegramId = await ensureUser(ctx, deps.solana);
    const [tokenRaw, percentRaw, slippageRaw] = commandPayload(ctx.message?.text).split(/\s+/);
    const tokenAddress = parseSolanaAddress(tokenRaw ?? "");
    const percent = parsePositiveNumber(percentRaw ?? "");
    const slippageBps = slippageRaw ? Math.round(Number(slippageRaw)) : env.DEFAULT_SLIPPAGE_BPS;

    if (!tokenAddress || percent === null || percent > 100 || !Number.isFinite(slippageBps)) {
      await ctx.reply("Format: /sell [contract] [percent] [slippage_bps]");
      return;
    }

    const keypair = await deps.trading.assertReady();
    const holding = await deps.solana.getTokenHolding(tokenAddress, keypair.publicKey.toBase58());
    if (!holding || BigInt(holding.amountRaw) <= 0n) {
      await ctx.reply("Token balance tidak ditemukan di wallet trading.");
      return;
    }
    const inputAmountRaw = percentOfRaw(holding.amountRaw, percent);
    if (BigInt(inputAmountRaw) <= 0n) {
      await ctx.reply("Amount sell terlalu kecil.");
      return;
    }

    const market = await getBestTokenPair(tokenAddress).catch(() => null);
    const order = await deps.trading.getOrder({
      inputMint: tokenAddress,
      outputMint: SOL_MINT,
      amountRaw: inputAmountRaw,
      taker: keypair.publicKey.toBase58(),
      slippageBps
    });
    if (!order.transaction) {
      await ctx.reply("Jupiter tidak mengembalikan transaction untuk order ini. Trade tidak dibuat.");
      return;
    }

    const pending = deps.pendingTrades.create({
      telegramId,
      side: "sell",
      inputMint: tokenAddress,
      outputMint: SOL_MINT,
      inputAmountRaw,
      inputLabel: `${percent}% (${rawToUiAmount(inputAmountRaw, holding.decimals)} token)`,
      outputLabel: "SOL",
      slippageBps,
      closePositionOnSuccess: percent >= 99,
      order
    });

    await ctx.reply(
      [
        formatPendingTrade(pending),
        "",
        `Token: ${market ? `${market.name} (${market.symbol})` : tokenAddress}`,
        `Wallet Balance: ${formatNumber(holding.amount)} token`
      ].join("\n")
    );
  });

  bot.command("confirmtrade", async (ctx) => {
    const telegramId = await ensureUser(ctx, deps.solana);
    const code = commandPayload(ctx.message?.text).toUpperCase();
    if (!code) {
      await ctx.reply("Format: /confirmtrade [code]");
      return;
    }

    const pending = deps.pendingTrades.consume(code, telegramId);
    if (!pending) {
      await ctx.reply("Pending trade tidak ditemukan atau sudah expired.");
      return;
    }

    await ctx.reply("Mengirim transaksi real ke Jupiter/Solana. Tunggu hasil konfirmasi...");
    const result: ExecuteResult = await deps.trading.executePendingTrade(pending).catch((error: unknown): ExecuteResult => ({
      status: "failed" as const,
      error: error instanceof Error ? error.message : String(error),
      raw: error
    }));

    await recordTrade({
      telegramId,
      side: pending.side,
      inputMint: pending.inputMint,
      outputMint: pending.outputMint,
      inputAmountRaw: pending.inputAmountRaw,
      outputAmountRaw: result.outputAmountResult,
      expectedOutputRaw: pending.order.outAmount,
      status: result.status,
      signature: result.signature,
      router: pending.order.router,
      mode: pending.order.mode,
      error: result.error
    });

    if (result.status === "success") {
      const marketMint = pending.side === "buy" ? pending.outputMint : pending.inputMint;
      const market = await getBestTokenPair(marketMint).catch(() => null);

      if (pending.side === "buy") {
        const holding = await deps.solana.getTokenHolding(pending.outputMint).catch(() => null);
        const amountToken = rawToUiAmount(result.outputAmountResult ?? pending.order.outAmount, holding?.decimals ?? 0);
        await createOpenPosition({
          telegramId,
          tokenAddress: pending.outputMint,
          tokenName: market?.name ?? pending.outputLabel,
          entryPrice: market?.priceUsd ?? 0,
          currentPrice: market?.priceUsd ?? 0,
          amountToken,
          amountSol: Number(pending.inputAmountRaw) / 1_000_000_000
        }).catch(() => undefined);
      }

      if (pending.side === "sell" && pending.closePositionOnSuccess && market?.priceUsd !== undefined) {
        await closeOpenPositionsForToken(telegramId, pending.inputMint, market.priceUsd).catch(() => undefined);
      }
    }

    await ctx.reply(
      [
        result.status === "success" ? "TRADE SUCCESS" : "TRADE FAILED",
        `Side: ${pending.side.toUpperCase()}`,
        `Input: ${pending.inputLabel}`,
        `Output Raw: ${result.outputAmountResult ?? "n/a"}`,
        `Signature: ${result.signature ?? "n/a"}`,
        result.signature ? `Solscan: https://solscan.io/tx/${result.signature}` : "",
        result.error ? `Error: ${result.error}` : ""
      ]
        .filter(Boolean)
        .join("\n")
    );
  });

  bot.command("canceltrade", async (ctx) => {
    const telegramId = await ensureUser(ctx, deps.solana);
    const code = commandPayload(ctx.message?.text).toUpperCase();
    if (!code) {
      await ctx.reply("Format: /canceltrade [code]");
      return;
    }
    await ctx.reply(deps.pendingTrades.cancel(code, telegramId) ? "Pending trade dibatalkan." : "Pending trade tidak ditemukan.");
  });

  bot.command("trades", async (ctx) => {
    const telegramId = await ensureUser(ctx, deps.solana);
    const rows = await listTrades(telegramId, 10);
    if (rows.length === 0) {
      await ctx.reply("Belum ada trade history.");
      return;
    }
    await replyLong(
      ctx,
      rows
        .map((trade, index) =>
          [
            `${index + 1}. ${trade.side.toUpperCase()} ${trade.status.toUpperCase()}`,
            `Input: ${trade.inputAmountRaw} raw`,
            `Output: ${trade.outputAmountRaw ?? "n/a"} raw`,
            `Input Mint: ${trade.inputMint}`,
            `Output Mint: ${trade.outputMint}`,
            `Signature: ${trade.signature ?? "n/a"}`,
            `At: ${trade.createdAt.toISOString()}`
          ].join("\n")
        )
        .join("\n\n")
    );
  });

  bot.command("token", async (ctx) => {
    const telegramId = await ensureUser(ctx, deps.solana);
    const address = parseSolanaAddress(commandPayload(ctx.message?.text));
    if (!address) {
      await ctx.reply("Format: /token [contract Solana]");
      return;
    }

    const market = await getBestTokenPair(address);
    if (!market) {
      await ctx.reply("Token tidak ditemukan di DexScreener untuk chain Solana.");
      return;
    }

    const risk = await getRiskReport(address);
    const scored = { market, risk, ...scoreToken(market, risk) };
    const ai = await deps.ai.analyzeToken(scored);
    await addWatchlistItem({
      telegramId,
      tokenAddress: market.address,
      tokenName: market.name,
      tokenSymbol: market.symbol,
      score: scored.score,
      lastPrice: market.priceUsd
    }).catch(() => undefined);

    await replyLong(
      ctx,
      [
        formatMarketBrief(market),
        `Risk Score: ${scored.score}/100 (${scored.category})`,
        `Risk Level: ${risk.level.toUpperCase()}`,
        `Warnings: ${risk.warnings.length ? risk.warnings.join("; ") : "none"}`,
        `AI Provider: ${ai.provider}`,
        "",
        ai.text
      ].join("\n")
    );
  });

  bot.command("watchlist", async (ctx) => {
    const telegramId = await ensureUser(ctx, deps.solana);
    const rows = await listWatchlist(telegramId);
    if (rows.length === 0) {
      await ctx.reply("Watchlist kosong.");
      return;
    }
    await replyLong(
      ctx,
      rows
        .map(
          (item, index) =>
            `${index + 1}. ${item.tokenName} (${item.tokenSymbol ?? "n/a"})\nScore: ${item.score}/100 | Last Price: ${
              item.lastPrice ? formatUsd(Number(item.lastPrice)) : "n/a"
            }\nCA: ${item.tokenAddress}`
        )
        .join("\n\n")
    );
  });

  bot.command("addwatch", async (ctx) => {
    const telegramId = await ensureUser(ctx, deps.solana);
    const address = parseSolanaAddress(commandPayload(ctx.message?.text));
    if (!address) {
      await ctx.reply("Format: /addwatch [contract Solana]");
      return;
    }
    const market = await getBestTokenPair(address);
    if (!market) {
      await ctx.reply("Token tidak ditemukan di DexScreener.");
      return;
    }
    const risk = await getRiskReport(address);
    const scored = scoreToken(market, risk);
    await addWatchlistItem({
      telegramId,
      tokenAddress: market.address,
      tokenName: market.name,
      tokenSymbol: market.symbol,
      score: scored.score,
      lastPrice: market.priceUsd
    });
    await ctx.reply(`Ditambahkan ke watchlist: ${market.name} (${market.symbol}) | Score ${scored.score}/100`);
  });

  bot.command("removewatch", async (ctx) => {
    const telegramId = await ensureUser(ctx, deps.solana);
    const address = parseSolanaAddress(commandPayload(ctx.message?.text));
    if (!address) {
      await ctx.reply("Format: /removewatch [contract Solana]");
      return;
    }
    const removed = await removeWatchlistItem(telegramId, address);
    await ctx.reply(removed > 0 ? "Token dihapus dari watchlist." : "Token tidak ada di watchlist.");
  });

  bot.command("portfolio", async (ctx) => {
    const telegramId = await ensureUser(ctx, deps.solana);
    const summary = await deps.portfolio.getPortfolioSummary(telegramId);
    await ctx.reply(
      [
        "PORTFOLIO",
        `Total Position: ${summary.totalPositions}`,
        `Open Position: ${summary.openPositions}`,
        `Total Value: ${formatUsd(summary.totalValueUsd)}`,
        `Total Profit %: ${formatPercent(summary.totalProfitPercent)}`,
        `Total Loss %: ${formatPercent(summary.totalLossPercent)}`,
        `Win Rate: ${formatPercent(summary.winRate)}`
      ].join("\n")
    );
  });

  bot.command("settings", async (ctx) => {
    const telegramId = await ensureUser(ctx, deps.solana);
    const settings = await getSettings(telegramId);
    await ctx.reply(
      [
        "SETTINGS",
        `Buy Amount: ${settings.buyAmountSol} SOL`,
        `Take Profit: ${settings.takeProfitPercent}%`,
        `Stop Loss: ${settings.stopLossPercent}%`,
        `Max Open Positions: ${settings.maxOpenPositions}`,
        `Max Daily Loss: ${settings.maxDailyLoss}`,
        `Risk Level: ${settings.riskLevel}`,
        `Alerts: ${settings.alertsEnabled ? "on" : "off"}`
      ].join("\n")
    );
  });

  bot.command("setamount", async (ctx) => {
    const telegramId = await ensureUser(ctx, deps.solana);
    const value = parsePositiveNumber(commandPayload(ctx.message?.text));
    if (value === null) {
      await ctx.reply("Format: /setamount 0.05");
      return;
    }
    const updated = await updateSettings(telegramId, { buyAmountSol: value.toString() });
    await ctx.reply(`Buy amount diubah ke ${updated.buyAmountSol} SOL.`);
  });

  bot.command("setmaxpos", async (ctx) => {
    const telegramId = await ensureUser(ctx, deps.solana);
    const value = parsePositiveNumber(commandPayload(ctx.message?.text));
    if (value === null) {
      await ctx.reply("Format: /setmaxpos 3");
      return;
    }
    await updateSettings(telegramId, { maxOpenPositions: Math.max(1, Math.round(value)) });
    await ctx.reply(`Max open positions diubah ke ${Math.max(1, Math.round(value))}.`);
  });

  bot.command("settp", async (ctx) => {
    const telegramId = await ensureUser(ctx, deps.solana);
    const value = parsePositiveNumber(commandPayload(ctx.message?.text));
    if (value === null) {
      await ctx.reply("Format: /settp 50");
      return;
    }
    await updateSettings(telegramId, { takeProfitPercent: Math.round(value) });
    await ctx.reply(`Take profit diubah ke ${Math.round(value)}%.`);
  });

  bot.command("setsl", async (ctx) => {
    const telegramId = await ensureUser(ctx, deps.solana);
    const value = parsePositiveNumber(commandPayload(ctx.message?.text));
    if (value === null) {
      await ctx.reply("Format: /setsl 20");
      return;
    }
    await updateSettings(telegramId, { stopLossPercent: Math.round(value) });
    await ctx.reply(`Stop loss diubah ke ${Math.round(value)}%.`);
  });

  bot.command("setrisk", async (ctx) => {
    const telegramId = await ensureUser(ctx, deps.solana);
    const value = commandPayload(ctx.message?.text).toLowerCase();
    if (!["low", "medium", "high"].includes(value)) {
      await ctx.reply("Format: /setrisk low|medium|high");
      return;
    }
    await updateSettings(telegramId, { riskLevel: value as "low" | "medium" | "high" });
    await ctx.reply(`Risk level diubah ke ${value}.`);
  });

  bot.command("alerts", async (ctx) => {
    const telegramId = await ensureUser(ctx, deps.solana);
    const settings = await getSettings(telegramId);
    await ctx.reply(`Alerts: ${settings.alertsEnabled ? "on" : "off"}\nCron: aktif dari server sesuai ALERT_CRON.`);
  });

  bot.command("alert", async (ctx) => {
    const telegramId = await ensureUser(ctx, deps.solana);
    const value = commandPayload(ctx.message?.text).toLowerCase();
    if (!["on", "off"].includes(value)) {
      await ctx.reply("Format: /alert on atau /alert off");
      return;
    }
    await updateSettings(telegramId, { alertsEnabled: value === "on" });
    await ctx.reply(`Alert ${value === "on" ? "diaktifkan" : "dinonaktifkan"}.`);
  });

  bot.command("history", async (ctx) => {
    const telegramId = await ensureUser(ctx, deps.solana);
    const rows = await listScanHistory(telegramId, 10);
    if (rows.length === 0) {
      await ctx.reply("Belum ada histori scan.");
      return;
    }
    await replyLong(
      ctx,
      rows
        .map((row, index) => `${index + 1}. ${row.tokenName}\nScore: ${row.score}/100\nCA: ${row.tokenAddress}\nAt: ${row.createdAt.toISOString()}`)
        .join("\n\n")
    );
  });

  bot.command("helius", async (ctx) => {
    await ensureUser(ctx, deps.solana);
    await ctx.reply(
      [
        "HELIUS STATUS",
        `API Key: ${deps.helius.isConfigured() ? "configured" : "missing"}`,
        `Use Helius RPC: ${env.USE_HELIUS_RPC ? "true" : "false"}`,
        `Active RPC Provider: ${deps.solana.getRpcProviderName()}`,
        `RPC URL: ${deps.solana.getRpcUrlForStatus()}`,
        `Enhanced Base URL: ${env.HELIUS_BASE_URL}`,
        `Webhook URL: ${env.HELIUS_WEBHOOK_URL ? "configured" : "missing"}`,
        "",
        "Commands:",
        "/txhistory",
        "/heliuswebhook"
      ].join("\n")
    );
  });

  bot.command("txhistory", async (ctx) => {
    await ensureUser(ctx, deps.solana);
    const payload = commandPayload(ctx.message?.text);
    const requestedAddress = payload ? parseSolanaAddress(payload) : null;
    const walletAddress = requestedAddress ?? deps.solana.getWalletAddress();

    if (!walletAddress) {
      await ctx.reply("Wallet belum dikonfigurasi. Isi WALLET_ADDRESS atau PRIVATE_KEY di .env.");
      return;
    }

    if (!deps.helius.isConfigured()) {
      await ctx.reply("HELIUS_API_KEY belum diisi. Isi Helius key untuk parsed transaction history.");
      return;
    }

    const transactions = await deps.helius.getTransactionsByAddress(walletAddress, 5);
    if (transactions.length === 0) {
      await ctx.reply("Tidak ada parsed transaction history dari Helius untuk wallet ini.");
      return;
    }

    await replyLong(
      ctx,
      [`TX HISTORY - ${walletAddress}`, "", ...transactions.map((tx, index) => formatEnhancedTx(tx, index))].join("\n\n")
    );
  });

  bot.command("heliuswebhook", async (ctx) => {
    await ensureUser(ctx, deps.solana);
    const walletAddress = deps.solana.getWalletAddress();

    if (!walletAddress) {
      await ctx.reply("Wallet belum dikonfigurasi. Isi WALLET_ADDRESS atau PRIVATE_KEY di .env.");
      return;
    }

    if (!deps.helius.isConfigured()) {
      await ctx.reply("HELIUS_API_KEY belum diisi.");
      return;
    }

    if (!env.HELIUS_WEBHOOK_URL) {
      await ctx.reply(
        [
          "HELIUS_WEBHOOK_URL belum diisi.",
          "Webhook butuh URL publik HTTPS yang menerima POST dari Helius.",
          "Kalau belum punya server webhook, gunakan /txhistory dulu untuk parsed wallet tracking."
        ].join("\n")
      );
      return;
    }

    const webhook = await deps.helius.createWalletWebhook(walletAddress);
    await ctx.reply(
      [
        "HELIUS WEBHOOK CREATED",
        `Webhook ID: ${webhook.webhookID ?? "n/a"}`,
        `URL: ${webhook.webhookURL ?? env.HELIUS_WEBHOOK_URL}`,
        `Wallet: ${walletAddress}`,
        `Type: ${webhook.webhookType ?? "enhanced"}`,
        `Active: ${webhook.active ?? "unknown"}`
      ].join("\n")
    );
  });

  bot.command("status", async (ctx) => {
    await ensureUser(ctx, deps.solana);
    const [dbOk, rpcOk, dexOk, heliusOk] = await Promise.allSettled([
      checkDatabase(),
      deps.solana.checkRpc(),
      getBestTokenPair("So11111111111111111111111111111111111111112"),
      deps.helius.check()
    ]);

    await ctx.reply(
      [
        "STATUS",
        `Database: ${dbOk.status === "fulfilled" ? "ok" : "failed"}`,
        `RPC: ${rpcOk.status === "fulfilled" ? "ok" : "failed"}`,
        `RPC Provider: ${deps.solana.getRpcProviderName()}`,
        `DexScreener: ${dexOk.status === "fulfilled" && dexOk.value ? "ok" : "failed"}`,
        `Helius: ${heliusOk.status === "fulfilled" && heliusOk.value ? "ok" : deps.helius.isConfigured() ? "failed" : "missing key"}`,
        `Jupiter Trading: ${deps.trading.isConfigured() ? "enabled/configured" : "disabled or missing key"}`,
        "",
        "AI Providers:",
        summarizeProviderStatus(deps.ai.getStatus())
      ].join("\n")
    );
  });
}
