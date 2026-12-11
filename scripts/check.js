// Checks Supabase and the AI gateway before a session. Run with: npm run check
const fs = require('fs'), path = require('path');
try { for (const l of fs.readFileSync(path.join(__dirname, '..', '.env'), 'utf8').split(/\r?\n/)) {
  const m = l.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/); if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, ''); } } catch {}

const env = process.env;
const ok = (m) => console.log('  OK    ' + m);
const fail = (m) => console.log('  FAIL  ' + m);
const skip = (m) => console.log('  SKIP  ' + m);

(async () => {
  console.log('Supabase:');
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    skip('not configured. Rovers will NOT share sessions.');
  } else {
    const base = env.SUPABASE_URL.replace(/\/$/, ''), key = env.SUPABASE_SERVICE_ROLE_KEY;
    try {
      const r = await fetch(`${base}/rest/v1/debate_sessions?select=code&limit=1`, { headers: { apikey: key, Authorization: 'Bearer ' + key } });
      if (r.ok) ok('connected, and the debate_sessions table exists');
      else fail(`Supabase answered ${r.status}. 401 = wrong key (use service_role). 404 = run supabase/schema.sql.`);
    } catch { fail('cannot reach SUPABASE_URL. Check the spelling and your internet connection.'); }
  }

  console.log('AI gateway:');
  const key = env.AI_API_KEY || env.AI_GATEWAY_API_KEY || env.OPENAI_API_KEY;
  if (!key) { fail('no AI_API_KEY in .env'); return; }
  const base = (env.AI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');
  const model = env.OPENAI_MODEL || (base.includes('ai-gateway.vercel.sh') ? 'openai/gpt-4o-mini' : 'gpt-4o-mini');
  try {
    const r = await fetch(base + '/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
      body: JSON.stringify({ model, messages: [{ role: 'user', content: 'Say OK.' }], max_completion_tokens: 5 }),
    });
    if (r.ok) ok(`model ${model} answered`);
    else fail(`status ${r.status}. 401 = bad key, 400/404 = wrong model name, 429 = no credit left.`);
  } catch { fail('cannot reach ' + base); }
})();
