import { useMemo, useState } from 'react'
import { supabase, useRealtimeList } from '../../lib/supabase'
import {
  HORIZONS,
  PRIORITIES,
  TASK_STATUSES,
  type Goal,
  type Horizon,
  type Priority,
  type Task,
  type TaskStatus,
} from '../../types'

interface Props {
  userId: string
}

interface FormState {
  id: string | null
  title: string
  description: string
  horizon: Horizon
  priority: Priority
  status: TaskStatus
  remind_on: string
  goal_id: string
}

const EMPTY_FORM: FormState = {
  id: null,
  title: '',
  description: '',
  horizon: 'DAILY',
  priority: 'MEDIUM',
  status: 'OPEN',
  remind_on: '',
  goal_id: '',
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10)
}

export default function TasksPanel({ userId }: Props) {
  const { rows: tasks, loading, error } = useRealtimeList<Task>('tasks', {
    column: 'owner_id',
    value: userId,
  })
  const { rows: goals } = useRealtimeList<Goal>('goals', {
    column: 'owner_id',
    value: userId,
  })
  const [form, setForm] = useState<FormState>(EMPTY_FORM)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)

  const grouped = useMemo(() => {
    const map = new Map<Horizon, Task[]>()
    for (const h of HORIZONS) map.set(h, [])
    for (const t of tasks) {
      map.get(t.horizon)?.push(t)
    }
    return map
  }, [tasks])

  function update<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((f) => ({ ...f, [key]: value }))
  }

  function startEdit(task: Task) {
    setForm({
      id: task.id,
      title: task.title,
      description: task.description ?? '',
      horizon: task.horizon,
      priority: task.priority,
      status: task.status,
      remind_on: task.remind_on ?? '',
      goal_id: task.goal_id ?? '',
    })
    setSaveError(null)
  }

  async function save() {
    if (!form.title.trim() || saving) return
    setSaving(true)
    setSaveError(null)
    const payload = {
      ...(form.id ? { id: form.id } : {}),
      owner_id: userId,
      title: form.title.trim(),
      description: form.description.trim() || null,
      horizon: form.horizon,
      priority: form.priority,
      status: form.status,
      remind_on: form.remind_on || null,
      goal_id: form.goal_id || null,
    }
    const { error: upsertError } = await supabase.from('tasks').upsert(payload)
    if (upsertError) {
      setSaveError(upsertError.message)
    } else {
      setForm(EMPTY_FORM)
    }
    setSaving(false)
  }

  async function complete(task: Task) {
    await supabase
      .from('tasks')
      .update({ status: 'DONE', completed_on: todayIso() })
      .eq('id', task.id)
  }

  async function changeStatus(id: string, status: TaskStatus) {
    const patch: Partial<Task> = { status }
    patch.completed_on = status === 'DONE' ? todayIso() : null
    await supabase.from('tasks').update(patch).eq('id', id)
  }

  async function remove(id: string) {
    await supabase.from('tasks').delete().eq('id', id)
    if (form.id === id) setForm(EMPTY_FORM)
  }

  return (
    <div className="panel">
      <div className="panel-header">
        <h1>Tasks</h1>
        {form.id && (
          <button className="btn btn-ghost btn-small" onClick={() => setForm(EMPTY_FORM)}>
            Cancel edit
          </button>
        )}
      </div>

      <div className="card">
        <h3>{form.id ? 'Edit task' : 'New task'}</h3>
        <div className="form">
          <div className="field">
            <label htmlFor="t-title">Title</label>
            <input
              id="t-title"
              value={form.title}
              onChange={(e) => update('title', e.target.value)}
              placeholder="Draft the quarterly report"
            />
          </div>
          <div className="field">
            <label htmlFor="t-desc">Description</label>
            <textarea
              id="t-desc"
              value={form.description}
              onChange={(e) => update('description', e.target.value)}
            />
          </div>
          <div className="row">
            <div className="field">
              <label htmlFor="t-horizon">Horizon</label>
              <select
                id="t-horizon"
                value={form.horizon}
                onChange={(e) => update('horizon', e.target.value as Horizon)}
              >
                {HORIZONS.map((h) => (
                  <option key={h} value={h}>
                    {h.replace('_', ' ')}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="t-priority">Priority</label>
              <select
                id="t-priority"
                value={form.priority}
                onChange={(e) => update('priority', e.target.value as Priority)}
              >
                {PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="t-status">Status</label>
              <select
                id="t-status"
                value={form.status}
                onChange={(e) => update('status', e.target.value as TaskStatus)}
              >
                {TASK_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s.replace('_', ' ')}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="row">
            <div className="field">
              <label htmlFor="t-remind">Remind on</label>
              <input
                id="t-remind"
                type="date"
                value={form.remind_on}
                onChange={(e) => update('remind_on', e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="t-goal">Linked goal</label>
              <select
                id="t-goal"
                value={form.goal_id}
                onChange={(e) => update('goal_id', e.target.value)}
              >
                <option value="">— None —</option>
                {goals.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.title}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {saveError && <p className="error">{saveError}</p>}

          <div className="inline-actions">
            <button className="btn" onClick={save} disabled={!form.title.trim() || saving}>
              {saving ? 'Saving…' : form.id ? 'Update task' : 'Create task'}
            </button>
          </div>
        </div>
      </div>

      {loading && <p className="muted">Loading tasks…</p>}
      {error && <p className="error">{error}</p>}
      {!loading && tasks.length === 0 && (
        <div className="empty">No tasks yet. Add one above.</div>
      )}

      {HORIZONS.map((h) => {
        const list = grouped.get(h) ?? []
        if (list.length === 0) return null
        return (
          <section key={h}>
            <h2 className="section-title">{h.replace('_', ' ')}</h2>
            {list.map((task) => (
              <div className="card" key={task.id}>
                <div className="card-row">
                  <div>
                    <div className="card-title">{task.title}</div>
                    <div className="inline-actions" style={{ marginTop: 4 }}>
                      <span className={`badge priority-${task.priority}`}>
                        {task.priority}
                      </span>
                      <span className="badge">{task.status.replace('_', ' ')}</span>
                      {task.remind_on && (
                        <span className="muted small">remind {task.remind_on}</span>
                      )}
                      {task.completed_on && (
                        <span className="muted small">done {task.completed_on}</span>
                      )}
                    </div>
                    {task.description && (
                      <p className="muted small" style={{ marginTop: 6, marginBottom: 0 }}>
                        {task.description}
                      </p>
                    )}
                  </div>
                  <div className="card-actions">
                    <select
                      aria-label="Task status"
                      value={task.status}
                      onChange={(e) => changeStatus(task.id, e.target.value as TaskStatus)}
                    >
                      {TASK_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {s.replace('_', ' ')}
                        </option>
                      ))}
                    </select>
                    {task.status !== 'DONE' && (
                      <button
                        className="btn btn-ghost btn-small"
                        onClick={() => complete(task)}
                      >
                        Complete
                      </button>
                    )}
                    <button
                      className="btn btn-ghost btn-small"
                      onClick={() => startEdit(task)}
                    >
                      Edit
                    </button>
                    <button
                      className="btn btn-danger btn-small"
                      onClick={() => remove(task.id)}
                    >
                      Delete
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </section>
        )
      })}
    </div>
  )
}
