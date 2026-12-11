const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const { Sessions, buildSequence } = require('../lib/sessions');
const { createStore } = require('../lib/store');

test('sequence has opening, rebuttals, closing in FOR/AGAINST order', () => {
  const s = buildSequence({ rounds: 2 }); assert.equal(s.length, 8);
  assert.deepEqual(s.slice(0, 2).map(x => x.role), ['FOR', 'AGAINST']);
});
test('only the debater whose turn it is may speak; turns advance', () => {
  const ss = new Sessions(), s = ss.create({ rounds: 0 }, 'FOR');
  assert.equal(ss.post(s.code, { role: 'AGAINST', text: 'x' }).error, 'not_your_turn');
  assert.ok(ss.post(s.code, { role: 'FOR', text: 'hi' }).event);
  assert.equal(ss.post(s.code, { role: 'FOR', text: 'again' }).error, 'not_your_turn');
  assert.ok(ss.post(s.code, { role: 'AGAINST', text: 'yo' }).event);
});
test('role can only be claimed once; unknown code rejected; session finishes', () => {
  const ss = new Sessions(), s = ss.create({ rounds: 0, closing: false }, 'FOR');
  assert.equal(ss.join(s.code, 'FOR').error, 'role_taken'); assert.ok(ss.join(s.code, 'AGAINST').session);
  assert.equal(ss.join('NOPE1', 'FOR').error, 'not_found');
  ss.post(s.code, { role: 'FOR', text: 'a' }); ss.post(s.code, { role: 'AGAINST', text: 'b' });
  assert.equal(ss.post(s.code, { role: 'FOR', text: 'c' }).error, 'finished'); assert.ok(ss.view(s).done);
});
test('memory store runs a turn-based session', async () => {
  const st = createStore({ STORAGE: 'memory' });
  const v = await st.create({ rounds: 0 }, 'FOR');
  assert.equal((await st.post(v.code, { role: 'AGAINST', text: 'x' })).error, 'not_your_turn');
  assert.ok((await st.post(v.code, { role: 'FOR', text: 'hi' })).event);
  assert.equal((await st.join(v.code, 'FOR')).error, 'role_taken');
  assert.ok((await st.join(v.code, 'AGAINST')).view);
});
test('frontend and repo files contain no API key patterns', () => {
  const bad = /sk-[A-Za-z0-9_-]{16,}/;
  for (const f of ['public/app.js', 'public/index.html', 'server.js', '.env.example', 'README.md']) { const p = path.join(__dirname, '..', f); if (fs.existsSync(p)) assert.ok(!bad.test(fs.readFileSync(p, 'utf8')), f); }
  assert.ok(!fs.existsSync(path.join(__dirname, '..', '.env.test-leak')));
});
test('Supabase service key never reaches the browser', () => {
  const dir = path.join(__dirname, '..', 'public');
  for (const f of fs.readdirSync(dir)) assert.ok(!/service_role|SUPABASE_SERVICE/i.test(fs.readFileSync(path.join(dir, f), 'utf8')), f);
});
test('server never reveals the key and gives clear errors', async () => {
  process.env.STORAGE = 'memory'; // tests never touch Supabase
  process.env.AI_API_KEY = 'vck_test_SECRET1234567890abcd'; process.env.ACCESS_TOKEN = 'pw';
  const { server } = require('../server.js'); await new Promise(r => server.listen(0, r)); const base = 'http://localhost:' + server.address().port;
  const st = await (await fetch(base + '/api/status')).text(); assert.ok(!st.includes('SECRET1234')); assert.ok(st.includes('"hasKey":true'));
  const noTok = await fetch(base + '/api/turn', { method: 'POST', body: '{"role":"FOR"}' }); assert.equal(noTok.status, 401);
  const bad = await fetch(base + '/api/turn', { method: 'POST', headers: { 'X-Access-Token': 'pw' }, body: '{"role":"HACK"}' }); assert.equal(bad.status, 400);
  const pub = await (await fetch(base + '/app.js')).text(); assert.ok(!pub.includes('SECRET1234'));
  delete process.env.AI_API_KEY; delete process.env.ACCESS_TOKEN; delete process.env.STORAGE; server.close();
});
