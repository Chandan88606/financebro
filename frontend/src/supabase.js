/**
 * supabase.js - Unified Database Client (Local PostgreSQL Backend + Supabase Cloud Fallback)
 * Real-time Cross-Device Synchronization for Equity & F&O Derivatives
 */

import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || '';
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || '';

export const supabase = (SUPABASE_URL && SUPABASE_ANON_KEY)
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      realtime: {
        params: {
          eventsPerSecond: 10
        }
      }
    })
  : null;

const PUBLIC_PRODUCTION_BACKEND = 'https://himerp.duckdns.org/financebro-api';
const PUBLIC_PRODUCTION_WS = 'wss://himerp.duckdns.org/financebro-ws/ws';

// Determine Backend Base URL
const getBackendUrl = () => {
  if (typeof window === 'undefined') return 'http://localhost:5001';
  if (import.meta.env.VITE_API_URL) {
    return import.meta.env.VITE_API_URL.replace(/\/+$/, '');
  }
  const hostname = window.location.hostname;
  if (hostname === 'localhost' || hostname === '127.0.0.1') {
    return 'http://localhost:5001';
  }
  if (/^192\.168\./.test(hostname) || /^10\./.test(hostname) || /^172\.(1[6-9]|2\d|3[0-1])\./.test(hostname)) {
    return `${window.location.protocol}//${hostname}:5001`;
  }
  // When running on Cloudflare Pages (*.pages.dev) or public HTTPS domain
  return PUBLIC_PRODUCTION_BACKEND;
};

const BACKEND_URL = getBackendUrl();

let backendAvailable = null;
let lastHealthCheck = 0;

const isBackendAvailable = async () => {
  const now = Date.now();
  if (backendAvailable !== null && (now - lastHealthCheck < 10000)) {
    return backendAvailable;
  }
  lastHealthCheck = now;
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 2000);
    const res = await fetch(`${BACKEND_URL}/api/health`, { signal: controller.signal });
    clearTimeout(timeout);
    backendAvailable = res.ok;
    return backendAvailable;
  } catch (e) {
    backendAvailable = false;
    return false;
  }
};

