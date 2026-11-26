/**
 * server.js - FinanceBro Express Backend with PostgreSQL & WebSocket Realtime Sync
 */

const http = require('http');
const express = require('express');
const cors = require('cors');
const { WebSocketServer } = require('ws');
require('dotenv').config();

const db = require('./db');

const app = express();
const port = process.env.PORT || 5001;

app.use(cors({ origin: '*' }));
app.use(express.json({ limit: '10mb' }));

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

// Broadcast helper for real-time WebSocket notifications
function broadcastChange(table, action, payload = {}) {
  const message = JSON.stringify({
    type: 'postgres_changes',
    table,
    action,
    payload,
    timestamp: new Date().toISOString()
  });

  wss.clients.forEach((client) => {
    if (client.readyState === 1) { // OPEN
      client.send(message);
    }
  });
}

// ----------------------------------------------------
// Health Check
// ----------------------------------------------------
app.get('/api/health', async (req, res) => {
  try {
    const dbRes = await db.query('SELECT NOW() as now');
    res.json({
      status: 'online',
      service: 'FinanceBro PostgreSQL Backend',
      database: 'connected',
      time: dbRes.rows[0].now,
      clients_connected: wss.clients.size
    });
  } catch (err) {
    res.status(500).json({ status: 'error', database: 'disconnected', error: err.message });
  }
});

