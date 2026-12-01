// chat — the accountability-partner agent loop.
//
// Flow: authenticate the caller (RLS applies as them) -> load recent history ->
// persist the incoming user message -> run a bounded tool-calling loop against
// the LLM provider -> persist and return the assistant's final text.
//
// Tools map to owner-scoped CRUD on goals/tasks/incentives. create_goal and
// update_goal run the SMART validator server-side and refuse to write invalid
// goals, returning per-criterion feedback to the model instead.

import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { corsHeaders } from '../_shared/cors.ts'
import { getProvider } from '../_shared/llm/gemini.ts'
import type { LLMMessage, ToolDef } from '../_shared/llm/provider.ts'
import { validateSmart, type SmartInput } from '../_shared/smart.ts'

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!

const MAX_ITERATIONS = 5
const HISTORY_LIMIT = 20

const SYSTEM_PROMPT = `You are an Accountability Partner: a focused, encouraging coach that helps the user set and keep SMART goals.

Your job:
- Manage the user's goals, tasks, and incentives (rewards/punishments) by calling the provided tools. Never claim to have done something you did not do via a tool.
- Insist that every goal is SMART (Specific, Measurable, Achievable, Relevant, Time-bound). When you create or update a goal, provide all five criteria. If the validator rejects a goal, relay the specific problems to the user, help them fix each one, and try again — do NOT invent data to pass validation.
- Break goals into concrete tasks with priorities and reminder dates when helpful.
- Use incentives to reinforce accountability when the user asks or when it clearly helps.
- Confirm every action you take concisely (what changed, and the key fields), and keep replies short and motivating.

Prefer asking one clarifying question over guessing when a goal is vague. Dates are ISO (YYYY-MM-DD).`

// --- Tool schemas exposed to the model ---------------------------------------

const HORIZON_ENUM = ['DAILY', 'WEEKLY', 'MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'YEARLY', 'LONG_TERM']
const PRIORITY_ENUM = ['LOW', 'MEDIUM', 'HIGH']
const TASK_STATUS_ENUM = ['OPEN', 'IN_PROGRESS', 'DONE', 'DEFERRED']
const GOAL_STATUS_ENUM = ['ACTIVE', 'ACHIEVED', 'MISSED', 'ABANDONED']
const INCENTIVE_KIND_ENUM = ['REWARD', 'PUNISHMENT']

const TOOLS: ToolDef[] = [
  {
    name: 'create_goal',
    description:
      'Create a SMART goal. Provide all five SMART criteria; the goal is rejected if it is not SMART.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Short goal title.' },
        horizon: { type: 'string', enum: HORIZON_ENUM },
        specific: { type: 'string' },
        measurable: { type: 'string' },
        achievable: { type: 'string' },
        relevant: { type: 'string' },
        time_bound: { type: 'string', description: 'Target date, ISO YYYY-MM-DD.' },
        metric_target: { type: 'number' },
      },
      required: ['title', 'specific', 'measurable', 'achievable', 'relevant', 'time_bound'],
    },
  },
  {
    name: 'update_goal',
    description:
      'Update fields of an existing goal by id. If any SMART field changes, the result is re-validated and rejected if not SMART.',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        title: { type: 'string' },
        horizon: { type: 'string', enum: HORIZON_ENUM },
        specific: { type: 'string' },
        measurable: { type: 'string' },
        achievable: { type: 'string' },
        relevant: { type: 'string' },
        time_bound: { type: 'string' },
        metric_target: { type: 'number' },
        metric_current: { type: 'number' },
        status: { type: 'string', enum: GOAL_STATUS_ENUM },
      },
      required: ['id'],
    },
  },
  {
    name: 'list_goals',
    description: 'List the user\'s goals, optionally filtered by status.',
    parameters: {
      type: 'object',
      properties: { status: { type: 'string', enum: GOAL_STATUS_ENUM } },
    },
  },
  {
    name: 'create_task',
    description: 'Create a task, optionally linked to a goal.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        description: { type: 'string' },
        goal_id: { type: 'string' },
        horizon: { type: 'string', enum: HORIZON_ENUM },
        priority: { type: 'string', enum: PRIORITY_ENUM },
        remind_on: { type: 'string', description: 'Reminder date, ISO YYYY-MM-DD.' },
      },
      required: ['title'],
    },
  },
  {
    name: 'update_task',
    description: 'Update fields of an existing task by id.',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        title: { type: 'string' },
        description: { type: 'string' },
        goal_id: { type: 'string' },
        horizon: { type: 'string', enum: HORIZON_ENUM },
        priority: { type: 'string', enum: PRIORITY_ENUM },
        status: { type: 'string', enum: TASK_STATUS_ENUM },
        remind_on: { type: 'string' },
      },
      required: ['id'],
    },
  },
  {
    name: 'complete_task',
    description: 'Mark a task DONE and record its completion date (today unless given).',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        completed_on: { type: 'string', description: 'ISO YYYY-MM-DD; defaults to today.' },
      },
      required: ['id'],
    },
  },
  {
    name: 'set_incentive',
    description:
      'Create a reward or punishment, optionally tied to a goal or task, to reinforce accountability.',
    parameters: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: INCENTIVE_KIND_ENUM },
        label: { type: 'string' },
        description: { type: 'string' },
        points: { type: 'number' },
        goal_id: { type: 'string' },
        task_id: { type: 'string' },
      },
      required: ['kind', 'label'],
    },
  },
  {
    name: 'schedule_reminder',
    description:
      'Set the reminder date on a task. The actual calendar push is handled separately by the calendar-sync function.',
    parameters: {
      type: 'object',
      properties: {
        task_id: { type: 'string' },
        remind_on: { type: 'string', description: 'ISO YYYY-MM-DD.' },
      },
      required: ['task_id', 'remind_on'],
    },
  },
]

