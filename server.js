// Debate Rover backend. Node 18+, zero npm dependencies.
// Holds the AI key, serves the UI, and runs shared sessions through Supabase.
const http = require('http'), fs = require('fs'), path = require('path');
const { createStore } = require('./lib/store');

// Tiny .env loader (real environment variables win). Values are never printed or logged.
try { for (const l of fs.readFileSync(path.join(__dirname, '.env'), 'utf8').split(/\r?\n/)) {
  const m = l.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/); if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, ''); } } catch {}

const env = () => process.env;
let runtimeKey = null; // optional, memory-only, never written to disk
const apiKey = () => runtimeKey || env().AI_API_KEY || env().AI_GATEWAY_API_KEY || env().OPENAI_API_KEY || '';
const baseUrl = () => (env().AI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, ''); // Vercel AI Gateway or OpenAI
const model = () => env().OPENAI_MODEL || (baseUrl().includes('ai-gateway.vercel.sh') ? 'openai/gpt-4o-mini' : 'gpt-4o-mini');
const store = createStore(env());
const hits = new Map();
const PUB = path.join(__dirname, 'public');
const MIME = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml' };

class HttpError extends Error { constructor(status, code, message) { super(message); this.status = status; this.code = code; } }

async function chat(messages, max = 450) {
  if (!apiKey()) throw new HttpError(503, 'missing_key', 'No AI key is set on the server. Add AI_API_KEY to .env and restart.');
  let r;
  try {
    r = await fetch(baseUrl() + '/chat/completions', { method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + apiKey() },
      body: JSON.stringify({ model: model(), messages, max_completion_tokens: max }) });
  } catch { throw new HttpError(502, 'connection', 'Could not reach the AI gateway. Check AI_BASE_URL and your internet connection.'); }
  if (r.status === 401) throw new HttpError(502, 'invalid_key', 'The AI gateway rejected the key. Check AI_API_KEY in .env.');
  if (r.status === 429) throw new HttpError(429, 'rate_limited', 'AI rate limit or credit limit reached. Wait a moment, or check your Vercel usage.');
  if (r.status === 404 || r.status === 400) throw new HttpError(502, 'bad_model', `The AI gateway rejected the request (status ${r.status}). Check OPENAI_MODEL. On the gateway use openai/gpt-4o-mini.`);
  if (!r.ok) throw new HttpError(502, 'upstream', 'The AI gateway returned an error (status ' + r.status + ').');
  const j = await r.json();
  return (j.choices?.[0]?.message?.content || '').trim();
}

const clip = (s, n) => String(s ?? '').slice(0, n);
const RULES = 'Speak naturally for being read aloud: no markdown, no lists. Never invent citations, URLs, quotes or precise statistics. If you state a factual claim you are not certain of, add "(needs checking)". Be respectful and attack arguments, not people.';
const PHASE = { opening: 'Give your opening statement.', rebuttal: 'Rebut your opponent\'s latest points directly, then add one new point.', answer: 'Answer the audience question from your side.', closing: 'Give your closing statement: summarise your strongest points and respond to the best opposing point.' };

function turnPrompt(b) {
  const topic = clip(b.topic, 300), role = b.role, secs = Math.max(15, Math.min(300, +b.seconds || 60)), words = Math.round(secs * 2);
  const tone = clip(b.tone || 'friendly', 40), diff = clip(b.difficulty || 'medium', 20);
  const log = (Array.isArray(b.transcript) ? b.transcript : []).slice(-12).map(e => `${e.role}${e.phase ? ' (' + e.phase + ')' : ''}: ${clip(e.text, 1500)}`).join('\n');
  if (role === 'MOD') return [{ role: 'system', content: `You are a neutral debate moderator. ${RULES}` },
    { role: 'user', content: `Debate topic: "${topic}". Ask ONE short audience question (max 30 words) that both sides can answer.` }];
  return [{ role: 'system', content: `You are a debater arguing ${role === 'FOR' ? 'FOR (in favour of)' : 'AGAINST'} the topic: "${topic}". Tone: ${tone}. Difficulty: ${diff} (easy = simple clear points; hard = sharp, anticipates counterarguments). Use at most ${words} words. ${RULES}` },
    { role: 'user', content: `Debate so far:\n${log || '(nothing yet)'}\n\nYour task: ${PHASE[b.phase] || PHASE.opening}` }];
}

const JOIN_ERR = { not_found: [404, 'Session not found. Check the join code.'], role_taken: [409, 'That side is already taken in this session.'], bad_role: [400, 'Pick FOR or AGAINST.'] };
const TURN_ERR = { not_found: [404, 'Session not found.'], not_your_turn: [409, 'It is not your turn yet.'], finished: [409, 'The debate has already finished.'] };

