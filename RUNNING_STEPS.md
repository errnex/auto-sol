# Cara Menjalankan Solana Meme Intelligence Telegram Agent

Panduan ini untuk menjalankan proyek dari nol sampai Telegram bot aktif.

## 1. Prasyarat

Pastikan sudah ada:

- Node.js 22 atau lebih baru.
- npm.
- Akun Telegram.
- Akun Supabase.
- Telegram Bot Token dari BotFather.
- Akun Helius dan API key Helius jika ingin RPC lebih stabil, parsed transaction history, dan webhook.
- API key AI yang ingin dipakai: Gemini, Groq, Claude, GPT/OpenAI, OpenRouter, DeepSeek, atau Qwen.
- Wallet Solana untuk trading.
- Untuk real trading, `PRIVATE_KEY` wajib diisi dan `WALLET_ADDRESS` harus sama dengan public key dari private key itu.

## 2. Extract ZIP

Extract file ZIP ke folder kerja, contoh:

```powershell
Expand-Archive .\solana-meme-intelligence-agent.zip -DestinationPath .\solana-meme-intelligence-agent
cd .\solana-meme-intelligence-agent
```

## 3. Install Dependency

```powershell
npm install
```

## 4. Buat Telegram Bot

1. Buka Telegram.
2. Chat `@BotFather`.
3. Jalankan `/newbot`.
4. Ikuti instruksi nama bot.
5. Copy token bot ke `.env` sebagai `BOT_TOKEN`.

Untuk mengetahui Telegram ID kamu, bisa pakai bot seperti `@userinfobot`, lalu masukkan ke:

```env
AUTHORIZED_TELEGRAM_IDS=123456789
```

Pisahkan dengan koma kalau lebih dari satu user.

## 5. Setup Supabase

1. Buka Supabase.
2. Buat project baru.
3. Ambil `SUPABASE_URL` dan `SUPABASE_ANON_KEY` dari Project Settings > API.
4. Ambil PostgreSQL connection string dari Project Settings > Database.
5. Isi connection string ke `SUPABASE_DB_URL`.

Contoh:

```env
SUPABASE_URL=https://xxxx.supabase.co
SUPABASE_ANON_KEY=xxxx
SUPABASE_DB_URL=postgresql://postgres.xxxx:password@aws-0-region.pooler.supabase.com:6543/postgres
DB_SSL=true
```

## 6. Jalankan Database Migration

Pilihan paling mudah: buka Supabase SQL Editor, lalu paste dan run isi file:

```text
migrations/0000_init.sql
```

Alternatif dari terminal:

```powershell
npm run db:push
```

## 7. Buat File .env

Copy `.env.example` menjadi `.env`:

```powershell
Copy-Item .env.example .env
```

Isi minimal:

```env
BOT_TOKEN=
AUTHORIZED_TELEGRAM_IDS=
SOLANA_RPC_URL=https://api.mainnet-beta.solana.com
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
DB_SSL=true
```

Tambahkan API key AI real:

```env
GEMINI_API_KEY=
GROQ_API_KEY=
ANTHROPIC_API_KEY=
OPENAI_API_KEY=
GPT_API_KEY=
OPENROUTER_API_KEY=
DEEPSEEK_API_KEY=
QWEN_API_KEY=
```

Catatan:

- `OPENAI_API_KEY` dan `GPT_API_KEY` sama-sama diterima.
- Kalau `OPENAI_API_KEY` dan `GPT_API_KEY` diisi bersamaan, bot memakai `OPENAI_API_KEY`.
- Kalau satu provider AI gagal, bot otomatis mencoba provider berikutnya.
- Kalau semua AI gagal, bot tetap berjalan dengan template analysis dari data live.
- `WALLET_ADDRESS` adalah alamat publik wallet.
- `PRIVATE_KEY` adalah secret key wallet. Untuk real trade, bot sign transaksi dengan private key ini.
- Jika `WALLET_ADDRESS` tidak sama dengan public key hasil `PRIVATE_KEY`, bot menolak trading agar tidak salah wallet.

## 7A. Setup Helius

Helius bersifat opsional, tetapi direkomendasikan untuk:

- RPC lebih stabil.
- Parsed transaction history.
- Wallet tracking.
- Webhook transaksi wallet.

Langkah:

1. Login ke Helius dashboard.
2. Buat API key.
3. Copy API key ke `.env`.

Rekomendasi isi:

