# Debate Rover 🤖🎙️
An AI debate buddy for your browser, usable on a Raspberry Pi rover with a speaker (and optional microphone).
Modes: **Me vs AI**, **AI vs AI** (one device), and **two rovers** (two devices, shared session with a join code).

**Why this stack:** plain Node.js (18+) with *zero npm dependencies* plus a plain HTML/CSS/JS frontend. Nothing to install except Node, and it runs on a Raspberry Pi. Voice uses the browser's built-in speech features (free, no extra keys).

## 1. Run it locally
1. Install Node.js LTS from https://nodejs.org (check: `node -v` shows 18 or higher).
2. Unzip the project, open a terminal in the folder.
3. Copy `.env.example` to `.env` (Windows: `copy .env.example .env`; Mac/Linux: `cp .env.example .env`).
4. Paste your key after `AI_API_KEY=` in `.env`. **OpenAI users:** key from https://platform.openai.com/api-keys, leave `AI_BASE_URL` as is. **Vercel AI Gateway users:** key from the Vercel dashboard (AI Gateway → API Keys), set `AI_BASE_URL=https://ai-gateway.vercel.sh/v1` and `OPENAI_MODEL=openai/gpt-4o-mini` (or any model ID from your gateway's model list). **This file is the only place the key goes.**
5. Run `npm start`, then open http://localhost:3000. Use **Chrome or Edge** for the best speech support.
6. Run checks any time with `npm test`.

### Is "Codex" a different API? 
No separate "Codex API" is needed here. Debate Rover uses OpenAI's normal API with one API key and a model name (`OPENAI_MODEL`). A ChatGPT subscription and the API are billed separately: ChatGPT plans don't include API credit, so you need API billing at platform.openai.com. Codex is OpenAI's coding tool/models; it isn't required for debates. Pick any general chat model your account can use.
**Cost:** you pay per token, and each turn is short (a few hundred tokens), so a debate usually costs a small amount, but prices vary by model and change. Check https://openai.com/api/pricing and set a spending limit in your OpenAI account.

## 2. Put it on GitHub without leaking keys
1. Create a free account at github.com, click **New repository**, name it `debate-rover`, keep it empty.
2. The included `.gitignore` already excludes `.env`. Check: `git status` must NOT list `.env`.
3. In the project folder run:
   `git init`, `git add .`, `git commit -m "Debate Rover"`, `git branch -M main`,
   `git remote add origin https://github.com/YOURNAME/debate-rover.git`, `git push -u origin main`.
4. If you ever commit a key by accident, **revoke it** at platform.openai.com immediately; deleting the file later is not enough.

## 3. Hosting
GitHub Pages only serves static files. It **cannot run the backend or hide a key**. Two options:
- **Easiest: host everything on one Node host** (Render, Railway, Fly.io, etc.). The server already serves the frontend. Create a "Web Service" from your GitHub repo, build command blank, start command `npm start`. Open the URL it gives you.
- **GitHub Pages + separate backend:** deploy the backend as above, then (a) set `ALLOWED_ORIGIN=https://YOURNAME.github.io` on the backend, (b) enable Pages for the `public/` folder (copy it to a `docs/` folder and choose Settings → Pages → `main` /docs), (c) open the Pages site → **Settings** tab → paste the backend URL in *Backend URL*, and the access token.

## 4. Environment variables on the host
In your host's dashboard, add: `AI_API_KEY`, `AI_BASE_URL`, `OPENAI_MODEL`, and **`ACCESS_TOKEN`** (any long password; otherwise strangers who find your URL can spend your credit). Add `ALLOWED_ORIGIN` for the GitHub Pages setup. Never put keys in URLs, the frontend, or the repo.
**Settings-screen key entry** is off by default. If you turn it on (`ALLOW_RUNTIME_KEY=true` + `ADMIN_TOKEN`), the key is sent to your backend and held in memory only (lost on restart). Use HTTPS only, and prefer env vars.

## 5. Two rovers
**Hardware (basic prototype):** 2 × Raspberry Pi 4/5 (or any laptop/mini PC) with Raspberry Pi OS desktop, 2 × USB or Bluetooth speaker, optional USB microphone, Wi‑Fi, and a power bank. Rover movement is separate and **not included**; mount the Pi on any rover/robot chassis (autonomous driving would be an optional extension).
**Software:** Node 18+ and Chromium on the host Pi (`sudo apt install nodejs chromium-browser`).
1. On Rover A (host): `npm start`. Find its address with `hostname -I` (e.g. `192.168.1.20`).
2. Rover A: browse to `http://localhost:3000`, mode **Two rovers: I host**, side **FOR**, fill topic/format, **Start**. A 5-letter code appears in the title.
3. Rover B: open `http://192.168.1.20:3000` in its browser (same Wi‑Fi). Mode **Two rovers: I join**, side **AGAINST**, type the code, **Start**. (Both use the host's server; only one key is needed.)
4. Each rover only speaks **its own** turn aloud; text is exchanged over the network, and the server only accepts a turn from whoever's turn it is, so rovers can't talk over each other. Rovers do **not** listen to each other with microphones, which avoids echo and feedback. Use the mic only for a human speaking (tick "I speak myself"), and keep a human mic away from speakers or use a headset.
Note: browsers only allow microphone access on `localhost` or `https`, so a joiner at `http://192.168.x.x` can't use the mic (typing and AI voice still work); use https hosting for that.

## 6. Test checklist
- **AI connection:** Settings tab shows ✅ key found. 
- **Speaker:** Settings → pick a voice, run a debate; you should hear the moderator and AI.
- **Mic:** Me vs AI, wait for your turn, click 🎤, speak; text appears. Blocked? Click the lock icon in the address bar and allow the microphone.
- **Roles/turns:** the header shows whose turn it is; the other rover shows "other rover" and waits.
- Keyboard: Space pause, M mute, S skip, Ctrl+Enter submit.

## 7. Troubleshooting
| Problem | Fix |
|---|---|
| "No OpenAI API key" | Key missing in `.env`/host variables; restart the server |
| "rejected the API key" | Key typed wrong or revoked; create a new one |
| "rate limit or quota" | Add billing/credit, or wait a minute |
| "model … valid?" | Change `OPENAI_MODEL` to one your account can use |
| "Cannot reach server" | Server not running, wrong Backend URL, or `ALLOWED_ORIGIN` mismatch |
| No sound | Unmute, check device volume, click once on the page (browsers block autoplay), pick another voice |
| Mic doesn't work | Use Chrome/Edge, `localhost` or https, allow permission; Firefox lacks speech recognition |
| "Session not found" | Code is wrong, or the host restarted (sessions live in memory for 6 hours) |

## Features and honest limits
Prep mode, moderator, rubric, AI feedback (one opinion, not an objective judge), history, transcript export, captions, keyboard controls, reduced-motion support.
- **Facts are unverified.** The AI is told not to invent citations and to mark shaky claims "(needs checking)", but no source lookup exists. Check claims yourself.
- Speech recognition/voices depend on the browser; sessions are in memory (restart clears them); the per-IP limit and token reduce, but don't remove, abuse risk.
- No audience-voice recognition; the "audience question" is generated by the AI moderator.

## Assets and licenses
No external assets. The rover graphic is an inline SVG drawn for this project; the code is yours to use (MIT-style, no warranty). Fonts are system fonts.