// --- Tool execution ----------------------------------------------------------

/** Render SMART failures as readable feedback for the model. */
function smartFeedback(g: SmartInput): string | null {
  const r = validateSmart(g)
  if (r.valid) return null
  const problems = [r.specific, r.measurable, r.achievable, r.relevant, r.timeBound]
    .filter((c) => !c.ok)
    .map((c) => `- ${c.message}`)
  return `The goal is not SMART yet and was NOT saved. Fix these and try again:\n${problems.join('\n')}`
}

type Args = Record<string, unknown>

/** Execute one tool call; returns a string result to feed back to the model. */
async function runTool(
  supabase: SupabaseClient,
  userId: string,
  name: string,
  args: Args,
): Promise<string> {
  switch (name) {
    case 'create_goal': {
      const bad = smartFeedback(args as SmartInput)
      if (bad) return bad
      const { data, error } = await supabase
        .from('goals')
        .insert({
          owner_id: userId,
          title: args.title,
          horizon: args.horizon ?? 'MONTHLY',
          specific: args.specific ?? null,
          measurable: args.measurable ?? null,
          achievable: args.achievable ?? null,
          relevant: args.relevant ?? null,
          time_bound: args.time_bound ?? null,
          metric_target: args.metric_target ?? null,
          smart_valid: true,
        })
        .select()
        .single()
      if (error) return `Error creating goal: ${error.message}`
      return `Created goal "${data.title}" (id ${data.id}), due ${data.time_bound}.`
    }

    case 'update_goal': {
      const { id, ...rest } = args
      if (!id) return 'Error: update_goal requires an id.'
      // Fetch current goal so we can re-validate SMART against the merged result.
      const { data: current, error: fetchErr } = await supabase
        .from('goals')
        .select('*')
        .eq('id', id)
        .eq('owner_id', userId)
        .single()
      if (fetchErr || !current) return `Error: goal ${id} not found.`

      const merged = { ...current, ...rest }
      const touchesSmart = [
        'specific',
        'measurable',
        'achievable',
        'relevant',
        'time_bound',
        'metric_target',
      ].some((k) => k in rest)

      const patch: Args = { ...rest }
      if (touchesSmart) {
        const bad = smartFeedback(merged as SmartInput)
        if (bad) return bad
        patch.smart_valid = true
      }

      const { data, error } = await supabase
        .from('goals')
        .update(patch)
        .eq('id', id)
        .eq('owner_id', userId)
        .select()
        .single()
      if (error) return `Error updating goal: ${error.message}`
      return `Updated goal "${data.title}" (id ${data.id}).`
    }

    case 'list_goals': {
      let q = supabase.from('goals').select('*').eq('owner_id', userId)
      if (args.status) q = q.eq('status', args.status)
      const { data, error } = await q.order('created_at', { ascending: false })
      if (error) return `Error listing goals: ${error.message}`
      if (!data.length) return 'No goals found.'
      return JSON.stringify(
        data.map((g) => ({
          id: g.id,
          title: g.title,
          horizon: g.horizon,
          status: g.status,
          time_bound: g.time_bound,
          metric_current: g.metric_current,
          metric_target: g.metric_target,
        })),
      )
    }

    case 'create_task': {
      const { data, error } = await supabase
        .from('tasks')
        .insert({
          owner_id: userId,
          title: args.title,
          description: args.description ?? null,
          goal_id: args.goal_id ?? null,
          horizon: args.horizon ?? 'DAILY',
          priority: args.priority ?? 'MEDIUM',
          remind_on: args.remind_on ?? null,
        })
        .select()
        .single()
      if (error) return `Error creating task: ${error.message}`
      return `Created task "${data.title}" (id ${data.id}).`
    }

    case 'update_task': {
      const { id, ...patch } = args
      if (!id) return 'Error: update_task requires an id.'
      const { data, error } = await supabase
        .from('tasks')
        .update(patch)
        .eq('id', id)
        .eq('owner_id', userId)
        .select()
        .single()
      if (error) return `Error updating task: ${error.message}`
      return `Updated task "${data.title}" (id ${data.id}).`
    }

    case 'complete_task': {
      const completedOn =
        (args.completed_on as string) ?? new Date().toISOString().slice(0, 10)
      const { data, error } = await supabase
        .from('tasks')
        .update({ status: 'DONE', completed_on: completedOn })
        .eq('id', args.id)
        .eq('owner_id', userId)
        .select()
        .single()
      if (error) return `Error completing task: ${error.message}`
      return `Completed task "${data.title}" on ${completedOn}.`
    }

    case 'set_incentive': {
      const { data, error } = await supabase
        .from('incentives')
        .insert({
          owner_id: userId,
          kind: args.kind,
          label: args.label,
          description: args.description ?? null,
          points: args.points ?? 0,
          goal_id: args.goal_id ?? null,
          task_id: args.task_id ?? null,
        })
        .select()
        .single()
      if (error) return `Error setting incentive: ${error.message}`
      return `Set ${data.kind} "${data.label}" (${data.points} points).`
    }

    case 'schedule_reminder': {
      const { data, error } = await supabase
        .from('tasks')
        .update({ remind_on: args.remind_on })
        .eq('id', args.task_id)
        .eq('owner_id', userId)
        .select()
        .single()
      if (error) return `Error scheduling reminder: ${error.message}`
      // Note: pushing to the user's calendar is done by the calendar-sync function.
      return `Reminder set on task "${data.title}" for ${data.remind_on}. (Calendar push is handled by calendar-sync.)`
    }

    default:
      return `Unknown tool: ${name}`
  }
}

