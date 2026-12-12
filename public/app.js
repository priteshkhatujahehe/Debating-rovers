// Debate Rover frontend. No keys here: all AI calls go through the backend.
const $ = (id) => document.getElementById(id);
const store = { get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set: (k, v) => localStorage.setItem(k, JSON.stringify(v)) };
let S = null, busy = false, paused = false, muted = false, left = 0, endNow = null, skipFlag = false, retryAt = 0, gen = 0, rec = null;
const synth = window.speechSynthesis;

function toast(msg) { const d = document.createElement('div'); d.textContent = msg; $('toast').append(d); setTimeout(() => d.remove(), 9000); }
function showTab(t) { document.querySelectorAll('main > section').forEach(s => s.hidden = s.id !== 'tab-' + t); document.querySelectorAll('nav button').forEach(b => b.dataset.tab === t ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')); if (t === 'history') renderHist(); if (t === 'settings') checkStatus(); }
document.querySelectorAll('nav button').forEach(b => b.onclick = () => showTab(b.dataset.tab));

async function api(path, method = 'GET', body) {
  const base = (store.get('backend', '') || '').replace(/\/$/, '');
  let r; try { r = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); }
  catch { throw new Error('Cannot reach the Debate Rover server. Is it running, and is the Backend URL in Settings correct?'); }
  const j = await r.json().catch(() => ({})); if (!r.ok) { const e = new Error(j.message || 'Server error ' + r.status); e.code = j.error; throw e; } return j;
}

// ---------- Settings ----------
async function checkStatus() {
  try { const s = await api('/api/status'); $('stat').textContent = (s.hasKey ? '✅ OpenAI key found on the server.' : '❌ No OpenAI key on the server. Add OPENAI_API_KEY to .env and restart.') + `\nModel: ${s.model}`; }
  catch (e) { $('stat').textContent = '❌ ' + e.message; }
}
$('backend').value = store.get('backend', ''); $('rate').value = store.get('rate', 1);
$('saveSet').onclick = () => { store.set('backend', $('backend').value.trim()); store.set('rate', $('rate').value); store.set('voice', $('voice').value); checkStatus(); };
$('sendKey').onclick = async () => { try { const base = store.get('backend', '').replace(/\/$/, ''); const r = await fetch(base + '/api/admin/key', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Admin-Token': $('admin').value }, body: JSON.stringify({ key: $('key').value }) }); const j = await r.json(); if (!r.ok) throw new Error(j.message); $('key').value = ''; $('admin').value = ''; toast('Key accepted by the server.'); checkStatus(); } catch (e) { toast(e.message); } };
function loadVoices() { const v = synth ? synth.getVoices() : []; $('voice').innerHTML = ''; v.forEach(x => { const o = document.createElement('option'); o.value = x.name; o.textContent = `${x.name} (${x.lang})`; $('voice').append(o); }); $('voice').value = store.get('voice', ''); }
if (synth) { loadVoices(); synth.onvoiceschanged = loadVoices; }

// ---------- Setup form ----------
function syncMode() { const m = $('mode').value; $('roleL').hidden = m === 'ai'; $('codeL').hidden = m !== 'join'; }
$('mode').onchange = syncMode; syncMode();

$('start').onclick = async () => {
  const mode = $('mode').value, role = $('role').value;
  try {
    let v;
    if (mode === 'join') {
      const code = $('code').value.trim().toUpperCase(); if (code.length !== 5) return toast('Enter the 5-letter join code from the host.');
      await api('/api/session/' + code); v = await api(`/api/session/${code}/join`, 'POST', { role });
    } else {
      if (!$('topic').value.trim()) return toast('Please enter a topic first.');
      v = await api('/api/session', 'POST', { topic: $('topic').value.trim(), mode, hostRole: role, seconds: +$('seconds').value, rounds: +$('rounds').value, difficulty: $('difficulty').value, tone: $('tone').value, opening: $('opening').checked, audience: $('audience').checked, closing: $('closing').checked });
    }
    begin(v, mode, role);
  } catch (e) { toast(e.message); }
};

function begin(v, mode, role) {
  $('debateEmpty').hidden = true;
  $('activeRoom').hidden = false;
  S = { ...v, mode, role, saved: false, announced: -1 }; S.events = v.events.slice(); S.cfgFull = { moderator: $('moderator').checked };
  const mine = mode === 'join' || mode === 'host' ? ($('selfspeak').checked ? 'human' : 'ai') : null;
  S.ctl = mode === 'ai' ? { FOR: 'ai', AGAINST: 'ai', MOD: 'local' }
    : mode === 'human' ? { [role]: 'human', [role === 'FOR' ? 'AGAINST' : 'FOR']: 'ai', MOD: 'local' }
    : { [role]: mine, [role === 'FOR' ? 'AGAINST' : 'FOR']: 'remote', MOD: mode === 'host' ? 'local' : 'remote' };
  busy = false; paused = false; $('log').innerHTML = ''; $('fbOut').textContent = ''; $('caption').textContent = 'Waiting…';
  $('dTopic').textContent = v.cfg.topic + (mode === 'host' ? `   — join code: ${v.code}` : mode === 'join' ? ` — code ${v.code}` : '');
  S.events.forEach(addLog); showTab('debate'); S.t = ++gen; poll(S.t);
}

function addLog(e) { const li = document.createElement('li'); li.className = e.role; li.textContent = `${e.role} · ${e.phase}${e.skipped ? ' (skipped)' : ''}: ${e.text || '—'}`; $('log').append(li); }
const LABEL = { opening: 'Opening statement', rebuttal: 'Rebuttal', question: 'Audience question', answer: 'Audience answer', closing: 'Closing statement' };
const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.max(0, Math.ceil(s % 60))).padStart(2, '0')}`;

// ---------- Main loop: server owns turn order; each device only acts on its own turns ----------
async function poll(t) {
  while (S && S.t === t) {
    try {
      const v = await api(`/api/session/${S.code}?since=${S.events.length}`);
      v.events.forEach(e => { S.events.push(e); addLog(e); if (S.ctl[e.role] === 'remote' && e.text) { $('caption').textContent = `${e.role}: ${e.text}`; } });
      S.idx = v.idx; S.done = v.done; S.seq = v.seq;
      if (S.done) { finish(); break; }
      const cur = S.seq[S.idx], c = S.ctl[cur.role], rd = Math.floor(S.idx / 2) + 1;
      $('sRound').textContent = LABEL[cur.phase]; $('sTurn').textContent = cur.role === 'MOD' ? 'Moderator' : `${cur.role}'s turn` + (c === 'human' ? ' (you)' : c === 'remote' ? ' (other rover)' : '');
      if (!busy && c !== 'remote' && Date.now() >= retryAt) runTurn(t, cur, c);
    } catch (e) { if (S && S.t === t) { toast(e.message); retryAt = Date.now() + 4000; } }
    await new Promise(r => setTimeout(r, 1000));
  }
}

