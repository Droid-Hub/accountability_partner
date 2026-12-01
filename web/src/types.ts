export type Horizon =
  | 'DAILY'
  | 'WEEKLY'
  | 'MONTHLY'
  | 'QUARTERLY'
  | 'HALF_YEARLY'
  | 'YEARLY'
  | 'LONG_TERM'

export type Priority = 'LOW' | 'MEDIUM' | 'HIGH'

export type TaskStatus = 'OPEN' | 'IN_PROGRESS' | 'DONE' | 'DEFERRED'

export type GoalStatus = 'ACTIVE' | 'ACHIEVED' | 'MISSED' | 'ABANDONED'

export type IncentiveKind = 'REWARD' | 'PUNISHMENT'

export type ChatRole = 'user' | 'assistant' | 'system' | 'tool'

export const HORIZONS: Horizon[] = [
  'DAILY',
  'WEEKLY',
  'MONTHLY',
  'QUARTERLY',
  'HALF_YEARLY',
  'YEARLY',
  'LONG_TERM',
]

export const PRIORITIES: Priority[] = ['LOW', 'MEDIUM', 'HIGH']

export const TASK_STATUSES: TaskStatus[] = ['OPEN', 'IN_PROGRESS', 'DONE', 'DEFERRED']

export const GOAL_STATUSES: GoalStatus[] = ['ACTIVE', 'ACHIEVED', 'MISSED', 'ABANDONED']

export const INCENTIVE_KINDS: IncentiveKind[] = ['REWARD', 'PUNISHMENT']

export interface Goal {
  id: string
  owner_id: string
  title: string
  horizon: Horizon
  specific: string | null
  measurable: string | null
  achievable: string | null
  relevant: string | null
  time_bound: string | null
  metric_target: number | null
  metric_current: number | null
  status: GoalStatus
  smart_valid: boolean
  created_at: string
  updated_at: string
}

export interface Task {
  id: string
  owner_id: string
  goal_id: string | null
  title: string
  description: string | null
  horizon: Horizon
  priority: Priority
  status: TaskStatus
  remind_on: string | null
  calendar_event_id: string | null
  completed_on: string | null
  created_at: string
  updated_at: string
}

export interface Incentive {
  id: string
  owner_id: string
  kind: IncentiveKind
  label: string
  description: string | null
  points: number
  goal_id: string | null
  task_id: string | null
  created_at: string
}

export interface LedgerEntry {
  id: string
  owner_id: string
  incentive_id: string | null
  kind: IncentiveKind
  label: string
  points: number
  reason: string | null
  created_at: string
}

export interface ChatMessage {
  id: string
  owner_id: string
  role: ChatRole
  content: string
  tool_calls: unknown | null
  created_at: string
}
