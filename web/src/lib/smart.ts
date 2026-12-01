import type { Horizon } from '../types'

export interface SmartGoalInput {
  title?: string
  specific?: string
  measurable?: string
  achievable?: string
  relevant?: string
  time_bound?: string | null
  metric_target?: number | null
  horizon?: Horizon
}

export interface SmartCriterion {
  ok: boolean
  message: string
}

export interface SmartResult {
  valid: boolean
  specific: SmartCriterion
  measurable: SmartCriterion
  achievable: SmartCriterion
  relevant: SmartCriterion
  timeBound: SmartCriterion
}

const VAGUE_RE = /\b(stuff|things|better|more|some|etc)\b/i

/**
 * Collapse a string to the meaningful words it contains (drop vague filler
 * words). Used to detect goals that say nothing concrete, e.g. "do more stuff".
 */
function strippedMeaningful(text: string): string {
  return text
    .replace(VAGUE_RE, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

function checkSpecific(specific?: string): SmartCriterion {
  const value = (specific ?? '').trim()
  if (!value) {
    return { ok: false, message: 'Describe specifically what you will accomplish.' }
  }
  if (value.length < 10) {
    return { ok: false, message: 'Be more specific — at least 10 characters.' }
  }
  // Reject when the only meaningful content is vague filler.
  if (strippedMeaningful(value).length === 0) {
    return { ok: false, message: 'Too vague — avoid words like "stuff", "things", "better".' }
  }
  return { ok: true, message: 'Clear and specific.' }
}

function checkMeasurable(measurable?: string, metricTarget?: number | null): SmartCriterion {
  const text = (measurable ?? '').trim()
  const hasText = text.length > 0
  const hasMetric = typeof metricTarget === 'number' && Number.isFinite(metricTarget) && metricTarget > 0
  if (hasText || hasMetric) {
    return { ok: true, message: 'You can measure progress.' }
  }
  return {
    ok: false,
    message: 'Add how you will measure it, or set a numeric target greater than 0.',
  }
}

function checkAchievable(achievable?: string): SmartCriterion {
  const value = (achievable ?? '').trim()
  if (value.length >= 5) {
    return { ok: true, message: 'Looks achievable.' }
  }
  return { ok: false, message: 'Explain why this is realistically achievable (at least 5 characters).' }
}

function checkRelevant(relevant?: string): SmartCriterion {
  const value = (relevant ?? '').trim()
  if (value.length >= 5) {
    return { ok: true, message: 'Clearly relevant.' }
  }
  return { ok: false, message: 'Explain why this matters to you (at least 5 characters).' }
}

function checkTimeBound(timeBound?: string | null): SmartCriterion {
  const value = (timeBound ?? '').trim()
  if (!value) {
    return { ok: false, message: 'Set a target date (today or later).' }
  }
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) {
    return { ok: false, message: 'Enter a valid date.' }
  }
  // Compare at day granularity in local time.
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const target = new Date(parsed)
  target.setHours(0, 0, 0, 0)
  if (target.getTime() < today.getTime()) {
    return { ok: false, message: 'The target date must be today or in the future.' }
  }
  return { ok: true, message: 'Has a clear deadline.' }
}

export function validateSmart(g: SmartGoalInput): SmartResult {
  const specific = checkSpecific(g.specific)
  const measurable = checkMeasurable(g.measurable, g.metric_target)
  const achievable = checkAchievable(g.achievable)
  const relevant = checkRelevant(g.relevant)
  const timeBound = checkTimeBound(g.time_bound)

  return {
    valid: specific.ok && measurable.ok && achievable.ok && relevant.ok && timeBound.ok,
    specific,
    measurable,
    achievable,
    relevant,
    timeBound,
  }
}
