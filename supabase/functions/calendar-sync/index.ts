// calendar-sync — push a task's reminder to the user's Google Calendar.
//
// The task's `remind_on` becomes an all-day event. Recurring task horizons are
// mapped to an RRULE. The created/updated event id is stored on the task so
// subsequent syncs PATCH the same event instead of duplicating it.
//
// Google auth: this function does not run the OAuth dance. The client obtains a
// Google access token (e.g. via supabase.auth.getSession().provider_token after
// signing in with the Google provider, scope
// https://www.googleapis.com/auth/calendar.events) and passes it in the body as
// `google_access_token`. See the assumptions note in the task report.

import { createClient } from '@supabase/supabase-js'
import { corsHeaders } from '../_shared/cors.ts'

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!

const CAL_BASE = 'https://www.googleapis.com/calendar/v3/calendars/primary/events'

// Map a goal/task horizon to a Google Calendar RRULE (null = one-off event).
const RRULE_BY_HORIZON: Record<string, string | null> = {
  DAILY: 'RRULE:FREQ=DAILY',
  WEEKLY: 'RRULE:FREQ=WEEKLY',
  MONTHLY: 'RRULE:FREQ=MONTHLY',
  QUARTERLY: 'RRULE:FREQ=MONTHLY;INTERVAL=3',
  HALF_YEARLY: 'RRULE:FREQ=MONTHLY;INTERVAL=6',
  YEARLY: 'RRULE:FREQ=YEARLY',
  LONG_TERM: null,
}

/** Add one day to an ISO date (YYYY-MM-DD). Google all-day `end` is exclusive. */
function nextDay(isoDate: string): string {
  const d = new Date(isoDate + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10)
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }
  if (req.method !== 'POST') {
    return json({ error: 'Method not allowed' }, 405)
  }

  try {
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) return json({ error: 'Missing Authorization header' }, 401)

    // RLS applies as the signed-in user.
    const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
    })
    const {
      data: { user },
    } = await supabase.auth.getUser()
    if (!user) return json({ error: 'Unauthorized' }, 401)

    const { task_id, google_access_token } = await req.json()
    if (!task_id) return json({ error: 'Body must include task_id.' }, 400)
    if (!google_access_token) {
      return json({ error: 'Body must include google_access_token.' }, 400)
    }

    // Load the task (RLS scopes it to this user).
    const { data: task, error: taskErr } = await supabase
      .from('tasks')
      .select('*')
      .eq('id', task_id)
      .single()
    if (taskErr || !task) return json({ error: 'Task not found.' }, 404)
    if (!task.remind_on) {
      return json({ error: 'Task has no remind_on date to sync.' }, 400)
    }

    // Build the all-day event payload.
    const rrule = RRULE_BY_HORIZON[task.horizon] ?? null
    const event: Record<string, unknown> = {
      summary: task.title,
      description: task.description ?? '',
      start: { date: task.remind_on },
      end: { date: nextDay(task.remind_on) },
    }
    if (rrule) event.recurrence = [rrule]

    // PATCH an existing event, else POST a new one.
    const existingId = task.calendar_event_id as string | null
    const url = existingId ? `${CAL_BASE}/${encodeURIComponent(existingId)}` : CAL_BASE
    const method = existingId ? 'PATCH' : 'POST'

    const gRes = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${google_access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(event),
    })
    if (!gRes.ok) {
      const detail = await gRes.text()
      return json({ error: `Google Calendar error ${gRes.status}: ${detail}` }, 502)
    }
    const created = await gRes.json()
    const calendarEventId = created.id as string

    // Persist the event id back onto the task.
    const { error: updErr } = await supabase
      .from('tasks')
      .update({ calendar_event_id: calendarEventId })
      .eq('id', task_id)
    if (updErr) {
      return json({ error: `Saved event but failed to update task: ${updErr.message}` }, 500)
    }

    return json({ calendar_event_id: calendarEventId }, 200)
  } catch (err) {
    return json({ error: String(err instanceof Error ? err.message : err) }, 500)
  }
})

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}
