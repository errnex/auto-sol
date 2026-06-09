CREATE TYPE risk_level AS ENUM ('low', 'medium', 'high');
CREATE TYPE position_status AS ENUM ('open', 'closed');
CREATE TYPE alert_type AS ENUM ('price', 'whale', 'volume', 'liquidity', 'score', 'system');
CREATE TYPE trade_side AS ENUM ('buy', 'sell');
CREATE TYPE trade_status AS ENUM ('success', 'failed');

CREATE TABLE users (
  id serial PRIMARY KEY,
  telegram_id text NOT NULL,
  username text,
  wallet_address text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX users_telegram_id_idx ON users (telegram_id);

CREATE TABLE settings (
  id serial PRIMARY KEY,
  telegram_id text NOT NULL,
  buy_amount_sol numeric(20, 9) NOT NULL DEFAULT '0.05',
  take_profit_percent integer NOT NULL DEFAULT 50,
  stop_loss_percent integer NOT NULL DEFAULT 20,
  max_open_positions integer NOT NULL DEFAULT 5,
  max_daily_loss numeric(20, 9) NOT NULL DEFAULT '0',
  risk_level risk_level NOT NULL DEFAULT 'medium',
  alerts_enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX settings_telegram_id_idx ON settings (telegram_id);

CREATE TABLE positions (
  id serial PRIMARY KEY,
  telegram_id text NOT NULL,
  token_address text NOT NULL,
  token_name text NOT NULL,
  entry_price numeric(30, 12) NOT NULL,
  current_price numeric(30, 12) NOT NULL,
  amount_token numeric(30, 12) NOT NULL,
  amount_sol numeric(20, 9) NOT NULL,
  status position_status NOT NULL DEFAULT 'open',
  opened_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  profit_loss_percent numeric(12, 4) NOT NULL DEFAULT '0'
);

CREATE TABLE watchlist (
  id serial PRIMARY KEY,
  telegram_id text NOT NULL,
  token_address text NOT NULL,
  token_name text NOT NULL,
  token_symbol text,
  score integer NOT NULL DEFAULT 0,
  last_price numeric(30, 12),
  last_alert_price numeric(30, 12),
  last_checked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX watchlist_telegram_token_idx ON watchlist (telegram_id, token_address);

CREATE TABLE scan_history (
  id serial PRIMARY KEY,
  telegram_id text NOT NULL,
  token_address text NOT NULL,
  token_name text NOT NULL,
  score integer NOT NULL,
  ai_summary text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE alerts (
  id serial PRIMARY KEY,
  telegram_id text NOT NULL,
  alert_type alert_type NOT NULL,
  message text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE trades (
  id serial PRIMARY KEY,
  telegram_id text NOT NULL,
  side trade_side NOT NULL,
  input_mint text NOT NULL,
  output_mint text NOT NULL,
  input_amount_raw text NOT NULL,
  output_amount_raw text,
  expected_output_raw text,
  status trade_status NOT NULL,
  signature text,
  router text,
  mode text,
  error text,
  created_at timestamptz NOT NULL DEFAULT now()
);