const routes = {
  'GET /api/status': () => ({ hasKey: !!apiKey(), model: model(), endpoint: new URL(baseUrl()).host, storage: store.kind, accessTokenRequired: !!env().ACCESS_TOKEN, runtimeKeyAllowed: env().ALLOW_RUNTIME_KEY === 'true' }),
  'POST /api/turn': async (b) => { if (!['FOR', 'AGAINST', 'MOD'].includes(b.role)) throw new HttpError(400, 'bad_input', 'Bad role.'); return { text: await chat(turnPrompt(b), 600) }; },
  'POST /api/prep': async (b) => ({ text: await chat([{ role: 'system', content: 'You are a debate coach. ' + RULES }, { role: 'user', content: `Topic: "${clip(b.topic, 300)}". Give: a 3-sentence overview, 3 arguments FOR, 3 arguments AGAINST, and 3 questions to consider. Label sections plainly. Mark anything factual that should be checked.` }], 900) }),
  'POST /api/feedback': async (b) => ({ text: await chat([{ role: 'system', content: 'You are a constructive debate coach, not an objective judge. ' + RULES }, { role: 'user', content: `Topic: "${clip(b.topic, 300)}". The human debated ${clip(b.humanRole, 10)}. Transcript:\n${clip(b.transcript, 12000)}\n\nScore the human 1-5 on clarity, relevance, evidence, responsiveness with one sentence each, then 2 strengths and 2 things to improve. End by saying this is one AI's opinion and may be wrong.` }], 700) }),
  'POST /api/admin/key': (b, req) => {
    if (env().ALLOW_RUNTIME_KEY !== 'true' || !env().ADMIN_TOKEN) throw new HttpError(403, 'disabled', 'Runtime key entry is disabled. Use .env instead.');
    if (req.headers['x-admin-token'] !== env().ADMIN_TOKEN) throw new HttpError(401, 'unauthorized', 'Wrong admin token.');
    runtimeKey = clip(b.key, 300).trim() || null; return { ok: true, hasKey: !!apiKey() };
  },
  'POST /api/session': (b) => {
    const hostRole = b.hostRole === 'AGAINST' ? 'AGAINST' : 'FOR';
    return store.create({
      topic: clip(b.topic, 300), tone: clip(b.tone, 40), difficulty: clip(b.difficulty, 20),
      seconds: Math.max(15, Math.min(300, +b.seconds || 60)), rounds: +b.rounds || 1,
      opening: b.opening !== false, audience: !!b.audience, closing: b.closing !== false, mode: clip(b.mode, 20),
    }, hostRole);
  },
};

function send(res, status, obj, extra = {}) { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...cors(), ...extra }); res.end(JSON.stringify(obj)); }
function cors() { const o = env().ALLOWED_ORIGIN; return o ? { 'Access-Control-Allow-Origin': o, 'Access-Control-Allow-Headers': 'Content-Type,X-Access-Token,X-Admin-Token', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS' } : {}; }
const body = (req) => new Promise((ok, no) => { let d = ''; req.on('data', c => { d += c; if (d.length > 60000) { no(new HttpError(413, 'too_big', 'Request too large.')); req.destroy(); } }); req.on('end', () => { try { ok(d ? JSON.parse(d) : {}); } catch { no(new HttpError(400, 'bad_json', 'Bad JSON.')); } }); });

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x'); const p = url.pathname;
  try {
    if (req.method === 'OPTIONS') { res.writeHead(204, cors()); return res.end(); }
    if (p.startsWith('/api/')) {
      if (env().ACCESS_TOKEN && p !== '/api/status' && req.headers['x-access-token'] !== env().ACCESS_TOKEN) throw new HttpError(401, 'unauthorized', 'Wrong or missing access token (Settings).');
      if (p === '/api/turn' || p === '/api/prep' || p === '/api/feedback') { // per-device limit protects your AI credit
        const ip = req.socket.remoteAddress, now = Date.now(), a = (hits.get(ip) || []).filter(t => now - t < 60000);
        if (a.length >= 40) throw new HttpError(429, 'rate_limited', 'Too many requests from this device. Wait a minute.'); a.push(now); hits.set(ip, a); }
      let m;
      if ((m = p.match(/^\/api\/session\/([A-Za-z0-9]+)(\/join|\/turn)?$/))) {
        const code = m[1];
        if (!m[2] && req.method === 'GET') {
          const v = await store.get(code, +url.searchParams.get('since') || 0);
          if (!v) throw new HttpError(404, 'not_found', 'Session not found. Check the join code.');
          return send(res, 200, v);
        }
        if (m[2] === '/join' && req.method === 'POST') {
          const r = await store.join(code, (await body(req)).role);
          if (r.error) { const [st, msg] = JOIN_ERR[r.error] || [400, 'Could not join.']; throw new HttpError(st, r.error, msg); }
          return send(res, 200, r.view);
        }
        if (m[2] === '/turn' && req.method === 'POST') {
          const r = await store.post(code, await body(req));
          if (r.error) { const [st, msg] = TURN_ERR[r.error] || [409, 'Turn rejected.']; throw new HttpError(st, r.error, msg); }
          return send(res, 200, { event: r.event });
        }
      }
      const h = routes[req.method + ' ' + p]; if (!h) throw new HttpError(404, 'not_found', 'Unknown API route.');
      return send(res, 200, await h(req.method === 'POST' ? await body(req) : {}, req));
    }
    const file = path.join(PUB, p === '/' ? 'index.html' : path.normalize(p).replace(/^(\.\.[/\\])+/, ''));
    if (!file.startsWith(PUB) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' }); fs.createReadStream(file).pipe(res);
  } catch (e) {
    const st = e.status || 500; send(res, st, { error: e.code || 'server_error', message: e.status ? e.message : 'Unexpected server error.' }); // never echo secrets
  }
});// Vercel invokes this file as a serverless function, so its default CommonJS
// export must be a request handler. Keep the named exports for local use/tests.
module.exports = (req, res) => server.emit('request', req, res);
module.exports.server = server;
module.exports.store = store;
if (require.main === module) {
  const port = +env().PORT || 3000;
  server.listen(port, '0.0.0.0', () => {
    console.log(`Debate Rover running: http://localhost:${port}`);
    console.log(`  AI key: ${apiKey() ? 'found' : 'MISSING (see .env)'} | model: ${model()} | endpoint: ${baseUrl()}`);
    console.log(`  Sessions: ${store.kind === 'supabase' ? 'Supabase (shared between rovers)' : 'MEMORY (rovers on other computers cannot join)'}`);
  });
}
