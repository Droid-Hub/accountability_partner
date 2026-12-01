# Architecture — Accountability Partner

A real-time, multi-user accountability app for **SMART goals** and **tasks**
across every time horizon, with **Google Calendar reminders**, user-defined
**rewards & punishments**, and an **LLM chat assistant** that performs CRUD on
the user's behalf.

## Overview

| Layer | Technology | Notes |
|---|---|---|
| Frontend | React + Vite + TypeScript | Deployed on Vercel; talks to Supabase with the public **anon** key only. |
| Data / backend | Supabase (Postgres + RLS + Realtime + Edge Functions) | Single source of truth; Row-Level Security isolates each user's data. |
| LLM | Google Gemini (free tier) | Behind a swappable `LLMProvider` interface, called **only** from an Edge Function. |
| Calendar | Google Calendar API | Task reminders synced via the `calendar-sync` Edge Function. |
| Access control | GitHub PR → GitHub Action → Supabase `allowlist` | "Generic — approve via Git." See [Access control & RLS](#access-control--rls). |

Design goals: the browser never holds a privileged key; all secrets
(service-role key, Gemini key, Google credentials) live server-side; access is
granted through a reviewable Git workflow.

## Component diagram

This Mermaid diagram mirrors [`docs/architecture.lucid.csv`](./docs/architecture.lucid.csv)
and renders directly on GitHub.

```mermaid
flowchart LR
  user["User (browser)"]
  react["React App (Vercel)"]
  auth["Supabase Auth (Google OAuth)"]
  pg["Postgres + RLS"]
  rt["Realtime"]
  chat["Edge Function: chat"]
  cal["Edge Function: calendar-sync"]
  gemini["Gemini API"]
  gcal["Google Calendar API"]
  repo["GitHub Repo (allowlist.yaml)"]
  action["GitHub Action (provision-access)"]

  user -->|opens app| react
  react -->|sign in Google OAuth| auth
  react -->|read/write own rows, RLS| pg
  rt -->|realtime subscribe| react
  pg -->|change events| rt
  react -->|chat message| chat
  chat -->|LLM request, tool-calling| gemini
  chat -->|CRUD goals/tasks, SMART validated| pg
  react -->|request sync| cal
  cal -->|create/update event, RRULE| gcal
  cal -->|store calendar_event_id| pg

  user -->|opens PR editing allowlist.yaml| repo
  repo -->|merge to main triggers Action| action
  action -->|upsert/delete allowlist, service role| pg
```

## Data model

All user-owned tables carry an `owner_id` referencing `auth.users(id)` and are
protected by RLS (see below). Timestamps use `timestamptz`.

| Table | Purpose | Key columns |
|---|---|---|
| `allowlist` | Approved users; written **only** by the provisioning Action. | `github_username` (PK), `email` (unique), `role`, `approved_at` |
| `profiles` | 1:1 with `auth.users`. | `id` (PK = auth user), `email`, `display_name` |
| `goals` | SMART goals. | `title`, `horizon`, `specific`, `measurable`, `achievable`, `relevant`, `time_bound`, `metric_target`, `metric_current`, `status`, `smart_valid` |
| `tasks` | Actionable items, optionally linked to a goal. | `goal_id`, `title`, `horizon`, `priority`, `status`, `remind_on`, `calendar_event_id`, `completed_on` |
| `incentives` | Reward/punishment catalog. | `kind` (REWARD/PUNISHMENT), `label`, `points`, `goal_id`, `task_id` |
| `incentive_ledger` | Append-only accountability feed. | `incentive_id`, `kind`, `label`, `points`, `reason` |
| `chat_messages` | Per-user LLM conversation history. | `role` (user/assistant/tool/system), `content`, `tool_calls` (jsonb) |

### Enums

- **`horizon`** — `DAILY`, `WEEKLY`, `MONTHLY`, `QUARTERLY`, `HALF_YEARLY`,
  `YEARLY`, `LONG_TERM`. Used by both `goals` and `tasks` to place work on a
  time scale; it also informs the Calendar RRULE mapping.
- **`priority`** — `LOW`, `MEDIUM`, `HIGH`.
- **`task_status`** — `OPEN`, `IN_PROGRESS`, `DONE`, `DEFERRED`.
- **`goal_status`** — `ACTIVE`, `ACHIEVED`, `MISSED`, `ABANDONED`.
- **`incentive_kind`** — `REWARD`, `PUNISHMENT`.
- **`user_role`** — `user`, `admin`.

See [`docs/smart-goals.md`](./docs/smart-goals.md) for the exact SMART
validation rules that gate `smart_valid`.

## Access control & RLS

Access is **generic — approved via Git**:

1. A prospective user opens a Pull Request editing
   [`access/allowlist.yaml`](./access/allowlist.yaml), adding an entry
   `{ github_username, email, role }`.
2. On a PR, `ci.yml`'s `validate-allowlist` job checks the file is valid YAML
   and every entry has `github_username` + `email`.
3. On **merge to `main`**, `provision-access.yml` runs
   [`scripts/provision_access.py`](./scripts/provision_access.py), which uses
   the **service-role key** to:
   - **upsert** every YAML entry into the `allowlist` table
     (`Prefer: resolution=merge-duplicates`), and
   - **delete** rows whose `github_username` is no longer in the YAML — so
     removing someone from the file revokes their access.
4. The user signs in with Google. The `is_approved(uid)` security-definer
   function joins `profiles.email` to `allowlist.email`; RLS policies on every
   data table require `owner_id = auth.uid() AND is_approved(auth.uid())`.

```mermaid
flowchart LR
  pr["PR edits allowlist.yaml"] --> merge["Merge to main"]
  merge --> gha["GitHub Action: provision_access.py"]
  gha -->|service role upsert/delete| al["allowlist table"]
  signin["User signs in (Google)"] --> prof["profiles row"]
  prof --> approved["is_approved(uid): profiles.email ⋈ allowlist.email"]
  al --> approved
  approved -->|true| rls["RLS grants owner-scoped access"]
```

Because `allowlist` is written only by the service role (which bypasses RLS)
and `is_approved()` is `security definer`, there is no RLS recursion and no
client can self-approve.

## LLM agent

- **Swappable provider.** The assistant is coded against an `LLMProvider`
  interface; Gemini (free tier) is the default implementation and can be
  replaced without touching the app logic.
- **Server-side only.** The LLM is invoked from the `chat` Edge Function. The
  `GEMINI_API_KEY` is an Edge Function secret and is never shipped to the
  browser.
- **Tool-calling CRUD.** The model is given tools to create/read/update/delete
  `goals`, `tasks`, `incentives`, and ledger entries for the authenticated
  user. All writes still pass through RLS (owner-scoped + approved).
- **SMART enforcement.** Before a goal is persisted with `smart_valid = true`,
  the function applies the rules in [`docs/smart-goals.md`](./docs/smart-goals.md).
  Weak goals are rejected with a concrete rewrite suggestion rather than saved.
- Conversation history is stored in `chat_messages` (including `tool_calls`).

## Google Calendar sync

The `calendar-sync` Edge Function maps a task's reminder to a Google Calendar
event and stores the returned event id in `tasks.calendar_event_id` (so later
edits update the same event instead of creating duplicates).

**RRULE mapping** from the task `horizon`:

| Horizon | RRULE |
|---|---|
| `DAILY` | `FREQ=DAILY` |
| `WEEKLY` | `FREQ=WEEKLY` |
| `MONTHLY` | `FREQ=MONTHLY` |
| `QUARTERLY` | `FREQ=MONTHLY;INTERVAL=3` |
| `HALF_YEARLY` | `FREQ=MONTHLY;INTERVAL=6` |
| `YEARLY` | `FREQ=YEARLY` |
| `LONG_TERM` | no recurrence (single event on `remind_on`) |

## Realtime

Supabase Realtime publishes change events for `goals`, `tasks`, and
`incentive_ledger` (added to the `supabase_realtime` publication). The React
app subscribes and updates the UI live, so multi-device and (where shared)
multi-user views stay in sync without polling. Subscriptions are still subject
to RLS, so a client only receives rows it is allowed to read.

## Security notes

- **Service-role key** is used **only** inside GitHub Actions
  (`provision-access.yml`) as the secret `SUPABASE_SERVICE_ROLE_KEY`. It
  bypasses RLS and must never reach the browser or any PR-triggered workflow
  from a fork.
- **Gemini key** lives **only** as an Edge Function secret (`GEMINI_API_KEY`).
  The browser never sees it.
- The web build receives only `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`
  (public, RLS-protected).
- Google OAuth client id/secret are configured in Supabase Auth, not in the
  client bundle.
- `is_approved()` is `security definer` with a fixed `search_path`, preventing
  RLS recursion and privilege confusion.

## Importing the diagram into Lucidchart

To render [`docs/architecture.lucid.csv`](./docs/architecture.lucid.csv) as an
editable Lucidchart diagram:

1. In Lucidchart, open (or create) a document.
2. Go to **File → Import → Import Data** (also labelled **"Import your data"**).
3. Upload `docs/architecture.lucid.csv`.
4. When prompted, **map the columns** to Lucid's standard fields:
   `Id`, `Name`, `Shape Library`, `Page ID`, `Contained By`, `Group`,
   `Line Source`, `Line Destination`, `Source Arrow`, `Destination Arrow`,
   `Status`, `Text Area 1`. These match the CSV headers, so the default
   mapping is usually correct.
5. Finish the import. Rows with a `Name` become shapes; rows with
   `Line Source`/`Line Destination` become connectors referencing the shape
   `Id`s. Re-run **Arrange** / auto-layout if you want Lucid to tidy the
   placement.
