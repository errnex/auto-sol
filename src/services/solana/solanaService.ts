import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";
import bs58 from "bs58";
import { env } from "../../config/env.js";
import { getSolUsdPrice } from "../data/dexscreener.js";

const TOKEN_PROGRAM_ID = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");

function resolveRpcUrl(): string {
  if (env.USE_HELIUS_RPC && env.HELIUS_API_KEY) {
    return env.HELIUS_RPC_URL ?? `https://mainnet.helius-rpc.com/?api-key=${env.HELIUS_API_KEY}`;
  }
  return env.SOLANA_RPC_URL;
}

export interface TokenHolding {
  mint: string;
  amount: number;
  amountRaw: string;
  decimals: number;
}

export interface BalanceSnapshot {
  walletAddress: string;
  solBalance: number;
  solUsdPrice: number | null;
  usdValue: number | null;
  tokenHoldings: TokenHolding[];
  updatedAt: Date;
}

export class SolanaService {
  private connection = new Connection(resolveRpcUrl(), "confirmed");
  private cachedKeypair?: Keypair;

  getRpcProviderName(): string {
    return env.USE_HELIUS_RPC && env.HELIUS_API_KEY ? "helius" : "solana-rpc";
  }

  getRpcUrlForStatus(): string {
    const url = resolveRpcUrl();
    return env.HELIUS_API_KEY ? url.replace(env.HELIUS_API_KEY, "[redacted]") : url;
  }

  getWalletAddress(): string | null {
    if (env.WALLET_ADDRESS) return env.WALLET_ADDRESS;
    const keypair = this.getKeypair();
    return keypair?.publicKey.toBase58() ?? null;
  }

  async getBalanceSnapshot(): Promise<BalanceSnapshot | null> {
    const walletAddress = this.getWalletAddress();
    if (!walletAddress) return null;

    const owner = new PublicKey(walletAddress);
    const [balanceLamports, tokenAccounts, solUsdPrice] = await Promise.all([
      this.connection.getBalance(owner),
      this.connection.getParsedTokenAccountsByOwner(owner, { programId: TOKEN_PROGRAM_ID }),
      getSolUsdPrice()
    ]);

    const tokenHoldings = tokenAccounts.value
      .map((account): TokenHolding | null => {
        const parsed = account.account.data.parsed as {
          info?: { mint?: string; tokenAmount?: { amount?: string; uiAmount?: number; decimals?: number } };
        };
        const amount = parsed.info?.tokenAmount?.uiAmount ?? 0;
        const mint = parsed.info?.mint;
        if (!mint || amount <= 0) return null;
        return {
          mint,
          amount,
          amountRaw: parsed.info?.tokenAmount?.amount ?? "0",
          decimals: parsed.info?.tokenAmount?.decimals ?? 0
        };
      })
      .filter((item): item is TokenHolding => item !== null);

    const solBalance = balanceLamports / LAMPORTS_PER_SOL;
    return {
      walletAddress,
      solBalance,
      solUsdPrice,
      usdValue: solUsdPrice === null ? null : solBalance * solUsdPrice,
      tokenHoldings,
      updatedAt: new Date()
    };
  }

  async checkRpc(): Promise<boolean> {
    await this.connection.getSlot("confirmed");
    return true;
  }

  async getSolBalance(walletAddress?: string): Promise<number> {
    const address = walletAddress ?? this.getWalletAddress();
    if (!address) return 0;
    return (await this.connection.getBalance(new PublicKey(address))) / LAMPORTS_PER_SOL;
  }

  async getTokenHolding(mint: string, walletAddress?: string): Promise<TokenHolding | null> {
    const address = walletAddress ?? this.getWalletAddress();
    if (!address) return null;
    const owner = new PublicKey(address);
    const accounts = await this.connection.getParsedTokenAccountsByOwner(owner, { programId: TOKEN_PROGRAM_ID });

    for (const account of accounts.value) {
      const parsed = account.account.data.parsed as {
        info?: { mint?: string; tokenAmount?: { amount?: string; uiAmount?: number; decimals?: number } };
      };
      if (parsed.info?.mint !== mint) continue;
      return {
        mint,
        amount: parsed.info.tokenAmount?.uiAmount ?? 0,
        amountRaw: parsed.info.tokenAmount?.amount ?? "0",
        decimals: parsed.info.tokenAmount?.decimals ?? 0
      };
    }

    return null;
  }

  requireTradingKeypair(): Keypair {
    const keypair = this.getKeypair();
    if (!keypair) throw new Error("PRIVATE_KEY wajib diisi untuk real trading.");
    if (env.WALLET_ADDRESS && env.WALLET_ADDRESS !== keypair.publicKey.toBase58()) {
      throw new Error("WALLET_ADDRESS tidak sama dengan public key dari PRIVATE_KEY. Perbaiki .env agar tidak trading dari wallet yang salah.");
    }
    return keypair;
  }

  private getKeypair(): Keypair | null {
    if (!env.PRIVATE_KEY) return null;
    if (this.cachedKeypair) return this.cachedKeypair;

    const raw = env.PRIVATE_KEY.trim();
    let secret: Uint8Array;

    if (raw.startsWith("[")) {
      secret = Uint8Array.from(JSON.parse(raw) as number[]);
    } else if (raw.includes(",")) {
      secret = Uint8Array.from(raw.split(",").map((part) => Number(part.trim())));
    } else {
      try {
        secret = bs58.decode(raw);
      } catch {
        secret = Uint8Array.from(Buffer.from(raw, "base64"));
      }
    }

    this.cachedKeypair = Keypair.fromSecretKey(secret);
    return this.cachedKeypair;
  }
}
