# Debate Rover setup

## 1. Supabase (once)
1. Go to supabase.com, sign in, click **New project**, and save the database password.
2. Open **SQL Editor → New query**, paste all of `supabase/schema.sql`, and click **Run**. You should see "Success. No rows returned."
3. Go to **Project Settings → API**. Copy the **Project URL** (for `SUPABASE_URL`) and the **service_role** key (for `SUPABASE_SERVICE_ROLE_KEY`).

The service_role key bypasses security rules. Keep it only in `.env` on your rovers. Never put it in the browser files or on GitHub.

## 2. Vercel AI Gateway (once)
Vercel dashboard → **AI Gateway → API Keys** → create a key and copy it into `AI_API_KEY`.

## 3. Each rover, Windows (PowerShell in VS Code)
```powershell
cd path\to\debate-rover
Copy-Item .env.example .env
code .env          # fill in the values; ACCESS_TOKEN = any long password
npm run check      # each line should say OK
npm test
npm start
```
If PowerShell says scripts are disabled, run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once.

## 3b. Each rover, Raspberry Pi
```bash
node -v            # needs v18 or higher
cd ~/debate-rover
cp .env.example .env && nano .env
npm run check
npm start
```
Open Chromium on the Pi at http://localhost:3000.

Both rovers need a `.env` with the same `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `ACCESS_TOKEN`. The AI key can be the same on both.

## 4. Run a two-rover debate
1. On **both** rovers, open http://localhost:3000, go to **Settings**, enter the same Access token, and click **Save & check**. It should show Sessions: Supabase.
2. **Rover A (host):** Mode **Two rovers: I host**, side **FOR**, enter the topic, click **Start debate**. Note the 5-letter code.
3. **Rover B (joiner):** Mode **Two rovers: I join with a code**, side **AGAINST**, type the code, click **Start debate**.
4. If a human speaks on a rover, tick **"I speak myself instead of the AI"** on that rover only.

Sessions live in Supabase, so the rovers can be on any network, including a phone hotspot. No IP addresses or firewall prompts are needed. Each rover generates only its own side's AI turns, so a debate pauses if one rover's server is stopped.

## Troubleshooting
| Problem | Fix |
|---|---|
| `npm run check` says Supabase 404 | `schema.sql` wasn't run, or the URL is wrong |
| Supabase 401 | You used the anon key; use the service_role key |
| Supabase unreachable later | Free projects pause when idle; restore it in the Supabase dashboard |
| AI gateway 401 | Wrong `AI_API_KEY`, or the key was deleted in Vercel |
| AI gateway 400/404 | Use `OPENAI_MODEL=openai/gpt-4o-mini` with the gateway URL |
| "Session not found" | Wrong code, or the session is older than 6 hours |
| "Wrong or missing access token" | Enter the same `ACCESS_TOKEN` in Settings on that rover |
| Startup says MEMORY | `SUPABASE_URL` or the service key is missing from `.env` |

If a key was ever pasted into a chat, screenshot, or commit, rotate it: create a new key in Supabase or Vercel and update `.env`.