function newTurnTimer(secs) { left = secs; skipFlag = false; return new Promise(r => { endNow = r; }); }
setInterval(() => { if (!S || !busy) return; $('sTime').textContent = fmt(left); if (!paused && left > 0 && endNow) { left -= 0.25; if (left <= 0) endNow('time'); } }, 250);

async function runTurn(t, cur, c) {
  busy = true; const idx = S.idx; let text = '', skipped = false;
  const secs = cur.role === 'MOD' ? 25 : S.cfg.seconds;
  const endP = newTurnTimer(1e9); $('humanBox').hidden = true; $('sTime').textContent = fmt(secs);
  try {
    if (S.cfgFull.moderator && cur.role !== 'MOD') await Promise.race([speak(`${LABEL[cur.phase]}. ${cur.role}, you have ${secs} seconds.`), endP]);
    if (c === 'human') {
      $('humanBox').hidden = false; $('said').value = ''; $('said').focus(); left = secs; await endP; text = $('said').value.trim(); stopMic(); $('humanBox').hidden = true;
    } else {
      $('caption').textContent = 'Thinking…';
      const r = await api('/api/turn', 'POST', { topic: S.cfg.topic, role: cur.role, phase: cur.phase, seconds: secs, tone: S.cfg.tone, difficulty: S.cfg.difficulty, transcript: S.events });
      if (S.t !== t) return; text = r.text; $('caption').textContent = `${cur.role}: ${text}`; left = secs;
      if (!skipFlag) await Promise.race([speak(text), endP]);
    }
    skipped = skipFlag; if (skipped) text = '';
    if (synth) synth.cancel(); document.getElementById('rover').classList.remove('speaking');
    if (S.t !== t) return;
    await api(`/api/session/${S.code}/turn`, 'POST', { role: cur.role, text, skipped });
  } catch (e) { if (e.code !== 'not_your_turn') { toast(e.message); retryAt = Date.now() + 8000; } }
  finally { if (S && S.t === t) { busy = false; endNow = null; } }
}

// ---------- Speech ----------
function speak(text) {
  return new Promise(res => {
    if (muted || !synth) return setTimeout(res, Math.max(2000, text.split(/\s+/).length / 3 * 1000));
    synth.cancel(); const u = new SpeechSynthesisUtterance(text); u.rate = +store.get('rate', 1);
    const v = synth.getVoices().find(x => x.name === store.get('voice', '')); if (v) u.voice = v;
    u.onend = u.onerror = () => { $('rover').classList.remove('speaking'); res(); }; $('rover').classList.add('speaking'); synth.speak(u);
  });
}
function stopMic() { if (rec) { try { rec.stop(); } catch {} rec = null; $('mic').textContent = '🎤 Start mic'; } }
$('mic').onclick = () => {
  if (rec) return stopMic();
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition; if (!SR) return toast('Speech-to-text is not supported in this browser (try Chrome or Edge). You can type instead.');
  if (synth && synth.speaking) synth.cancel(); // never listen while a voice is speaking
  rec = new SR(); rec.continuous = true; rec.interimResults = false; rec.lang = navigator.language || 'en-US';
  rec.onresult = (e) => { for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) $('said').value += (e.results[i][0].transcript.trim() + ' '); };
  rec.onerror = (e) => { toast(e.error === 'not-allowed' || e.error === 'service-not-allowed' ? 'Microphone blocked. Allow microphone access in the browser address bar (needs https or localhost), then try again.' : e.error === 'no-speech' ? 'No speech heard. Check the microphone.' : 'Microphone error: ' + e.error); stopMic(); };
  rec.onend = () => { if (rec) stopMic(); }; rec.start(); $('mic').textContent = '⏹ Stop mic';
};

