// Shared session storage. Uses Supabase when configured, so rovers on different computers share
// sessions. Falls back to memory (one computer only, and used by tests). Both expose the same API.
const crypto = require('crypto');
const { Sessions, buildSequence } = require('./sessions');
const ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no look-alike characters

class StoreError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}

const randomCode = () => Array.from(crypto.randomBytes(5), b => ALPHA[b % ALPHA.length]).join('');
const looksValid = (code) => /^[A-Z0-9]{5}$/.test(String(code || '').toUpperCase());

function toView(row, since = 0) {
  return {
    code: row.code, cfg: row.cfg, seq: row.seq, idx: row.idx,
    done: row.idx >= row.seq.length,
    events: (row.events || []).slice(since),
    claimed: row.claimed || [],
  };
}

class MemoryStore {
  constructor() { this.kind = 'memory'; this.s = new Sessions(); }
  async create(cfg, hostRole) { return this.s.view(this.s.create(cfg, hostRole)); }
  async get(code, since = 0) { const s = this.s.get(code); return s ? this.s.view(s, since) : null; }
  async join(code, role) {
    const r = this.s.join(code, role);
    return r.error ? r : { view: this.s.view(r.session) };
  }
  async post(code, body) { const r = this.s.post(code, body); return r.error ? r : { event: r.event }; }
}

class SupabaseStore {
  constructor(url, key) { this.kind = 'supabase'; this.url = url.replace(/\/$/, ''); this.key = key; }

  async req(p, { method = 'GET', body, prefer } = {}) {
    let r;
    try {
      r = await fetch(`${this.url}/rest/v1/${p}`, {
        method,
        headers: {
          apikey: this.key, Authorization: `Bearer ${this.key}`, 'Content-Type': 'application/json',
          ...(prefer ? { Prefer: prefer } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch { throw new StoreError(502, 'db_unreachable', 'Cannot reach Supabase. Check SUPABASE_URL and your internet connection.'); }
    const text = await r.text();
    let j = null; try { j = text ? JSON.parse(text) : null; } catch {}
    if (r.status === 409) throw new StoreError(409, 'conflict', 'Code already in use.');
    if (!r.ok) throw new StoreError(502, 'db_error',
      `Supabase returned ${r.status}${j && j.message ? ': ' + j.message : ''}. Check SUPABASE_SERVICE_ROLE_KEY, and that you ran supabase/schema.sql.`);
    return j;
  }

  rpc(name, args) { return this.req(`rpc/${name}`, { method: 'POST', body: args }); }

  async create(cfg, hostRole) {
    // Tidy sessions untouched for 6 hours. Failure here is harmless.
    const old = new Date(Date.now() - 6 * 3600e3).toISOString();
    await this.req(`debate_sessions?touched=lt.${encodeURIComponent(old)}`, { method: 'DELETE' }).catch(() => {});
    for (let i = 0; i < 5; i++) {
      const row = {
        code: randomCode(), cfg, seq: buildSequence(cfg), idx: 0, events: [],
        claimed: [hostRole], touched: new Date().toISOString(),
      };
      try {
        const [saved] = await this.req('debate_sessions', { method: 'POST', body: row, prefer: 'return=representation' });
        return toView(saved);
      } catch (e) { if (e.code !== 'conflict') throw e; } // code clash: try another
    }
    throw new StoreError(503, 'busy', 'Could not create a session code. Please try again.');
  }

  async get(code, since = 0) {
    if (!looksValid(code)) return null;
    const rows = await this.req(`debate_sessions?code=eq.${String(code).toUpperCase()}&select=*`);
    return rows && rows[0] ? toView(rows[0], since) : null;
  }

  async join(code, role) {
    const r = await this.rpc('join_debate', { p_code: String(code || '').toUpperCase(), p_role: String(role || '') });
    if (r.error) return r;
    const view = await this.get(code);
    return view ? { view } : { error: 'not_found' };
  }

  async post(code, body = {}) {
    return this.rpc('post_turn', {
      p_code: String(code || '').toUpperCase(),
      p_role: String(body.role || ''),
      p_text: String(body.text ?? '').slice(0, 4000),
      p_skipped: !!body.skipped,
    });
  }
}

function createStore(env = process.env) {
  if (env.STORAGE !== 'memory' && env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY) {
    return new SupabaseStore(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY);
  }
  return new MemoryStore();
}

module.exports = { createStore, StoreError, MemoryStore, SupabaseStore };
