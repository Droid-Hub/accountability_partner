# Deployment Guide

End-to-end steps to take the Accountability Partner app from this repo to a live, real-time deployment. All services have free tiers.

You will set up four things, in this order:

1. [Supabase](#1-supabase-database--edge-functions) — database, auth, edge functions
2. [Google Cloud](#2-google-oauth--calendar) — OAuth client + Calendar API
3. [GitHub](#3-github-actions-secrets-allowlist-provisioning) — Actions secrets for allowlist provisioning
4. [Vercel](#4-vercel-frontend) — the frontend

> **Prerequisites:** a GitHub account (you have `Droid-Hub`), Node 20+, and the Supabase CLI.
>
> **Install the Supabase CLI with Homebrew** (macOS) — *not* npm:
> ```bash
> brew install supabase/tap/supabase
> supabase --version          # expect 3.x+
> ```
> ⚠️ `npm install -g supabase` is **deprecated and does not install a working binary** — it drops a non-functional stub and `supabase` won't be found on your PATH. If you ran it, undo with `npm uninstall -g supabase` and use brew. (Non-macOS: see <https://github.com/supabase/cli#install-the-cli>.)
>
> **Command directory rule:** run every `supabase ...` command from the **repo root** (the folder that contains `supabase/`). Run every `npm ...` command from **`web/`**. Mixing these up is the most common early mistake.

---

## 1. Supabase (database + edge functions)

### 1a. Create the organization and project
1. Go to <https://supabase.com> → sign in (GitHub login is easiest).
2. **Create an organization you own.** If you land in an org where **"New project" is greyed out with "You need additional permissions to create a project,"** you're a member of someone else's org, not an owner. Use the org dropdown (top-left) → **New organization** → name it (e.g. `lokesh-personal`), plan **Free** → then create the project inside *that* org.
3. **New project** → name `accountability-partner`, choose a region near you, set a database password (**save it** — it can only be reset, not recovered).
4. Wait ~2 min for provisioning.
5. In **Project Settings → API Keys** (the page is now **Settings → API Keys**, e.g. `.../settings/api-keys`, *not* the old "Settings → API"), copy these — you'll need them repeatedly. Supabase **renamed the keys** in late 2025; either the new or the legacy key works for this app:
   - **Project URL** → this is `SUPABASE_URL` / `VITE_SUPABASE_URL` (e.g. `https://abcd1234.supabase.co`). Find it under **Settings → API** / **Data API**.
   - **Publishable key** (`sb_publishable_...`) — formerly the **`anon` public** key (`eyJ...`) → `VITE_SUPABASE_ANON_KEY` (safe in the browser)
   - **Secret key** (`sb_secret_...`) — formerly the **`service_role`** key → `SUPABASE_SERVICE_ROLE_KEY` (**secret — server/CI only, never in the frontend**)
   - The **Reference ID** (in **Settings → General**, also the subdomain of your Project URL, e.g. `abcd1234`) → used by `supabase link`

   > Legacy `anon`/`service_role` JWT keys (long `eyJ...` strings) still exist under a **Legacy API keys** tab and work identically until Supabase deprecates them (planned early 2027). Use whichever you find.

### 1b. Apply the database schema
From the repo root (the folder containing `supabase/`, **not** `web/`):
```bash
supabase login                       # opens browser, pastes an access token
supabase init                        # creates supabase/config.jsonc if missing (safe — see note)
supabase link --project-ref <your-reference-id>
supabase db push --remote            # applies supabase/migrations/0001_init.sql to the cloud project
```
`db push --remote` lists the migration, asks you to confirm, then prompts for the database password from step 1a. This creates all tables, enums, RLS policies, the `is_approved()` helper, and enables Realtime.

> **Supabase CLI v3+ notes:**
> - `supabase db push` defaults to a **local** Docker database (you'll see `failed to connect to 127.0.0.1:54322` if Docker isn't running). Pass **`--remote`** to target your linked cloud project (or `supabase db push --remote=<ref>`). Pass the password inline with `-p '<password>'` to skip the prompt.
> - The v3 CLI writes **`supabase/config.jsonc`** (older versions used `config.toml`). `supabase init` only adds that config file (plus a local `supabase/.gitignore`) and leaves your `migrations/` and `functions/` untouched. Both config files are safe to commit — they contain `env(...)` placeholders, not secrets.

> Verify the push landed:
> ```bash
> supabase migration list --remote    # local and remote columns should both show 0001
> ```
> Or in the dashboard → **Table Editor**: you should see `allowlist`, `profiles`, `goals`, `tasks`, `incentives`, `incentive_ledger`, `chat_messages`.

### 1c. Set the Gemini key as an Edge Function secret
Get a free key at <https://aistudio.google.com/apikey>, then:
```bash
supabase secrets set GEMINI_API_KEY=your-gemini-api-key
```
(`SUPABASE_URL` and `SUPABASE_ANON_KEY` are injected automatically into Edge Functions — you do **not** set those.)

### 1d. Deploy the edge functions
```bash
supabase functions deploy chat
supabase functions deploy calendar-sync
```
> Verify: Supabase dashboard → **Edge Functions** shows both as deployed.

---

## 2. Google OAuth + Calendar

The app signs users in with Google and requests the `calendar.events` scope so the `calendar-sync` function can create reminders.

### 2a. Create an OAuth client
1. <https://console.cloud.google.com> → create (or pick) a project.
2. **APIs & Services → Library** → enable **Google Calendar API**.
3. Configure the **Google Auth Platform** (formerly "OAuth consent screen"). In the **newer Console UI** this single wizard is split into sections — **Overview / Branding / Audience / Clients / Data Access / Verification Center**. Map the old steps as follows:

   | Old step | New location |
   |---|---|
   | First-time setup (app name, support email) | **Overview → Get started**, and **Branding** |
   | Choose **External** user type | **Audience** → set audience/user type to **External** |
   | Add yourself as a **Test user** (sign in before verification) | **Audience → Test users → Add users** (while the app is in "Testing") |
   | Add scope `https://www.googleapis.com/auth/calendar.events` | **Data Access → Add or remove scopes** |

4. Create the OAuth client under **Clients → Create client → Web application** (formerly *APIs & Services → Credentials → Create credentials → OAuth client ID*):
   - **Authorized redirect URI:** `https://<your-reference-id>.supabase.co/auth/v1/callback`
   - Save the **Client ID** and **Client secret**.

> If you still see the classic single-page **APIs & Services → OAuth consent screen** wizard, that older layout also works: External → app info → scopes → test users, then Credentials → OAuth client ID.

### 2b. Wire it into Supabase Auth
The Auth section may appear in the sidebar as **Authentication** (older) or **Auth** / a lock icon (newer). The most reliable route is the direct URL (replace `<ref>` with your reference ID):

1. **Providers** → `https://supabase.com/dashboard/project/<ref>/auth/providers?provider=Google` → expand **Google** → toggle **Enable Sign in with Google**.
2. Paste the **Client ID** and **Client secret** → **Save**.
3. **URL Configuration** → `https://supabase.com/dashboard/project/<ref>/auth/url-configuration` → set **Site URL** to your Vercel URL (you'll get it in step 4 — come back and update it, or use `http://localhost:5173` for local testing first) and add both to **Redirect URLs**.

> Sidebar path if you prefer clicking: the **lock/shield icon → Sign In / Providers**, and **→ URL Configuration**.

---

## 3. GitHub Actions secrets (allowlist provisioning)

The `provision-access.yml` workflow upserts `access/allowlist.yaml` into Supabase whenever it changes on `main`.

In the repo → **Settings → Secrets and variables → Actions → New repository secret**, add:

| Secret | Value |
|---|---|
| `SUPABASE_URL` | your Project URL (`https://<ref>.supabase.co`) |
| `SUPABASE_SERVICE_ROLE_KEY` | the `service_role` key from step 1a |

> **Expected:** until you add these two secrets, the `provision-access` workflow run (triggered by pushing `allowlist.yaml` or the workflow to `main`) **fails with `SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set` (exit code 2)**. That red ❌ is harmless and expected at this stage — the secrets come from a Supabase project that must exist first. Once the secrets are set, re-run it from **Actions → Provision access → Re-run jobs**, or just merge the next `allowlist.yaml` change.

> Test it: edit `access/allowlist.yaml` on a branch, open a PR (CI validates the YAML), merge it, then watch **Actions → Provision access**. Your entry should appear in the `allowlist` table.

---

## 4. Vercel (frontend)

1. <https://vercel.com> → **Add New → Project** → import `Droid-Hub/accountability_partner`.
2. **Root Directory:** set to `web`.
3. Framework preset: **Vite** (auto-detected). Build command `npm run build`, output `dist` (defaults are correct).
   > **Skip the "Optional Integrations → Supabase" offer.** That integration spins up a *new* Supabase project — you already have one (`zmoszkokgokhcdrgwolz`) with your schema. Don't add it; just set the two env vars below manually.
4. **Environment Variables** — add:
   | Name | Value |
   |---|---|
   | `VITE_SUPABASE_URL` | your Project URL |
   | `VITE_SUPABASE_ANON_KEY` | the `anon` key |
5. **Deploy.** Copy the resulting URL (e.g. `https://accountability-partner.vercel.app`).
6. **Go back to step 2b** and set that URL as the Supabase **Site URL** + **Redirect URL**, and add it to the Google OAuth consent screen if needed.

---

## 5. First run / smoke test

1. Make sure your email is in `access/allowlist.yaml` and has been provisioned (step 3). The repo already seeds `lokesh.moondra@sap.com` as admin — if that's your Google sign-in email, merge to `main` once so the Action provisions it.
2. Open your Vercel URL → **Sign in with Google** → accept the Calendar permission.
3. **Goals:** create a goal; watch the SMART ✓/✗ update live; Save stays disabled until all five pass.
4. **Tasks:** create a task with a reminder date.
5. **Chat:** type "add a weekly goal to run 10km by March 31" → the assistant calls `create_goal`, validates SMART, and the goal appears live in the Goals panel.
6. **Realtime:** open the app in two tabs; a change in one appears in the other without refresh.
7. **Calendar:** (see note below) a task reminder creates a Google Calendar event.

---

## Notes & gotchas

- **Calendar token flow:** `calendar-sync` expects a `google_access_token` in its request body. The browser gets this from `supabase.auth.getSession().provider_token` right after Google sign-in. Supabase only returns `provider_token` on fresh sign-in (not on refresh), so calendar sync works within a session; for long-lived refresh you'd store the Google **refresh token** server-side (a later enhancement, noted in `ARCHITECTURE.md`).
- **Secrets hygiene:** the `service_role` key and `GEMINI_API_KEY` must **never** appear in the `web/` build or be committed. Only the `anon` key and Project URL belong in the frontend.
- **Free-tier limits:** Supabase free projects pause after ~1 week of inactivity (resume from the dashboard). Gemini free tier is rate-limited but ample for personal use.
- **Granting others access:** they open a PR adding themselves to `access/allowlist.yaml`; you merge; the Action provisions them. See the README.

---

## Quick reference — where each value goes

| Value | Supabase | GitHub Actions | Vercel | Google Console |
|---|:--:|:--:|:--:|:--:|
| Project URL | — | `SUPABASE_URL` | `VITE_SUPABASE_URL` | redirect URI host |
| Publishable / `anon` key | — | — | `VITE_SUPABASE_ANON_KEY` | — |
| Secret / `service_role` key | — | `SUPABASE_SERVICE_ROLE_KEY` | — | — |
| `GEMINI_API_KEY` | `supabase secrets set` | — | — | (from AI Studio) |
| Google Client ID/Secret | Auth → Providers | — | — | (created here) |

---

## Troubleshooting (issues we actually hit)

| Symptom | Cause | Fix |
|---|---|---|
| `zsh: command not found: supabase` after `npm install -g supabase` | The npm package is deprecated and installs a non-working stub, not on your PATH | `npm uninstall -g supabase`, then `brew install supabase/tap/supabase` |
| `You need additional permissions to create a project` | Logged into an org you don't own | Create your **own** organization (org dropdown → New organization), then create the project in it |
| `failed to connect to 127.0.0.1:54322 … Make sure Docker is running` on `supabase db push` | CLI v3 defaults `db push` to the **local** DB | Add `--remote`: `supabase db push --remote` |
| `supabase link` / `db push` can't find the project config | No `supabase/config.jsonc` yet | Run `supabase init` once (adds config only) |
| `git push` rejected: *refusing to allow an OAuth App to … workflow … without `workflow` scope* | `gh` token lacks the `workflow` scope needed to push `.github/workflows/*` | `gh auth refresh -h github.com -s workflow`, then push again |
| `provision-access` Action fails: `SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set` | GitHub Actions secrets not added yet | Add the two secrets (step 3), then re-run the workflow |
| `provision-access` fails: `HTTP 401 … 42501 new row violates row-level security policy for table "allowlist"` | The `SUPABASE_SERVICE_ROLE_KEY` secret holds a **publishable/anon** key (RLS-bound), not the **secret/service_role** key (which bypasses RLS) | Put the **Secret key** (`sb_secret_...`, click *Reveal* on the API Keys page) or the legacy `service_role` JWT into the GitHub secret, then re-run. The service-role key never hits a `42501` — an RLS error there always means the wrong key. |