```env
USE_HELIUS_RPC=true
HELIUS_API_KEY=isi_api_key_helius
HELIUS_RPC_URL=
HELIUS_BASE_URL=https://api-mainnet.helius-rpc.com
HELIUS_WEBHOOK_URL=
HELIUS_WEBHOOK_AUTH_HEADER=
```

Penjelasan:

- `USE_HELIUS_RPC=true` artinya bot memakai Helius sebagai RPC utama.
- `HELIUS_RPC_URL` boleh kosong; bot otomatis membuat URL RPC dari `HELIUS_API_KEY`.
- `HELIUS_BASE_URL` dipakai untuk Enhanced Transactions dan Webhook API.
- `HELIUS_WEBHOOK_URL` hanya diisi jika kamu punya endpoint publik HTTPS.
- Jika belum punya endpoint webhook, biarkan `HELIUS_WEBHOOK_URL` kosong.

Test setelah bot jalan:

```text
/helius
/status
/txhistory
```

## 8. Urutan AI Fallback

Default:

```env
AI_PROVIDER_ORDER=gemini,groq,claude,openai,openrouter,deepseek,qwen
```

Bisa kamu ubah, contoh kalau ingin Groq dulu:

```env
AI_PROVIDER_ORDER=groq,claude,openai,gemini,openrouter,deepseek,qwen
```

## 9. Jalankan Typecheck dan Build

```powershell
npm run typecheck
npm run build
```

Kalau dua command ini sukses, proyek siap dijalankan.

## 10. Jalankan Bot Development

```powershell
npm run dev
```

Biarkan terminal tetap terbuka. Buka Telegram dan kirim:

```text
/start
```

Lanjut test:

```text
/status
/helius
/txhistory
/balance
/scan
/scanearly
/scantrending
/scanwhale
/token So11111111111111111111111111111111111111112
```

## 10A. Aktifkan Real Trading

Real trading memakai dana asli. Aktifkan hanya kalau kamu sudah siap.

1. Isi private key wallet trading:

```env
PRIVATE_KEY=base58_private_key_atau_array_secret_key
WALLET_ADDRESS=public_address_dari_private_key_itu
```

2. Isi Jupiter API key:

```env
JUPITER_API_KEY=
```

3. Aktifkan kill switch:

```env
TRADING_ENABLED=true
```

4. Atur batas aman:

```env
MAX_TRADE_SOL=0.1
MIN_SOL_RESERVE=0.03
DEFAULT_SLIPPAGE_BPS=100
TRADE_CONFIRM_TTL_SECONDS=90
AUTO_TRADE_MIN_SCORE=70
AUTO_TRADE_SCAN_MODE=normal
```

5. Restart bot, lalu cek:

```text
/trade
/status
```

## 10B. Cara Auto Trade Satu Siklus

Auto trade memakai setting user dan tetap butuh `TRADING_ENABLED=true`.

Atur dulu:

```text
/setamount 0.02
/setmaxpos 3
/settp 50
/setsl 20
```

Cek setting:

```text
/autostatus
```

Jalankan satu siklus:

```text
/autotrade
```

Yang dilakukan bot:

1. Cek posisi aktif.
2. Sell otomatis jika PnL sudah kena TP atau SL.
3. Scan token live.
4. Pilih kandidat dengan score minimal `AUTO_TRADE_MIN_SCORE`.
5. Skip risk high.
6. Buy otomatis sesuai jumlah SOL per posisi dan batas max posisi.

Kalau saldo SOL kosong atau tidak cukup, bot akan membalas agar kamu isi SOL dulu.

## 10C. Cara Pakai Helius Commands

Cek status Helius:

```text
/helius
```

Lihat parsed transaction history wallet utama:

```text
/txhistory
```

Lihat parsed transaction history wallet tertentu:

```text
/txhistory WALLET_ADDRESS
```

Buat webhook Helius untuk wallet trading:

```text
/heliuswebhook
```

Catatan penting:

- `/heliuswebhook` hanya bisa jalan jika `HELIUS_WEBHOOK_URL` sudah diisi.
- `HELIUS_WEBHOOK_URL` harus URL publik HTTPS yang bisa menerima request POST dari Helius.
- Kalau belum punya endpoint webhook, gunakan `/txhistory` dulu.

## 10D. Cara Buy Real

1. Preview quote:

```text
/quotebuy CONTRACT_ADDRESS 0.02 100
```

Artinya beli token dengan `0.02 SOL`, slippage `100 bps` atau 1%.

2. Buat pending trade:

