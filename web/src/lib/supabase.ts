import { useEffect, useState } from 'react'
import { createClient, type Session } from '@supabase/supabase-js'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

if (!supabaseUrl || !supabaseAnonKey) {
  // Surface misconfiguration early and clearly.
  // eslint-disable-next-line no-console
  console.warn(
    'Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY — set them in your .env file.',
  )
}

export const supabase = createClient(supabaseUrl ?? '', supabaseAnonKey ?? '')

/**
 * Subscribe to Supabase auth state. Returns the current session (or null) and
 * a loading flag for the initial getSession() call.
 */
export function useSession(): { session: Session | null; loading: boolean } {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true

    supabase.auth.getSession().then(({ data }) => {
      if (!active) return
      setSession(data.session)
      setLoading(false)
    })

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession)
      setLoading(false)
    })

    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [])

  return { session, loading }
}

interface RealtimeRow {
  id: string
}

export interface RealtimeFilter {
  /** Column to filter the initial select and the realtime subscription on. */
  column: string
  /** Value the column must equal. */
  value: string
}

/**
 * Select all rows from `table` matching `filter`, ordered by created_at desc,
 * then keep the resulting array live via postgres_changes. Returns the rows and
 * a refresh() to re-run the select manually.
 */
export function useRealtimeList<T extends RealtimeRow>(
  table: string,
  filter?: RealtimeFilter,
): { rows: T[]; loading: boolean; error: string | null; refresh: () => void } {
  const [rows, setRows] = useState<T[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  // Keep nonce so callers can force a refresh.
  const [nonce, setNonce] = useState(0)

  const column = filter?.column
  const value = filter?.value

  useEffect(() => {
    let active = true

    async function load() {
      setLoading(true)
      let query = supabase.from(table).select('*')
      if (column && value !== undefined) {
        query = query.eq(column, value)
      }
      const { data, error: selectError } = await query.order('created_at', {
        ascending: false,
      })
      if (!active) return
      if (selectError) {
        setError(selectError.message)
        setRows([])
      } else {
        setError(null)
        setRows((data ?? []) as T[])
      }
      setLoading(false)
    }

    load()

    const channelName = `realtime:${table}:${column ?? 'all'}:${value ?? 'all'}:${nonce}`
    const channel = supabase
      .channel(channelName)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table,
          ...(column && value !== undefined ? { filter: `${column}=eq.${value}` } : {}),
        },
        (payload) => {
          setRows((current) =>
            applyChange(current, {
              eventType: payload.eventType,
              new: (payload.new ?? {}) as Record<string, unknown>,
              old: (payload.old ?? {}) as Record<string, unknown>,
            }),
          )
        },
      )
      .subscribe()

    return () => {
      active = false
      supabase.removeChannel(channel)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [table, column, value, nonce])

  return {
    rows,
    loading,
    error,
    refresh: () => setNonce((n) => n + 1),
  }
}

function applyChange<T extends RealtimeRow>(
  current: T[],
  payload: {
    eventType: 'INSERT' | 'UPDATE' | 'DELETE'
    new: Record<string, unknown>
    old: Record<string, unknown>
  },
): T[] {
  if (payload.eventType === 'INSERT') {
    const row = payload.new as unknown as T
    if (current.some((r) => r.id === row.id)) return current
    return [row, ...current]
  }
  if (payload.eventType === 'UPDATE') {
    const row = payload.new as unknown as T
    return current.map((r) => (r.id === row.id ? row : r))
  }
  if (payload.eventType === 'DELETE') {
    const oldRow = payload.old as Partial<T>
    if (!oldRow.id) return current
    return current.filter((r) => r.id !== oldRow.id)
  }
  return current
}