export const supabaseDb = {
  // Check which database is active
  getDatabaseMode: async () => {
    if (await isBackendAvailable()) return 'postgresql';
    if (supabase) return 'supabase';
    return 'local';
  },

  // 1. Get or Initialize Portfolio
  getPortfolio: async () => {
    if (await isBackendAvailable()) {
      try {
        const res = await fetch(`${BACKEND_URL}/api/portfolio`);
        if (res.ok) return await res.json();
      } catch (e) {
        console.warn("[PostgreSQL Backend] getPortfolio error:", e.message);
      }
    }

    if (!supabase) return null;
    try {
      const { data, error } = await supabase
        .from('financebro_portfolio')
        .select('*')
        .eq('id', 'default')
        .single();
      if (error && error.code !== 'PGRST116') throw error;
      return data;
    } catch (e) {
      console.warn("Supabase getPortfolio fallback:", e.message);
      return null;
    }
  },

  // 2. Save Portfolio state
  savePortfolio: async (wallet_balance, initial_capital, invested_capital = 0) => {
    if (await isBackendAvailable()) {
      try {
        await fetch(`${BACKEND_URL}/api/portfolio`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ wallet_balance, initial_capital, invested_capital })
        });
        return;
      } catch (e) {
        console.warn("[PostgreSQL Backend] savePortfolio error:", e.message);
      }
    }

    if (!supabase) return;
    try {
      const { error } = await supabase
        .from('financebro_portfolio')
        .upsert({
          id: 'default',
          wallet_balance,
          initial_capital,
          invested_capital,
          updated_at: new Date().toISOString()
        });
      if (error) throw error;
    } catch (e) {
      console.warn("Supabase savePortfolio fallback:", e.message);
    }
  },

  // 3. Get Active Positions
  getPositions: async () => {
    if (await isBackendAvailable()) {
      try {
        const res = await fetch(`${BACKEND_URL}/api/positions`);
        if (res.ok) return await res.json();
      } catch (e) {
        console.warn("[PostgreSQL Backend] getPositions error:", e.message);
      }
    }

    if (!supabase) return null;
    try {
      const { data, error } = await supabase
        .from('financebro_positions')
        .select('*');
      if (error) throw error;
      return data || [];
    } catch (e) {
      console.warn("Supabase getPositions fallback:", e.message);
      return null;
    }
  },

  // 3b. Upsert Active Position
  upsertPosition: async (position) => {
    if (!position?.ticker) return;

    if (await isBackendAvailable()) {
      try {
        await fetch(`${BACKEND_URL}/api/positions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(position)
        });
        return;
      } catch (e) {
        console.warn("[PostgreSQL Backend] upsertPosition error:", e.message);
      }
    }

    if (!supabase) return;
    try {
      const parseIso = (ts) => {
        if (!ts) return new Date().toISOString();
        const normalized = typeof ts === 'string' && ts.includes(' ') && !ts.includes('T')
          ? `${ts.replace(' ', 'T')}Z`
          : ts;
        const d = new Date(normalized);
        return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
      };
      const { error } = await supabase
        .from('financebro_positions')
        .upsert({
          ticker: position.ticker,
          qty: Math.round(position.qty),
          avg_price: position.avg_price,
          invested: position.invested,
          opened_at: parseIso(position.opened_at),
          consensus_score: position.consensus_score || 0,
          last_updated: new Date().toISOString()
        });
      if (error) throw error;
    } catch (e) {
      console.warn("Supabase upsertPosition fallback:", e.message);
    }
  },

  // 3c. Delete Closed Position
  deletePosition: async (ticker) => {
    if (!ticker) return;

    if (await isBackendAvailable()) {
      try {
        await fetch(`${BACKEND_URL}/api/positions/${encodeURIComponent(ticker)}`, { method: 'DELETE' });
        return;
      } catch (e) {
        console.warn("[PostgreSQL Backend] deletePosition error:", e.message);
      }
    }

    if (!supabase) return;
    try {
      const { error } = await supabase
        .from('financebro_positions')
        .delete()
        .eq('ticker', ticker);
      if (error) throw error;
    } catch (e) {
      console.warn("Supabase deletePosition fallback:", e.message);
    }
  },

  // 3d. Clear All Positions
  clearPositions: async () => {
    if (await isBackendAvailable()) {
      try {
        await fetch(`${BACKEND_URL}/api/positions`, { method: 'DELETE' });
        return;
      } catch (e) {
        console.warn("[PostgreSQL Backend] clearPositions error:", e.message);
      }
    }

    if (!supabase) return;
    try {
      const { error } = await supabase
        .from('financebro_positions')
        .delete()
        .neq('ticker', '');
      if (error) throw error;
    } catch (e) {
      console.warn("Supabase clearPositions fallback:", e.message);
    }
  },

  // 4. Record a Trade
  insertTrade: async (trade) => {
    if (!trade) return;

    if (await isBackendAvailable()) {
      try {
        await fetch(`${BACKEND_URL}/api/trades`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: trade.id,
            timestamp: trade.timestamp || new Date().toISOString(),
            ticker: trade.ticker,
            action: trade.action,
            qty: trade.qty,
            price: trade.price,
            turnover: trade.turnover,
            charges: trade.charges,
            brokerage: trade.breakdown?.brokerage ?? 20,
            stt: trade.breakdown?.stt ?? 0,
            gst: trade.breakdown?.gst ?? 0,
            stamp_duty: trade.breakdown?.stampDuty ?? trade.breakdown?.stamp_duty ?? 0,
            pnl: trade.pnl || 0,
            consensus_score: trade.consensus_score || 0
          })
        });
        return;
      } catch (e) {
        console.warn("[PostgreSQL Backend] insertTrade error:", e.message);
      }
    }

    if (!supabase) return;
    try {
      const { error } = await supabase
        .from('financebro_trades')
        .insert([{
          id: trade.id,
          timestamp: new Date().toISOString(),
          ticker: trade.ticker,
          action: trade.action,
          qty: trade.qty,
          price: trade.price,
          turnover: trade.turnover,
          charges: trade.charges,
          brokerage: trade.breakdown?.brokerage ?? 20,
          stt: trade.breakdown?.stt ?? 0,
          gst: trade.breakdown?.gst ?? 0,
          stamp_duty: trade.breakdown?.stampDuty ?? trade.breakdown?.stamp_duty ?? 0,
          pnl: trade.pnl || 0,
          consensus_score: trade.consensus_score || 0
        }]);
      if (error) throw error;
    } catch (e) {
      console.warn("Supabase insertTrade fallback:", e.message);
    }
  },

  // 5. Get Trade History
  getTrades: async () => {
    if (await isBackendAvailable()) {
      try {
        const res = await fetch(`${BACKEND_URL}/api/trades`);
        if (res.ok) return await res.json();
      } catch (e) {
        console.warn("[PostgreSQL Backend] getTrades error:", e.message);
      }
    }

    if (!supabase) return null;
    try {
      const { data, error } = await supabase
        .from('financebro_trades')
        .select('*')
        .order('timestamp', { ascending: false });
      if (error) throw error;
      return data || [];
    } catch (e) {
      console.warn("Supabase getTrades fallback:", e.message);
      return null;
    }
  },

  // 5b. Clear Trade History
  clearTrades: async () => {
    if (await isBackendAvailable()) {
      try {
        await fetch(`${BACKEND_URL}/api/trades`, { method: 'DELETE' });
        return;
      } catch (e) {
        console.warn("[PostgreSQL Backend] clearTrades error:", e.message);
      }
    }

    if (!supabase) return;
    try {
      const { error } = await supabase
        .from('financebro_trades')
        .delete()
        .neq('id', '');
      if (error) throw error;
    } catch (e) {
      console.warn("Supabase clearTrades fallback:", e.message);
    }
  },

  // 6. Save Rules
  saveRules: async (rules) => {
    if (!rules) return;

    if (await isBackendAvailable()) {
      try {
        await fetch(`${BACKEND_URL}/api/rules`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ rules })
        });
        return;
      } catch (e) {
        console.warn("[PostgreSQL Backend] saveRules error:", e.message);
      }
    }

    if (!supabase) return;
    try {
      const { error } = await supabase
        .from('financebro_rules')
        .upsert({
          id: 'active_rules',
          rules,
          updated_at: new Date().toISOString()
        });
      if (error) throw error;
    } catch (e) {
      console.warn("Supabase saveRules fallback:", e.message);
    }
  },

  // 7. Get Rules
  getRules: async () => {
    if (await isBackendAvailable()) {
      try {
        const res = await fetch(`${BACKEND_URL}/api/rules`);
        if (res.ok) return await res.json();
      } catch (e) {
        console.warn("[PostgreSQL Backend] getRules error:", e.message);
      }
    }

    if (!supabase) return null;
    try {
      const { data, error } = await supabase
        .from('financebro_rules')
        .select('*')
        .eq('id', 'active_rules')
        .single();
      if (error && error.code !== 'PGRST116') throw error;
      return data?.rules || null;
    } catch (e) {
      console.warn("Supabase getRules fallback:", e.message);
      return null;
    }
  },

  // 8. F&O Active Positions
  getFoPositions: async () => {
    if (await isBackendAvailable()) {
      try {
        const res = await fetch(`${BACKEND_URL}/api/fo-positions`);
        if (res.ok) return await res.json();
      } catch (e) {
        console.warn("[PostgreSQL Backend] getFoPositions error:", e.message);
      }
    }

    if (!supabase) return null;
    try {
      const { data, error } = await supabase
        .from('financebro_fo_positions')
        .select('*');
      if (error) throw error;
      return (data || []).map(r => (r.data ? { ...r.data, id: r.id } : r));
    } catch (e) {
      console.warn("Supabase getFoPositions fallback:", e.message);
      return null;
    }
  },

  upsertFoPosition: async (position) => {
    if (!position?.id) return;

    if (await isBackendAvailable()) {
      try {
        await fetch(`${BACKEND_URL}/api/fo-positions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: position.id, data: position })
        });
        return;
      } catch (e) {
        console.warn("[PostgreSQL Backend] upsertFoPosition error:", e.message);
      }
    }

    if (!supabase) return;
    try {
      const { error } = await supabase
        .from('financebro_fo_positions')
        .upsert({
          id: position.id,
          data: position,
          updated_at: new Date().toISOString()
        });
      if (error) throw error;
    } catch (e) {
      console.warn("Supabase upsertFoPosition fallback:", e.message);
    }
  },

  deleteFoPosition: async (id) => {
    if (!id) return;

    if (await isBackendAvailable()) {
      try {
        await fetch(`${BACKEND_URL}/api/fo-positions/${encodeURIComponent(id)}`, { method: 'DELETE' });
        return;
      } catch (e) {
        console.warn("[PostgreSQL Backend] deleteFoPosition error:", e.message);
      }
    }

    if (!supabase) return;
    try {
      const { error } = await supabase
        .from('financebro_fo_positions')
        .delete()
        .eq('id', id);
      if (error) throw error;
    } catch (e) {
      console.warn("Supabase deleteFoPosition fallback:", e.message);
    }
  },

  clearFoPositions: async () => {
    if (await isBackendAvailable()) {
      try {
        await fetch(`${BACKEND_URL}/api/fo-positions`, { method: 'DELETE' });
        return;
      } catch (e) {
        console.warn("[PostgreSQL Backend] clearFoPositions error:", e.message);
      }
    }

    if (!supabase) return;
    try {
      const { error } = await supabase
        .from('financebro_fo_positions')
        .delete()
        .neq('id', '');
      if (error) throw error;
    } catch (e) {
      console.warn("Supabase clearFoPositions fallback:", e.message);
    }
  },

  // 9. F&O Trade History
  getFoHistory: async () => {
    if (await isBackendAvailable()) {
      try {
        const res = await fetch(`${BACKEND_URL}/api/fo-history`);
        if (res.ok) return await res.json();
      } catch (e) {
        console.warn("[PostgreSQL Backend] getFoHistory error:", e.message);
      }
    }

    if (!supabase) return null;
    try {
      const { data, error } = await supabase
        .from('financebro_fo_history')
        .select('*')
        .order('timestamp', { ascending: false });
      if (error) throw error;
      return (data || []).map(r => (r.data ? { ...r.data, id: r.id } : r));
    } catch (e) {
      console.warn("Supabase getFoHistory fallback:", e.message);
      return null;
    }
  },

  insertFoTrade: async (trade) => {
    if (!trade?.id) return;

    if (await isBackendAvailable()) {
      try {
        await fetch(`${BACKEND_URL}/api/fo-history`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: trade.id, data: trade, realized_pnl: trade.realizedPnl || 0 })
        });
        return;
      } catch (e) {
        console.warn("[PostgreSQL Backend] insertFoTrade error:", e.message);
      }
    }

    if (!supabase) return;
    try {
      const { error } = await supabase
        .from('financebro_fo_history')
        .insert([{
          id: trade.id,
          data: trade,
          timestamp: new Date().toISOString(),
          realized_pnl: trade.realizedPnl || 0
        }]);
      if (error) throw error;
    } catch (e) {
      console.warn("Supabase insertFoTrade fallback:", e.message);
    }
  },

  clearFoHistory: async () => {
    if (await isBackendAvailable()) {
      try {
        await fetch(`${BACKEND_URL}/api/fo-history`, { method: 'DELETE' });
        return;
      } catch (e) {
        console.warn("[PostgreSQL Backend] clearFoHistory error:", e.message);
      }
    }

    if (!supabase) return;
    try {
      const { error } = await supabase
        .from('financebro_fo_history')
        .delete()
        .neq('id', '');
      if (error) throw error;
    } catch (e) {
      console.warn("Supabase clearFoHistory fallback:", e.message);
    }
  },

  // 10. Live Cross-Device Realtime Subscription
  subscribeToChanges: (callback) => {
    // Connect via standard WebSocket
    if (typeof window !== 'undefined') {
      try {
        let wsUrl = 'ws://localhost:5001/ws';
        if (import.meta.env.VITE_API_URL) {
          const wsProto = import.meta.env.VITE_API_URL.startsWith('https:') ? 'wss:' : 'ws:';
          const host = import.meta.env.VITE_API_URL.replace(/^http(s?):\/\//, '');
          wsUrl = `${wsProto}//${host}/ws`;
        } else {
          const hostname = window.location.hostname;
          if (hostname === 'localhost' || hostname === '127.0.0.1') {
            wsUrl = 'ws://localhost:5001/ws';
          } else if (/^192\.168\./.test(hostname) || /^10\./.test(hostname) || /^172\.(1[6-9]|2\d|3[0-1])\./.test(hostname)) {
            const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
            wsUrl = `${wsProtocol}//${hostname}:5001/ws`;
          } else {
            wsUrl = PUBLIC_PRODUCTION_WS;
          }
        }

        const ws = new WebSocket(wsUrl);
        ws.onopen = () => {
          console.log('[FinanceBro Realtime] Connected to backend WebSocket feed at', wsUrl);
        };
        ws.onmessage = (event) => {
          try {
            const data = JSON.parse(event.data);
            if (data.type === 'postgres_changes' && data.table) {
              callback(data.table, data.payload);
            }
          } catch (e) {}
        };
        ws.onerror = () => {};
      } catch (e) {}
    }

    // Also connect to Supabase channel if Supabase client is present
    if (supabase) {
      try {
        const channel = supabase
          .channel('financebro_live_sync')
          .on('postgres_changes', { event: '*', schema: 'public', table: 'financebro_portfolio' }, (payload) => callback('portfolio', payload))
          .on('postgres_changes', { event: '*', schema: 'public', table: 'financebro_positions' }, (payload) => callback('positions', payload))
          .on('postgres_changes', { event: '*', schema: 'public', table: 'financebro_trades' }, (payload) => callback('trades', payload))
          .on('postgres_changes', { event: '*', schema: 'public', table: 'financebro_rules' }, (payload) => callback('rules', payload))
          .on('postgres_changes', { event: '*', schema: 'public', table: 'financebro_fo_positions' }, (payload) => callback('fo_positions', payload))
          .on('postgres_changes', { event: '*', schema: 'public', table: 'financebro_fo_history' }, (payload) => callback('fo_history', payload))
          .subscribe();
        return channel;
      } catch (e) {
        console.warn("Supabase Realtime subscription error:", e);
      }
    }
    return null;
  }
};