```text
/buy CONTRACT_ADDRESS 0.02 100
```

Bot akan memberi kode seperti:

```text
Code: ABC123
```

3. Eksekusi transaksi real:

```text
/confirmtrade ABC123
```

4. Batalkan jika berubah pikiran:

```text
/canceltrade ABC123
```

## 10E. Cara Sell Real

1. Preview quote sell 50%:

```text
/quotesell CONTRACT_ADDRESS 50 100
```

2. Buat pending sell:

```text
/sell CONTRACT_ADDRESS 50 100
```

3. Konfirmasi:

```text
/confirmtrade ABC123
```

Jika sell `99%` atau lebih, posisi token di database akan ditutup otomatis jika ada posisi aktif untuk token tersebut.

## 11. Jalankan Bot Production

Build dulu:

```powershell
npm run build
```

Start:

```powershell
npm start
```

Untuk server production, jalankan dengan process manager seperti PM2:

```powershell
npm install -g pm2
pm2 start dist/index.js --name solana-meme-agent
pm2 logs solana-meme-agent
```

## 12. Command Telegram

```text
/start
/help
/balance
/position
/scan
/scanearly
/scantrending
/scanwhale
/token [contract]
/watchlist
/addwatch [contract]
/removewatch [contract]
/portfolio
/settings
/setamount 0.05
/setmaxpos 3
/settp 50
/setsl 20
/setrisk low
/alerts
/alert on
/alert off
/history
/status
/helius
/txhistory
/heliuswebhook
/autotrade
/autostatus
/trade
/quotebuy [contract] [amount_sol] [slippage_bps]
/quotesell [contract] [percent] [slippage_bps]
/buy [contract] [amount_sol] [slippage_bps]
/sell [contract] [percent] [slippage_bps]
/confirmtrade [code]
/canceltrade [code]
/trades
```

## 13. Security Wajib

- Jangan upload `.env`.
- Jangan kirim private key ke siapa pun.
- Untuk real trading, private key wajib. Jangan pernah kirim private key ke chat.
- Gunakan `AUTHORIZED_TELEGRAM_IDS`.
- Trading hanya aktif jika `TRADING_ENABLED=true`.
- Bot ini menjalankan manual trade dengan confirmation code, bukan auto-trading liar.

## 14. Troubleshooting

Jika `/status` database gagal:

- Cek `SUPABASE_DB_URL`.
- Cek `DB_SSL=true`.
- Pastikan migration sudah dijalankan.

Jika RPC gagal:

- Cek `SOLANA_RPC_URL`.
- Pakai RPC private jika public RPC lambat.
- Jika memakai Helius, cek `USE_HELIUS_RPC=true` dan `HELIUS_API_KEY`.

Jika Helius gagal:

- Cek `HELIUS_API_KEY`.
- Cek `HELIUS_BASE_URL=https://api-mainnet.helius-rpc.com`.
- Untuk `/heliuswebhook`, pastikan `HELIUS_WEBHOOK_URL` adalah URL publik HTTPS.
- Kalau belum punya webhook endpoint, kosongkan `HELIUS_WEBHOOK_URL` dan gunakan `/txhistory`.

Jika AI gagal:

- Cek API key provider.
- Cek `AI_PROVIDER_ORDER`.
- Cek limit/quota provider.

Jika scan kosong:

- Filter mungkin terlalu ketat.
- Ubah di `.env`:

```env
MIN_LIQUIDITY_USD=10000
MIN_VOLUME_USD=20000
MIN_TXNS_24H=200
```

Jika trading gagal:

- Cek `TRADING_ENABLED=true`.
- Cek `JUPITER_API_KEY`.
- Cek `PRIVATE_KEY`.
- Cek `WALLET_ADDRESS` cocok dengan private key.
- Cek balance SOL cukup untuk trade dan fee.
- Cek `MAX_TRADE_SOL` tidak terlalu kecil.
- Cek token bisa diroute oleh Jupiter.

## 15. Status V1

V1 adalah intelligence + manual real trading system:

- Scan peluang.
- Scan anti-repeat dari histori terbaru agar token yang sama tidak terus muncul.
- `/scanwhale` fallback ke trending discovery jika data whale kosong.
- Risk filtering.
- AI summary.
- Helius parsed transaction history.
- Helius webhook helper.
- Watchlist.
- Alert.
- Portfolio tracking.
- Real buy/sell manual via Jupiter Swap V2.

V1 bukan autonomous trading bot otomatis.