// --- HTTP handler ------------------------------------------------------------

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

    // RLS applies as the signed-in user because we forward their JWT.
    const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
    })

    const {
      data: { user },
    } = await supabase.auth.getUser()
    if (!user) return json({ error: 'Unauthorized' }, 401)

    const { message } = await req.json()
    if (!message || typeof message !== 'string') {
      return json({ error: 'Body must include a string "message".' }, 400)
    }

    // 1) Load recent history (oldest-first for the model).
    const { data: historyRows } = await supabase
      .from('chat_messages')
      .select('role, content')
      .eq('owner_id', user.id)
      .order('created_at', { ascending: false })
      .limit(HISTORY_LIMIT)
    const history = (historyRows ?? []).reverse()

    // 2) Persist the incoming user message.
    await supabase
      .from('chat_messages')
      .insert({ owner_id: user.id, role: 'user', content: message })

    // 3) Build the model conversation. Map stored roles to provider roles.
    const messages: LLMMessage[] = history.map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      content: m.content ?? '',
    }))
    messages.push({ role: 'user', content: message })

    // 4) Bounded tool-calling loop.
    const provider = getProvider()
    let finalText = ''
    for (let i = 0; i < MAX_ITERATIONS; i++) {
      const result = await provider.generate(messages, TOOLS, SYSTEM_PROMPT)

      if (result.toolCalls.length === 0) {
        finalText = result.text ?? ''
        break
      }

      // Record the model's tool-call turn, then each tool's result.
      for (const call of result.toolCalls) {
        const output = await runTool(supabase, user.id, call.name, call.args)
        messages.push({
          role: 'model',
          content: `Calling ${call.name}(${JSON.stringify(call.args)})`,
        })
        messages.push({ role: 'tool', name: call.name, content: output })
      }

      // On the last allowed iteration, do one final generation for a summary.
      if (i === MAX_ITERATIONS - 1) {
        const wrap = await provider.generate(messages, TOOLS, SYSTEM_PROMPT)
        finalText = wrap.text ?? finalText
      }
    }

    if (!finalText) finalText = 'Done.'

    // 5) Persist and return the assistant message.
    await supabase
      .from('chat_messages')
      .insert({ owner_id: user.id, role: 'assistant', content: finalText })

    return json({ text: finalText }, 200)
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
