import { useState } from 'react'
import { supabase, useSession } from './lib/supabase'
import Login from './features/auth/Login'
import GoalsPanel from './features/goals/GoalsPanel'
import TasksPanel from './features/tasks/TasksPanel'
import RewardsPanel from './features/rewards/RewardsPanel'
import ChatPanel from './features/chat/ChatPanel'

type Tab = 'goals' | 'tasks' | 'rewards' | 'chat'

const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: 'goals', label: 'Goals', icon: '🎯' },
  { id: 'tasks', label: 'Tasks', icon: '✅' },
  { id: 'rewards', label: 'Rewards', icon: '🏆' },
  { id: 'chat', label: 'Chat', icon: '💬' },
]

export default function App() {
  const { session, loading } = useSession()
  const [tab, setTab] = useState<Tab>('goals')

  if (loading) {
    return (
      <div className="centered">
        <p className="muted">Loading…</p>
      </div>
    )
  }

  if (!session) {
    return <Login />
  }

  const userId = session.user.id
  const email = session.user.email ?? session.user.id

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark">AP</span>
          <span className="brand-name">Accountability Partner</span>
        </div>
        <nav className="nav">
          {TABS.map((t) => (
            <button
              key={t.id}
              className={`nav-item ${tab === t.id ? 'active' : ''}`}
              onClick={() => setTab(t.id)}
            >
              <span className="nav-icon" aria-hidden>
                {t.icon}
              </span>
              <span>{t.label}</span>
            </button>
          ))}
        </nav>
        <div className="sidebar-footer">
          <p className="muted small" title={email}>
            {email}
          </p>
          <button className="btn btn-ghost" onClick={() => supabase.auth.signOut()}>
            Sign out
          </button>
        </div>
      </aside>

      <main className="main">
        {tab === 'goals' && <GoalsPanel userId={userId} />}
        {tab === 'tasks' && <TasksPanel userId={userId} />}
        {tab === 'rewards' && <RewardsPanel userId={userId} />}
        {tab === 'chat' && <ChatPanel userId={userId} session={session} />}
      </main>
    </div>
  )
}