// ----------------------------------------------------
// 1. Portfolio State
// ----------------------------------------------------
app.get('/api/portfolio', async (req, res) => {
  try {
    const result = await db.query('SELECT * FROM financebro_portfolio WHERE id = $1', ['default']);
    if (result.rowCount === 0) {
      const init = await db.query(`
        INSERT INTO financebro_portfolio (id, wallet_balance, initial_capital, invested_capital)
        VALUES ('default', 100000.00, 100000.00, 0.00)
        RETURNING *
      `);
      return res.json(init.rows[0]);
    }
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/portfolio', async (req, res) => {
  const { wallet_balance, initial_capital, invested_capital = 0 } = req.body;
  try {
    const result = await db.query(`
      INSERT INTO financebro_portfolio (id, wallet_balance, initial_capital, invested_capital, updated_at)
      VALUES ('default', $1, $2, $3, NOW())
      ON CONFLICT (id) DO UPDATE SET
        wallet_balance = EXCLUDED.wallet_balance,
        initial_capital = EXCLUDED.initial_capital,
        invested_capital = EXCLUDED.invested_capital,
        updated_at = NOW()
      RETURNING *
    `, [wallet_balance, initial_capital, invested_capital]);

    const updated = result.rows[0];
    broadcastChange('portfolio', 'UPDATE', updated);
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Reset portfolio & clear ledger
app.post('/api/portfolio/reset', async (req, res) => {
  const { initial_capital = 100000.00 } = req.body;
  try {
    await db.query('BEGIN');
    await db.query('DELETE FROM financebro_positions');
    await db.query('DELETE FROM financebro_trades');
    await db.query('DELETE FROM financebro_fo_positions');
    await db.query('DELETE FROM financebro_fo_history');
    const portRes = await db.query(`
      INSERT INTO financebro_portfolio (id, wallet_balance, initial_capital, invested_capital, updated_at)
      VALUES ('default', $1, $1, 0.00, NOW())
      ON CONFLICT (id) DO UPDATE SET
        wallet_balance = EXCLUDED.wallet_balance,
        initial_capital = EXCLUDED.initial_capital,
        invested_capital = 0.00,
        updated_at = NOW()
      RETURNING *
    `, [initial_capital]);
    await db.query('COMMIT');

    broadcastChange('portfolio', 'RESET', portRes.rows[0]);
    broadcastChange('positions', 'CLEAR', {});
    broadcastChange('trades', 'CLEAR', {});
    broadcastChange('fo_positions', 'CLEAR', {});
    broadcastChange('fo_history', 'CLEAR', {});

    res.json({ success: true, portfolio: portRes.rows[0] });
  } catch (err) {
    await db.query('ROLLBACK');
    res.status(500).json({ error: err.message });
  }
});

// ----------------------------------------------------
// 2. Active Equity Positions
// ----------------------------------------------------
app.get('/api/positions', async (req, res) => {
  try {
    const result = await db.query('SELECT * FROM financebro_positions ORDER BY ticker ASC');
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/positions', async (req, res) => {
  const { ticker, qty, avg_price, invested, opened_at, consensus_score = 0 } = req.body;
  if (!ticker) return res.status(400).json({ error: 'Ticker is required' });

  try {
    const result = await db.query(`
      INSERT INTO financebro_positions (ticker, qty, avg_price, invested, opened_at, consensus_score, last_updated)
      VALUES ($1, $2, $3, $4, COALESCE($5, NOW()), $6, NOW())
      ON CONFLICT (ticker) DO UPDATE SET
        qty = EXCLUDED.qty,
        avg_price = EXCLUDED.avg_price,
        invested = EXCLUDED.invested,
        consensus_score = EXCLUDED.consensus_score,
        last_updated = NOW()
      RETURNING *
    `, [ticker.toUpperCase(), Math.round(qty), avg_price, invested, opened_at, consensus_score]);

    const pos = result.rows[0];
    broadcastChange('positions', 'UPSERT', pos);
    res.json(pos);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/positions/:ticker', async (req, res) => {
  const ticker = req.params.ticker.toUpperCase();
  try {
    await db.query('DELETE FROM financebro_positions WHERE ticker = $1', [ticker]);
    broadcastChange('positions', 'DELETE', { ticker });
    res.json({ success: true, ticker });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/positions', async (req, res) => {
  try {
    await db.query('DELETE FROM financebro_positions');
    broadcastChange('positions', 'CLEAR', {});
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ----------------------------------------------------
// 3. Trade Execution Ledger
// ----------------------------------------------------
app.get('/api/trades', async (req, res) => {
  try {
    const result = await db.query('SELECT * FROM financebro_trades ORDER BY timestamp DESC LIMIT 200');
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/trades', async (req, res) => {
  const {
    id,
    ticker,
    action,
    qty,
    price,
    turnover,
    charges,
    brokerage = 20,
    stt = 0,
    gst = 0,
    stamp_duty = 0,
    pnl = 0,
    consensus_score = 0,
    timestamp
  } = req.body;

  if (!id || !ticker || !action || !qty || !price) {
    return res.status(400).json({ error: 'Missing required trade execution fields' });
  }

  try {
    const result = await db.query(`
      INSERT INTO financebro_trades (
        id, timestamp, ticker, action, qty, price, turnover, charges,
        brokerage, stt, gst, stamp_duty, pnl, consensus_score
      )
      VALUES ($1, COALESCE($2, NOW()), $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
      ON CONFLICT (id) DO NOTHING
      RETURNING *
    `, [
      id,
      timestamp || new Date().toISOString(),
      ticker.toUpperCase(),
      action.toUpperCase(),
      qty,
      price,
      turnover,
      charges,
      brokerage,
      stt,
      gst,
      stamp_duty,
      pnl,
      consensus_score
    ]);

    const trade = result.rows[0];
    broadcastChange('trades', 'INSERT', trade);
    res.json(trade);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/trades', async (req, res) => {
  try {
    await db.query('DELETE FROM financebro_trades');
    broadcastChange('trades', 'CLEAR', {});
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ----------------------------------------------------
// 4. Consensus & Strategy Rules
// ----------------------------------------------------
app.get('/api/rules', async (req, res) => {
  try {
    const result = await db.query("SELECT rules FROM financebro_rules WHERE id = 'active_rules'");
    if (result.rowCount === 0) return res.json(null);
    res.json(result.rows[0].rules);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/rules', async (req, res) => {
  const { rules } = req.body;
  if (!rules) return res.status(400).json({ error: 'Rules payload required' });

  try {
    await db.query(`
      INSERT INTO financebro_rules (id, rules, updated_at)
      VALUES ('active_rules', $1, NOW())
      ON CONFLICT (id) DO UPDATE SET rules = EXCLUDED.rules, updated_at = NOW()
    `, [rules]);

    broadcastChange('rules', 'UPDATE', rules);
    res.json({ success: true, rules });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ----------------------------------------------------
// 5. F&O Active Positions
// ----------------------------------------------------
app.get('/api/fo-positions', async (req, res) => {
  try {
    const result = await db.query('SELECT * FROM financebro_fo_positions ORDER BY opened_at DESC');
    const items = result.rows.map(r => (r.data ? { ...r.data, id: r.id } : r));
    res.json(items);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/fo-positions', async (req, res) => {
  const { id, data } = req.body;
  const posId = id || data?.id;
  if (!posId) return res.status(400).json({ error: 'F&O position id is required' });

  try {
    const result = await db.query(`
      INSERT INTO financebro_fo_positions (id, data, opened_at, updated_at)
      VALUES ($1, $2, NOW(), NOW())
      ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()
      RETURNING *
    `, [posId, data || req.body]);

    const saved = result.rows[0];
    broadcastChange('fo_positions', 'UPSERT', saved);
    res.json(saved);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/fo-positions/:id', async (req, res) => {
  const id = req.params.id;
  try {
    await db.query('DELETE FROM financebro_fo_positions WHERE id = $1', [id]);
    broadcastChange('fo_positions', 'DELETE', { id });
    res.json({ success: true, id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/fo-positions', async (req, res) => {
  try {
    await db.query('DELETE FROM financebro_fo_positions');
    broadcastChange('fo_positions', 'CLEAR', {});
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ----------------------------------------------------
// 6. F&O Trade History
// ----------------------------------------------------
app.get('/api/fo-history', async (req, res) => {
  try {
    const result = await db.query('SELECT * FROM financebro_fo_history ORDER BY timestamp DESC LIMIT 200');
    const items = result.rows.map(r => (r.data ? { ...r.data, id: r.id, realizedPnl: r.realized_pnl } : r));
    res.json(items);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/fo-history', async (req, res) => {
  const { id, data, realized_pnl = 0 } = req.body;
  const tradeId = id || data?.id;
  if (!tradeId) return res.status(400).json({ error: 'Trade ID is required' });

  try {
    const result = await db.query(`
      INSERT INTO financebro_fo_history (id, data, timestamp, realized_pnl)
      VALUES ($1, $2, NOW(), $3)
      ON CONFLICT (id) DO NOTHING
      RETURNING *
    `, [tradeId, data || req.body, realized_pnl || data?.realizedPnl || 0]);

    const saved = result.rows[0];
    broadcastChange('fo_history', 'INSERT', saved);
    res.json(saved);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/fo-history', async (req, res) => {
  try {
    await db.query('DELETE FROM financebro_fo_history');
    broadcastChange('fo_history', 'CLEAR', {});
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ----------------------------------------------------
// Start Server
// ----------------------------------------------------
server.listen(port, '0.0.0.0', () => {
  console.log(`[FinanceBro Backend] Running on http://localhost:${port}`);
  console.log(`[FinanceBro Backend] WebSocket endpoint ws://localhost:${port}/ws`);
  console.log(`[FinanceBro Backend] Connected to PostgreSQL: ${process.env.DATABASE_URL || 'localhost:5432/financebro'}`);
});
