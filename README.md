# Solana Meme Intelligence Telegram Trading Agent

Telegram intelligence + real trading agent untuk meme coin Solana berbasis data real-time. Trading dilakukan manual melalui command Telegram dengan quote, pending trade, dan confirmation code.

## Fitur V1

- Telegram bot dengan command scanner, token analysis, watchlist, portfolio, settings, alert, history, dan status.
- Supabase PostgreSQL + Drizzle ORM.
- DexScreener untuk price, liquidity, volume, tx count, pair info, token profiles, dan boosted tokens.
- GMGN untuk trending, early, dan smart money candidate discovery.
- RugCheck untuk risk report token Solana.
- Solana RPC untuk SOL balance, token holdings, dan real transaction signing.
- Helius opsional untuk RPC lebih stabil, parsed transaction history, dan wallet webhook.
- Real trading manual via Telegram memakai Jupiter Swap V2 `/order` + `/execute`.
- Real buy/sell via Jupiter Swap V2, dengan private key dari `.env`.
- Multi-AI fallback: Gemini, Groq, Claude, GPT/OpenAI, OpenRouter, DeepSeek, Qwen, lalu template analysis berbasis data live jika semua provider gagal.
- Scan anti-repeat: token dari histori scan terbaru diprioritaskan lebih rendah agar hasil `/scan` lebih bervariasi.
- `/scanwhale` punya fallback ke trending discovery jika data smart-money GMGN kosong atau gagal.
- Tidak ada demo account dan tidak ada fake market data.

## Setup

1. Install dependency:

```bash
npm install
```

2. Copy env:

```bash
cp .env.example .env
```

3. Isi minimal:

```bash
BOT_TOKEN=
AUTHORIZED_TELEGRAM_IDS=
SOLANA_RPC_URL=
WALLET_ADDRESS=
PRIVATE_KEY=
TRADING_ENABLED=false
JUPITER_API_KEY=
JUPITER_BASE_URL=https://api.jup.ag/swap/v2
DEFAULT_SLIPPAGE_BPS=100
MAX_TRADE_SOL=0.1
MIN_SOL_RESERVE=0.03
AUTO_TRADE_MIN_SCORE=70
AUTO_TRADE_SCAN_MODE=normal
USE_HELIUS_RPC=false
HELIUS_API_KEY=
HELIUS_RPC_URL=
HELIUS_BASE_URL=https://api-mainnet.helius-rpc.com
HELIUS_WEBHOOK_URL=
HELIUS_WEBHOOK_AUTH_HEADER=
SUPABASE_URL=
SUPABASE_ANON_KEY=
SUPABASE_DB_URL=
```

Untuk AI tambahan yang kamu minta:

```bash
GROQ_API_KEY=
ANTHROPIC_API_KEY=
OPENAI_API_KEY=
GPT_API_KEY=
```

`OPENAI_API_KEY` dan `GPT_API_KEY` sama-sama diterima. Kalau keduanya ada, `OPENAI_API_KEY` diprioritaskan.

4. Jalankan migration SQL di Supabase SQL Editor:

```sql
-- lihat file migrations/0000_init.sql
```

Atau pakai Drizzle:

```bash
npm run db:push
```

5. Jalankan bot:

```bash
npm run dev
```

Production:

```bash
npm run build
npm start
```

## Command Telegram

- `/start`
- `/help`
- `/balance`
- `/position`
- `/scan`
- `/scanearly`
- `/scantrending`
- `/scanwhale`
- `/token [contract]`
- `/watchlist`
- `/addwatch [contract]`
- `/removewatch [contract]`
- `/portfolio`
- `/settings`
- `/setamount 0.05`
- `/setmaxpos 3`
- `/settp 50`
- `/setsl 20`
- `/setrisk low|medium|high`
- `/alerts`
- `/alert on|off`
- `/history`
- `/status`
- `/helius`
- `/txhistory`
- `/heliuswebhook`
- `/autotrade`
- `/autostatus`
- `/trade`
- `/quotebuy [contract] [amount_sol] [slippage_bps]`
- `/quotesell [contract] [percent] [slippage_bps]`
- `/buy [contract] [amount_sol] [slippage_bps]`
- `/sell [contract] [percent] [slippage_bps]`
- `/confirmtrade [code]`
- `/canceltrade [code]`
- `/trades`

## Auto Trade

