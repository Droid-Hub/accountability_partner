# Accountability Partner

A real-time, multi-user accountability app for **SMART goals** and **tasks** across every time horizon (daily → long-term), with **Google Calendar reminders**, user-defined **rewards & punishments**, and an **LLM chat assistant** that performs CRUD on your behalf.

- **Frontend:** React + Vite + TypeScript (deploy on Vercel)
- **Backend / data:** Supabase (Postgres + Row-Level Security + Realtime + Edge Functions)
- **LLM:** Google Gemini (free tier) behind a swappable `LLMProvider` interface
- **Access control:** join by opening a Pull Request (approval via Git merge)

See [`ARCHITECTURE.md`](./ARCHITECTURE.md) for the full design and a Lucidchart-importable diagram.

---

## Requesting access ("generic — join upon approval to Git")

This app is multi-user but gated. To get access:

1. Fork this repo and add yourself to [`access/allowlist.yaml`](./access/allowlist.yaml):
   ```yaml
   - github_username: your-handle
     email: you@example.com
     role: user
   ```
2. Open a Pull Request.
3. A maintainer reviews and **merges** it. On merge, a GitHub Action provisions your access in Supabase.
4. Sign in to the app with that email (Google sign-in). Row-Level Security now grants you access to **your own** goals, tasks, and incentives.

Removing someone = a PR that deletes their entry; the Action deactivates them.

---

## Local development

```bash
cd web
npm install
cp ../.env.example .env.local   # fill in your Supabase URL + anon key
npm run dev                     # http://localhost:5173
```

You also need a Supabase project (free tier):

```bash
# From repo root, with the Supabase CLI installed and logged in:
supabase link --project-ref <your-ref>
supabase db push                 # applies supabase/migrations/0001_init.sql
supabase functions deploy chat
supabase functions deploy calendar-sync
```

## Environment variables

| Variable | Where | Purpose |
|---|---|---|
| `VITE_SUPABASE_URL` | web / Vercel | Supabase project URL |
| `VITE_SUPABASE_ANON_KEY` | web / Vercel | Public anon key (safe in browser) |
| `GEMINI_API_KEY` | Supabase Edge Function secret | LLM calls (server-side only) |
| `SUPABASE_SERVICE_ROLE_KEY` | GitHub Actions secret | Allowlist provisioning |
| `SUPABASE_URL` | GitHub Actions secret | Allowlist provisioning |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Supabase Auth | Google sign-in + Calendar |

> Never commit secrets. `.env*` is git-ignored.

## Verification

See the **Verification** section of `ARCHITECTURE.md` for the end-to-end test checklist (RLS, SMART validation, Realtime, chat CRUD, calendar sync, access flow).

## License

MIT (personal/educational project).
