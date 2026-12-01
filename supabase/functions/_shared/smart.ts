// SMART goal validator — a pure, dependency-free Deno copy of the frontend rules.
// Keep these rules in sync with the web client so server and client agree on
// what a "SMART" goal is. No I/O, no imports: safe to run in any context.

/** One criterion's result. */
export interface Criterion {
  ok: boolean
  message: string
}

/** Full SMART assessment, one entry per letter plus an overall `valid`. */
export interface SmartResult {
  valid: boolean
  specific: Criterion
  measurable: Criterion
  achievable: Criterion
  relevant: Criterion
  timeBound: Criterion
}

/** Shape of the goal fields we validate. All optional/nullable on input. */
export interface SmartInput {
  specific?: string | null
  measurable?: string | null
  achievable?: string | null
  relevant?: string | null
  time_bound?: string | null
  metric_target?: number | null
}

/** Words that, as the *sole* content, make a goal too vague to be "Specific". */
const VAGUE_RE = /\b(stuff|things|better|more|some|etc)\b/i

/** Trim a possibly-null string to a definite string. */
function str(v: unknown): string {
  return typeof v === 'string' ? v.trim() : ''
}

/**
 * Specific: non-empty, length >= 10, and not purely vague.
 * "Purely vague" = after removing the vague words the text has nothing left.
 */
function checkSpecific(s: string): Criterion {
  if (!s) return { ok: false, message: 'Specific: describe exactly what you will do.' }
  if (s.length < 10) {
    return { ok: false, message: 'Specific: add more detail (at least 10 characters).' }
  }
  // Reject text whose only content is vague filler words.
  const stripped = s.replace(VAGUE_RE, '').replace(/[^a-z0-9]+/gi, '').trim()
  if (stripped.length === 0) {
    return {
      ok: false,
      message:
        'Specific: avoid vague words like "stuff", "things", "better" — say what, concretely.',
    }
  }
  return { ok: true, message: 'Specific looks good.' }
}

/** Measurable: measurable text non-empty OR a finite metric_target > 0. */
function checkMeasurable(m: string, target?: number | null): Criterion {
  const hasText = m.length > 0
  const hasMetric = typeof target === 'number' && Number.isFinite(target) && target > 0
  if (hasText || hasMetric) return { ok: true, message: 'Measurable looks good.' }
  return {
    ok: false,
    message:
      'Measurable: define how you will measure progress (a metric target or a description).',
  }
}

/** Achievable: non-empty, >= 5 chars. */
function checkAchievable(a: string): Criterion {
  if (a.length >= 5) return { ok: true, message: 'Achievable looks good.' }
  return { ok: false, message: 'Achievable: explain why this is realistic (at least 5 characters).' }
}

/** Relevant: non-empty, >= 5 chars. */
function checkRelevant(r: string): Criterion {
  if (r.length >= 5) return { ok: true, message: 'Relevant looks good.' }
  return { ok: false, message: 'Relevant: explain why this matters (at least 5 characters).' }
}

/** Time-bound: a valid date that is today or in the future. */
function checkTimeBound(t: string): Criterion {
  if (!t) return { ok: false, message: 'Time-bound: set a target date.' }
  const d = new Date(t)
  if (Number.isNaN(d.getTime())) {
    return { ok: false, message: 'Time-bound: that is not a valid date.' }
  }
  // Compare by calendar day (local) so "today" is always allowed.
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const target = new Date(d)
  target.setHours(0, 0, 0, 0)
  if (target.getTime() < today.getTime()) {
    return { ok: false, message: 'Time-bound: the target date must be today or in the future.' }
  }
  return { ok: true, message: 'Time-bound looks good.' }
}

/** Run the full SMART check over a goal-like object. */
export function validateSmart(g: SmartInput): SmartResult {
  const specific = checkSpecific(str(g.specific))
  const measurable = checkMeasurable(str(g.measurable), g.metric_target)
  const achievable = checkAchievable(str(g.achievable))
  const relevant = checkRelevant(str(g.relevant))
  const timeBound = checkTimeBound(str(g.time_bound))

  const valid =
    specific.ok && measurable.ok && achievable.ok && relevant.ok && timeBound.ok

  return { valid, specific, measurable, achievable, relevant, timeBound }
}