// ---------- Controls ----------
$('submit').onclick = () => endNow && endNow('submit');
$('skip').onclick = () => { skipFlag = true; if (endNow) endNow('skip'); };
$('pause').onclick = () => { paused = !paused; $('pause').textContent = paused ? 'Resume' : 'Pause'; if (synth) paused ? synth.pause() : synth.resume(); };
$('mute').onclick = () => { muted = !muted; $('mute').setAttribute('aria-pressed', muted); $('mute').textContent = muted ? 'Unmute' : 'Mute'; if (muted && synth) synth.cancel(); };
$('replay').onclick = () => { if (busy && synth && synth.speaking) return toast('Wait for the current speaker to finish.'); const e = [...(S?.events || [])].reverse().find(x => x.text); if (e) speak(e.text); };
async function restart(swap) { if (!S) return; if (swap && S.mode !== 'ai') $('role').value = S.role === 'FOR' ? 'AGAINST' : 'FOR'; if (synth) synth.cancel(); S.t = 0; busy = false; if (S.mode === 'join') { showTab('setup'); return toast('Joiners: ask the host to restart, then enter the new code.'); } $('start').click(); }
$('restart').onclick = () => restart(false); $('swap').onclick = () => restart(true);
function transcriptText() { return `Debate Rover transcript\nTopic: ${S.cfg.topic}\nDate: ${new Date().toLocaleString()}\nNote: AI claims are unverified.\n\n` + S.events.map(e => `${e.role} (${e.phase})${e.skipped ? ' [skipped]' : ''}: ${e.text}`).join('\n\n'); }
$('export').onclick = () => { if (!S) return; const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([transcriptText()], { type: 'text/plain' })); a.download = 'debate-transcript.txt'; a.click(); URL.revokeObjectURL(a.href); };
$('fb').onclick = async () => { if (!S) return; $('fbOut').textContent = 'Thinking…'; try { $('fbOut').textContent = (await api('/api/feedback', 'POST', { topic: S.cfg.topic, humanRole: S.mode === 'ai' ? 'both sides (AI vs AI)' : S.role, transcript: transcriptText() })).text; } catch (e) { $('fbOut').textContent = ''; toast(e.message); } };
$('prepBtn').onclick = async () => { const t = $('topic').value.trim(); if (!t) return toast('Enter a topic on the Setup tab first.'); $('prepOut').textContent = 'Thinking…'; try { $('prepOut').textContent = (await api('/api/prep', 'POST', { topic: t })).text + '\n\n⚠ AI-generated; check facts yourself.'; } catch (e) { $('prepOut').textContent = ''; toast(e.message); } };

function finish() {
  $('sTurn').textContent = 'Debate finished'; $('sRound').textContent = 'Done'; $('sTime').textContent = '–'; $('humanBox').hidden = true;
  if (!S.saved) { S.saved = true; const h = store.get('dr_hist', []); h.unshift({ date: new Date().toLocaleString(), topic: S.cfg.topic, text: transcriptText() }); store.set('dr_hist', h.slice(0, 30)); }
}
function renderHist() { const h = store.get('dr_hist', []); $('hist').innerHTML = ''; $('clearHist').hidden = !h.length; if (!h.length) $('hist').textContent = 'Your completed debates and transcripts will appear here.'; h.forEach(x => { const li = document.createElement('li'), d = document.createElement('details'), s = document.createElement('summary'), p = document.createElement('pre'); s.textContent = `${x.date} — ${x.topic}`; p.className = 'out'; p.textContent = x.text; d.append(s, p); li.append(d); $('hist').append(li); }); }
$('clearHist').onclick = () => { store.set('dr_hist', []); renderHist(); };
document.addEventListener('keydown', (e) => { if (e.target.matches('input,textarea,select')) { if (e.key === 'Enter' && e.ctrlKey && e.target.id === 'said') $('submit').click(); return; } if (!S || $('tab-debate').hidden || e.target.closest('button,summary,a')) return; if (e.key === ' ') { e.preventDefault(); $('pause').click(); } if (e.key === 'm') $('mute').click(); if (e.key === 's') $('skip').click(); });
