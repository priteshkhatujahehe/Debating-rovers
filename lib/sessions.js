// Shared-session logic: the server owns turn order so two devices can never talk over each other.
const crypto = require('crypto');
const ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no look-alike characters

function buildSequence({ rounds = 1, opening = true, audience = false, closing = true } = {}) {
  const s = [];
  const pair = (phase) => s.push({ role: 'FOR', phase }, { role: 'AGAINST', phase });
  if (opening) pair('opening');
  for (let i = 0; i < Math.max(0, Math.min(5, rounds)); i++) pair('rebuttal');
  if (audience) { s.push({ role: 'MOD', phase: 'question' }); pair('answer'); }
  if (closing) pair('closing');
  return s;
}

class Sessions {
  constructor() { this.map = new Map(); }
  prune() { for (const [k, v] of this.map) if (Date.now() - v.touched > 6 * 3600e3) this.map.delete(k); }
  create(cfg = {}, hostRole = 'FOR') {
    this.prune();
    let code; do { code = Array.from(crypto.randomBytes(5), b => ALPHA[b % ALPHA.length]).join(''); } while (this.map.has(code));
    const s = { code, cfg, seq: buildSequence(cfg), idx: 0, events: [], claimed: new Set([hostRole]), touched: Date.now() };
    this.map.set(code, s); return s;
  }
  get(code) { const s = this.map.get(String(code || '').toUpperCase()); if (s) s.touched = Date.now(); return s || null; }
  join(code, role) {
    const s = this.get(code); if (!s) return { error: 'not_found' };
    if (!['FOR', 'AGAINST'].includes(role)) return { error: 'bad_role' };
    if (s.claimed.has(role)) return { error: 'role_taken' };
    s.claimed.add(role); return { session: s };
  }
  // Accept a turn only from the debater whose turn it is.
  post(code, { role, text = '', skipped = false }) {
    const s = this.get(code); if (!s) return { error: 'not_found' };
    const cur = s.seq[s.idx];
    if (!cur) return { error: 'finished' };
    if (cur.role !== role) return { error: 'not_your_turn' };
    const ev = { n: s.events.length, role, phase: cur.phase, text: String(text).slice(0, 4000), skipped: !!skipped };
    s.events.push(ev); s.idx++; return { event: ev, session: s };
  }
  view(s, since = 0) {
    return { code: s.code, cfg: s.cfg, seq: s.seq, idx: s.idx, done: s.idx >= s.seq.length, events: s.events.slice(since), claimed: [...s.claimed] };
  }
}
module.exports = { Sessions, buildSequence };
