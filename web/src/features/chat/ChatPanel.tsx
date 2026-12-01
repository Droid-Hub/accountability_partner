import { useEffect, useRef, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { useRealtimeList } from '../../lib/supabase'
import type { ChatMessage } from '../../types'

interface Props {
  userId: string
  session: Session
}

const FUNCTIONS_URL = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/chat`

export default function ChatPanel({ userId, session }: Props) {
  const { rows: history } = useRealtimeList<ChatMessage>('chat_messages', {
    column: 'owner_id',
    value: userId,
  })
  const [input, setInput] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Optimistic/ephemeral assistant reply when it isn't persisted via realtime.
  const [pendingReply, setPendingReply] = useState<string | null>(null)
  const logRef = useRef<HTMLDivElement>(null)

  // useRealtimeList returns newest-first; display oldest-first.
  const messages = [...history].reverse()

  useEffect(() => {
    const el = logRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [history.length, pendingReply])

  async function send() {
    const message = input.trim()
    if (!message || sending) return
    setSending(true)
    setError(null)
    setInput('')
    setPendingReply(null)
    try {
      const res = await fetch(FUNCTIONS_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ message }),
      })
      if (!res.ok) {
        const text = await res.text()
        throw new Error(text || `Request failed (${res.status})`)
      }
      const data = await res.json().catch(() => null)
      const reply: string | undefined =
        data?.reply ?? data?.text ?? data?.message ?? data?.content
      if (reply) {
        // The edge function may persist messages itself (they will stream in via
        // realtime); show the reply immediately as a fallback.
        setPendingReply(reply)
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to send message.')
    } finally {
      setSending(false)
    }
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      void send()
    }
  }

  // Hide the ephemeral reply once the same assistant content arrives via realtime.
  const persistedHasPending =
    pendingReply != null &&
    messages.some((m) => m.role === 'assistant' && m.content === pendingReply)
  const showPending = pendingReply != null && !persistedHasPending

  return (
    <div className="panel" style={{ maxWidth: 'none' }}>
      <div className="panel-header">
        <h1>Chat</h1>
      </div>
      <div className="chat">
        <div className="chat-log" ref={logRef}>
          {messages.length === 0 && !showPending && (
            <div className="empty">
              Ask your accountability partner anything — it can create goals, tasks and
              rewards for you. Changes appear live in the other tabs.
            </div>
          )}
          {messages.map((m) => (
            <div key={m.id} className={`msg ${roleClass(m.role)}`}>
              {m.content}
            </div>
          ))}
          {showPending && <div className="msg assistant">{pendingReply}</div>}
          {sending && <div className="msg system">Thinking…</div>}
        </div>

        {error && <p className="error">{error}</p>}

        <div className="chat-input">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Message your partner… (Enter to send, Shift+Enter for newline)"
          />
          <button className="btn" onClick={send} disabled={!input.trim() || sending}>
            Send
          </button>
        </div>
      </div>
    </div>
  )
}

function roleClass(role: ChatMessage['role']): string {
  if (role === 'user') return 'user'
  if (role === 'assistant') return 'assistant'
  return 'system'
}
