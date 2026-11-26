const { Client } = require('C:/HIM-ERP/backend/node_modules/pg');

async function setup() {
  const rootClient = new Client({ connectionString: 'postgresql://postgres:postgres@localhost:5432/postgres' });
  await rootClient.connect();
  const res = await rootClient.query("SELECT 1 FROM pg_database WHERE datname = 'financebro'");
  if (res.rowCount === 0) {
    await rootClient.query('CREATE DATABASE financebro');
    console.log('Database financebro created successfully.');
  } else {
    console.log('Database financebro already exists.');
  }
  await rootClient.end();

  const dbClient = new Client({ connectionString: 'postgresql://postgres:postgres@localhost:5432/financebro' });
  await dbClient.connect();

  await dbClient.query(`
    CREATE TABLE IF NOT EXISTS financebro_portfolio (
      id TEXT PRIMARY KEY DEFAULT 'default',
      wallet_balance NUMERIC(15, 2) NOT NULL DEFAULT 100000.00,
      initial_capital NUMERIC(15, 2) NOT NULL DEFAULT 100000.00,
      invested_capital NUMERIC(15, 2) NOT NULL DEFAULT 0.00,
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS financebro_positions (
      ticker TEXT PRIMARY KEY,
      qty INTEGER NOT NULL,
      avg_price NUMERIC(15, 2) NOT NULL,
      invested NUMERIC(15, 2) NOT NULL,
      opened_at TIMESTAMPTZ DEFAULT NOW(),
      consensus_score INTEGER DEFAULT 0,
      last_updated TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS financebro_trades (
      id TEXT PRIMARY KEY,
      timestamp TIMESTAMPTZ DEFAULT NOW(),
      ticker TEXT NOT NULL,
      action TEXT NOT NULL CHECK (action IN ('BUY', 'SELL')),
      qty INTEGER NOT NULL,
      price NUMERIC(15, 2) NOT NULL,
      turnover NUMERIC(15, 2) NOT NULL,
      charges NUMERIC(15, 2) NOT NULL,
      brokerage NUMERIC(15, 2) DEFAULT 20.00,
      stt NUMERIC(15, 2) DEFAULT 0.00,
      gst NUMERIC(15, 2) DEFAULT 0.00,
      stamp_duty NUMERIC(15, 2) DEFAULT 0.00,
      pnl NUMERIC(15, 2) DEFAULT 0.00,
      consensus_score INTEGER DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS financebro_rules (
      id TEXT PRIMARY KEY DEFAULT 'active_rules',
      rules JSONB NOT NULL,
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS financebro_fo_positions (
      id TEXT PRIMARY KEY,
      data JSONB NOT NULL,
      opened_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS financebro_fo_history (
      id TEXT PRIMARY KEY,
      data JSONB NOT NULL,
      timestamp TIMESTAMPTZ DEFAULT NOW(),
      realized_pnl NUMERIC(15, 2) DEFAULT 0.00
    );

    INSERT INTO financebro_portfolio (id, wallet_balance, initial_capital, invested_capital)
    VALUES ('default', 100000.00, 100000.00, 0.00)
    ON CONFLICT (id) DO NOTHING;
  `);

  const tables = await dbClient.query("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'");
  console.log('Tables in financebro database:', tables.rows.map(r => r.table_name));
  await dbClient.end();
}

setup().catch(err => {
  console.error('Setup failed:', err);
  process.exit(1);
});