Auto trade adalah satu siklus manual-trigger. Saat kamu kirim `/autotrade`, bot akan cek TP/SL, sell posisi yang kena TP/SL, scan token real-time, skip token high risk, lalu buy kandidat yang lolos `AUTO_TRADE_MIN_SCORE`.

Setting dari Telegram:

```text
/setamount 0.02
/setmaxpos 3
/settp 50
/setsl 20
/autostatus
/autotrade
```

Jika balance SOL tidak cukup, bot akan merespon agar wallet diisi SOL dulu.

## Helius

Helius direkomendasikan untuk RPC yang lebih stabil, parsed transaction history, dan webhook wallet.

Isi `.env`:

```env
USE_HELIUS_RPC=true
HELIUS_API_KEY=isi_api_key_helius
HELIUS_RPC_URL=
HELIUS_BASE_URL=https://api-mainnet.helius-rpc.com
HELIUS_WEBHOOK_URL=
HELIUS_WEBHOOK_AUTH_HEADER=
```

Catatan:

- `USE_HELIUS_RPC=true` membuat bot memakai Helius sebagai RPC utama.
- `HELIUS_RPC_URL` boleh dikosongkan; bot otomatis membuat URL dari `HELIUS_API_KEY`.
- `HELIUS_WEBHOOK_URL` hanya diisi jika kamu punya endpoint publik HTTPS untuk menerima webhook.
- Jika belum punya endpoint webhook, kosongkan `HELIUS_WEBHOOK_URL` dan gunakan `/txhistory`.

Command Helius:

```text
/helius - cek status Helius dan RPC provider aktif
/txhistory - lihat parsed wallet transaction history
/txhistory [wallet] - lihat parsed tx history wallet tertentu
/heliuswebhook - buat webhook Helius untuk wallet trading
```

## Real Trading

Untuk trade sungguhan:

```env
TRADING_ENABLED=true
PRIVATE_KEY=
WALLET_ADDRESS=
JUPITER_API_KEY=
MAX_TRADE_SOL=0.1
MIN_SOL_RESERVE=0.03
DEFAULT_SLIPPAGE_BPS=100
```

`WALLET_ADDRESS` harus sama dengan public key dari `PRIVATE_KEY`. Jika tidak sama, bot menolak trading.

Flow buy:

```text
/quotebuy [contract] 0.02 100
/buy [contract] 0.02 100
/confirmtrade ABC123
```

Flow sell:

```text
/quotesell [contract] 50 100
/sell [contract] 50 100
/confirmtrade ABC123
```

## Security

- Private key hanya dibaca dari `.env` dan tidak pernah disimpan ke database.
- Trading hanya aktif jika `TRADING_ENABLED=true`, `PRIVATE_KEY` valid, dan `JUPITER_API_KEY` terisi.
- V1 real trading memakai konfirmasi manual per trade. Tidak ada autonomous buy/sell.
- Transaksi ditandatangani oleh wallet dari `PRIVATE_KEY`/`WALLET_ADDRESS`, bukan oleh Telegram bot.
- Gunakan `AUTHORIZED_TELEGRAM_IDS` agar bot tidak bisa dipakai orang lain.
- Jangan commit `.env`.
- Gunakan RPC private/paid kalau bot dipakai serius.
- Gunakan wallet khusus trading, bukan wallet utama seluruh aset.

## Catatan Risiko

Output bot adalah intelligence dan risk screening, bukan instruksi beli atau jaminan profit. Meme coin Solana sangat berisiko; tetap verifikasi manual contract, holder distribution, liquidity, volume quality, social proof, dan behavior developer sebelum mengambil keputusan.

## Referensi API

- DexScreener API: https://docs.dexscreener.com/api/reference
- GMGN docs: https://docs.gmgn.ai/index/trending
- RugCheck API base: https://api.rugcheck.xyz
- Claude API overview: https://platform.claude.com/docs/en/api/overview
- Groq API reference: https://console.groq.com/docs/api-reference
- Gemini generateContent: https://ai.google.dev/api/generate-content
- OpenAI Chat Completions: https://platform.openai.com/docs/api-reference/chat
- Jupiter Swap V2: https://developers.jup.ag/docs/swap/order-and-execute
- Helius Enhanced Transactions: https://www.helius.dev/docs/api-reference/enhanced-transactions/gettransactionsbyaddress
- Helius Webhooks: https://www.helius.dev/docs/api-reference/webhooks/create-webhook
