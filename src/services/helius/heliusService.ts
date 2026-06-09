import axios, { type AxiosInstance } from "axios";
import { env } from "../../config/env.js";

export interface HeliusEnhancedTransaction {
  signature?: string;
  type?: string;
  source?: string;
  description?: string;
  fee?: number;
  feePayer?: string;
  timestamp?: number;
  tokenTransfers?: Array<{
    mint?: string;
    tokenAmount?: number;
    fromUserAccount?: string;
    toUserAccount?: string;
  }>;
  nativeTransfers?: Array<{
    amount?: number;
    fromUserAccount?: string;
    toUserAccount?: string;
  }>;
}

export interface HeliusWebhookResponse {
  webhookID?: string;
  webhookURL?: string;
  accountAddresses?: string[];
  transactionTypes?: string[];
  webhookType?: string;
  active?: boolean;
}

export class HeliusService {
  private client: AxiosInstance;

  constructor() {
    this.client = axios.create({
      baseURL: env.HELIUS_BASE_URL,
      timeout: env.HTTP_TIMEOUT_MS,
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json"
      }
    });
  }

  isConfigured(): boolean {
    return Boolean(env.HELIUS_API_KEY);
  }

  rpcUrl(): string | null {
    if (!env.HELIUS_API_KEY) return null;
    return env.HELIUS_RPC_URL ?? `https://mainnet.helius-rpc.com/?api-key=${env.HELIUS_API_KEY}`;
  }

  async check(): Promise<boolean> {
    if (!env.HELIUS_API_KEY) return false;
    await this.client.get("/v0/addresses/So11111111111111111111111111111111111111112/transactions", {
      params: {
        "api-key": env.HELIUS_API_KEY,
        limit: 1
      }
    });
    return true;
  }

  async getTransactionsByAddress(address: string, limit = 5): Promise<HeliusEnhancedTransaction[]> {
    if (!env.HELIUS_API_KEY) throw new Error("HELIUS_API_KEY belum diisi.");
    const response = await this.client.get(`/v0/addresses/${encodeURIComponent(address)}/transactions`, {
      params: {
        "api-key": env.HELIUS_API_KEY,
        limit,
        "token-accounts": "balanceChanged",
        "sort-order": "desc"
      }
    });
    return Array.isArray(response.data) ? (response.data as HeliusEnhancedTransaction[]) : [];
  }

  async parseTransactions(signatures: string[]): Promise<HeliusEnhancedTransaction[]> {
    if (!env.HELIUS_API_KEY) throw new Error("HELIUS_API_KEY belum diisi.");
    const response = await this.client.post(
      "/v0/transactions",
      {
        transactions: signatures.slice(0, 100)
      },
      {
        params: {
          "api-key": env.HELIUS_API_KEY
        }
      }
    );
    return Array.isArray(response.data) ? (response.data as HeliusEnhancedTransaction[]) : [];
  }

  async createWalletWebhook(walletAddress: string): Promise<HeliusWebhookResponse> {
    if (!env.HELIUS_API_KEY) throw new Error("HELIUS_API_KEY belum diisi.");
    if (!env.HELIUS_WEBHOOK_URL) throw new Error("HELIUS_WEBHOOK_URL belum diisi. Webhook butuh URL publik HTTPS.");

    const response = await this.client.post(
      "/v0/webhooks",
      {
        webhookURL: env.HELIUS_WEBHOOK_URL,
        transactionTypes: ["ANY"],
        accountAddresses: [walletAddress],
        webhookType: "enhanced",
        ...(env.HELIUS_WEBHOOK_AUTH_HEADER ? { authHeader: env.HELIUS_WEBHOOK_AUTH_HEADER } : {}),
        txnStatus: "all"
      },
      {
        params: {
          "api-key": env.HELIUS_API_KEY
        }
      }
    );

    return response.data as HeliusWebhookResponse;
  }
}
