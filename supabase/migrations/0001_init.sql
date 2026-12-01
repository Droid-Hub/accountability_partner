-- =====================================================================
-- Accountability Partner — initial schema
-- Postgres (Supabase). Tables, enums, RLS policies, security-definer helpers.
-- =====================================================================

-- ---------- Enums ----------
create type horizon as enum (
  'DAILY', 'WEEKLY', 'MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'YEARLY', 'LONG_TERM'
);
create type priority as enum ('LOW', 'MEDIUM', 'HIGH');
create type task_status as enum ('OPEN', 'IN_PROGRESS', 'DONE', 'DEFERRED');
create type goal_status as enum ('ACTIVE', 'ACHIEVED', 'MISSED', 'ABANDONED');
create type incentive_kind as enum ('REWARD', 'PUNISHMENT');
create type user_role as enum ('user', 'admin');

-- ---------- allowlist (populated only by the GitHub Action via service role) ----------
create table allowlist (
  github_username text primary key,
  email           text not null unique,
  role            user_role not null default 'user',
  approved_at     timestamptz not null default now()
);

-- ---------- profiles (1:1 with auth.users) ----------
create table profiles (
  id           uuid primary key references auth.users(id) on delete cascade,
  email        text not null,
  display_name text,
  created_at   timestamptz not null default now()
);

-- ---------- goals (SMART) ----------
create table goals (
  id            uuid primary key default gen_random_uuid(),
  owner_id      uuid not null references auth.users(id) on delete cascade,
  title         text not null,
  horizon       horizon not null default 'MONTHLY',
  -- Five SMART criteria
  specific      text,
  measurable    text,
  achievable    text,
  relevant      text,
  time_bound    date,
  metric_target numeric,
  metric_current numeric default 0,
  status        goal_status not null default 'ACTIVE',
  smart_valid   boolean not null default false,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

-- ---------- tasks ----------
create table tasks (
  id               uuid primary key default gen_random_uuid(),
  owner_id         uuid not null references auth.users(id) on delete cascade,
  goal_id          uuid references goals(id) on delete set null,
  title            text not null,
  description      text,
  horizon          horizon not null default 'DAILY',
  priority         priority not null default 'MEDIUM',
  status           task_status not null default 'OPEN',
  remind_on        date,
  calendar_event_id text,
  completed_on     date,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

-- ---------- incentives (reward/punishment catalog) ----------
create table incentives (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null references auth.users(id) on delete cascade,
  kind        incentive_kind not null,
  label       text not null,
  description text,
  points      integer not null default 0,
  goal_id     uuid references goals(id) on delete set null,
  task_id     uuid references tasks(id) on delete set null,
  created_at  timestamptz not null default now()
);

-- ---------- incentive_ledger (append-only accountability feed) ----------
create table incentive_ledger (
  id           uuid primary key default gen_random_uuid(),
  owner_id     uuid not null references auth.users(id) on delete cascade,
  incentive_id uuid references incentives(id) on delete set null,
  kind         incentive_kind not null,
  label        text not null,
  points       integer not null default 0,
  reason       text,
  created_at   timestamptz not null default now()
);

-- ---------- chat_messages (per-user conversation history for the LLM) ----------
create table chat_messages (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null references auth.users(id) on delete cascade,
  role       text not null check (role in ('user', 'assistant', 'tool', 'system')),
  content    text,
  tool_calls jsonb,
  created_at timestamptz not null default now()
);

-- ---------- updated_at trigger ----------
create or replace function set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
create trigger goals_updated_at before update on goals
  for each row execute function set_updated_at();
create trigger tasks_updated_at before update on tasks
  for each row execute function set_updated_at();

-- =====================================================================
-- Row-Level Security
-- =====================================================================

-- security-definer helper: is this auth user approved? (no RLS recursion)
create or replace function is_approved(uid uuid)
returns boolean
language sql
security definer
set search_path = public
as $$
  select exists (
    select 1
    from profiles p
    join allowlist a on lower(a.email) = lower(p.email)
    where p.id = uid
  );
$$;

alter table allowlist        enable row level security;
alter table profiles         enable row level security;
alter table goals            enable row level security;
alter table tasks            enable row level security;
alter table incentives       enable row level security;
alter table incentive_ledger enable row level security;
alter table chat_messages    enable row level security;

-- allowlist: readable by approved users; only service role writes (bypasses RLS).
create policy allowlist_select on allowlist
  for select to authenticated using (is_approved(auth.uid()));

-- profiles: a user manages only their own profile row.
create policy profiles_select on profiles
  for select to authenticated using (id = auth.uid());
create policy profiles_insert on profiles
  for insert to authenticated with check (id = auth.uid());
create policy profiles_update on profiles
  for update to authenticated using (id = auth.uid());

-- Generic owner-scoped + approved policy, applied to each data table.
-- goals
create policy goals_all on goals
  for all to authenticated
  using (owner_id = auth.uid() and is_approved(auth.uid()))
  with check (owner_id = auth.uid() and is_approved(auth.uid()));
-- tasks
create policy tasks_all on tasks
  for all to authenticated
  using (owner_id = auth.uid() and is_approved(auth.uid()))
  with check (owner_id = auth.uid() and is_approved(auth.uid()));
-- incentives
create policy incentives_all on incentives
  for all to authenticated
  using (owner_id = auth.uid() and is_approved(auth.uid()))
  with check (owner_id = auth.uid() and is_approved(auth.uid()));
-- incentive_ledger
create policy ledger_all on incentive_ledger
  for all to authenticated
  using (owner_id = auth.uid() and is_approved(auth.uid()))
  with check (owner_id = auth.uid() and is_approved(auth.uid()));
-- chat_messages
create policy chat_all on chat_messages
  for all to authenticated
  using (owner_id = auth.uid() and is_approved(auth.uid()))
  with check (owner_id = auth.uid() and is_approved(auth.uid()));

-- =====================================================================
-- Realtime: broadcast changes on the live tables
-- =====================================================================
alter publication supabase_realtime add table goals;
alter publication supabase_realtime add table tasks;
alter publication supabase_realtime add table incentive_ledger;
