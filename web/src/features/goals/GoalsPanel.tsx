import { useMemo, useState } from 'react'
import { supabase, useRealtimeList } from '../../lib/supabase'
import { validateSmart, type SmartCriterion, type SmartResult } from '../../lib/smart'
import {
  GOAL_STATUSES,
  HORIZONS,
  type Goal,
  type GoalStatus,
  type Horizon,
} from '../../types'

interface Props {
  userId: string
}

interface FormState {
  id: string | null
  title: string
  horizon: Horizon
  specific: string
  measurable: string
  achievable: string
  relevant: string
  time_bound: string
  metric_target: string
}

const EMPTY_FORM: FormState = {
  id: null,
  title: '',
  horizon: 'MONTHLY',
  specific: '',
  measurable: '',
  achievable: '',
  relevant: '',
  time_bound: '',
  metric_target: '',
}

export default function GoalsPanel({ userId }: Props) {
  const { rows: goals, loading, error } = useRealtimeList<Goal>('goals', {
    column: 'owner_id',
    value: userId,
  })
  const [form, setForm] = useState<FormState>(EMPTY_FORM)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)

  const metricTargetNum = form.metric_target.trim() === '' ? null : Number(form.metric_target)

  const smart: SmartResult = useMemo(
    () =>
      validateSmart({
        title: form.title,
        specific: form.specific,
        measurable: form.measurable,
        achievable: form.achievable,
        relevant: form.relevant,
        time_bound: form.time_bound || null,
        metric_target: metricTargetNum,
        horizon: form.horizon,
      }),
    [form, metricTargetNum],
  )

  const titleOk = form.title.trim().length > 0
  const canSave = smart.valid && titleOk && !saving

  function update<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((f) => ({ ...f, [key]: value }))
  }

  function startEdit(goal: Goal) {
    setForm({
      id: goal.id,
      title: goal.title,
      horizon: goal.horizon,
      specific: goal.specific ?? '',
      measurable: goal.measurable ?? '',
      achievable: goal.achievable ?? '',
      relevant: goal.relevant ?? '',
      time_bound: goal.time_bound ?? '',
      metric_target: goal.metric_target == null ? '' : String(goal.metric_target),
    })
    setSaveError(null)
  }

  async function save() {
    if (!canSave) return
    setSaving(true)
    setSaveError(null)
    const payload = {
      ...(form.id ? { id: form.id } : {}),
      owner_id: userId,
      title: form.title.trim(),
      horizon: form.horizon,
      specific: form.specific.trim() || null,
      measurable: form.measurable.trim() || null,
      achievable: form.achievable.trim() || null,
      relevant: form.relevant.trim() || null,
      time_bound: form.time_bound || null,
      metric_target: metricTargetNum,
      smart_valid: true,
    }
    const { error: upsertError } = await supabase.from('goals').upsert(payload)
    if (upsertError) {
      setSaveError(upsertError.message)
    } else {
      setForm(EMPTY_FORM)
    }
    setSaving(false)
  }

  async function remove(id: string) {
    await supabase.from('goals').delete().eq('id', id)
    if (form.id === id) setForm(EMPTY_FORM)
  }

  async function changeStatus(id: string, status: GoalStatus) {
    await supabase.from('goals').update({ status }).eq('id', id)
  }

  return (
    <div className="panel">
      <div className="panel-header">
        <h1>Goals</h1>
        {form.id && (
          <button className="btn btn-ghost btn-small" onClick={() => setForm(EMPTY_FORM)}>
            Cancel edit
          </button>
        )}
      </div>

      <div className="card">
        <h3>{form.id ? 'Edit goal' : 'New SMART goal'}</h3>
        <div className="form">
          <div className="row">
            <div className="field">
              <label htmlFor="g-title">Title</label>
              <input
                id="g-title"
                value={form.title}
                onChange={(e) => update('title', e.target.value)}
                placeholder="Run a half marathon"
              />
            </div>
            <div className="field" style={{ maxWidth: 180 }}>
              <label htmlFor="g-horizon">Horizon</label>
              <select
                id="g-horizon"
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
          </div>

          <div className="field">
            <label htmlFor="g-specific">Specific</label>
            <textarea
              id="g-specific"
              value={form.specific}
              onChange={(e) => update('specific', e.target.value)}
              placeholder="What exactly will you accomplish?"
            />
          </div>

          <div className="row">
            <div className="field">
              <label htmlFor="g-measurable">Measurable</label>
              <textarea
                id="g-measurable"
                value={form.measurable}
                onChange={(e) => update('measurable', e.target.value)}
                placeholder="How will you track progress?"
              />
            </div>
            <div className="field" style={{ maxWidth: 160 }}>
              <label htmlFor="g-metric">Metric target</label>
              <input
                id="g-metric"
                type="number"
                value={form.metric_target}
                onChange={(e) => update('metric_target', e.target.value)}
                placeholder="e.g. 21"
              />
            </div>
          </div>

          <div className="row">
            <div className="field">
              <label htmlFor="g-achievable">Achievable</label>
              <textarea
                id="g-achievable"
                value={form.achievable}
                onChange={(e) => update('achievable', e.target.value)}
                placeholder="Why is this realistic?"
              />
            </div>
            <div className="field">
              <label htmlFor="g-relevant">Relevant</label>
              <textarea
                id="g-relevant"
                value={form.relevant}
                onChange={(e) => update('relevant', e.target.value)}
                placeholder="Why does this matter to you?"
              />
            </div>
          </div>

          <div className="field" style={{ maxWidth: 220 }}>
            <label htmlFor="g-time">Time-bound (target date)</label>
            <input
              id="g-time"
              type="date"
              value={form.time_bound}
              onChange={(e) => update('time_bound', e.target.value)}
            />
          </div>

          <ul className="smart-list">
            <SmartRow label="Specific" crit={smart.specific} />
            <SmartRow label="Measurable" crit={smart.measurable} />
            <SmartRow label="Achievable" crit={smart.achievable} />
            <SmartRow label="Relevant" crit={smart.relevant} />
            <SmartRow label="Time-bound" crit={smart.timeBound} />
          </ul>

          {saveError && <p className="error">{saveError}</p>}

          <div className="inline-actions">
            <button className="btn" onClick={save} disabled={!canSave}>
              {saving ? 'Saving…' : form.id ? 'Update goal' : 'Create goal'}
            </button>
            {!titleOk && <span className="muted small">Add a title to save.</span>}
          </div>
        </div>
      </div>

      <h2 className="section-title">Your goals</h2>
      {loading && <p className="muted">Loading goals…</p>}
      {error && <p className="error">{error}</p>}
      {!loading && goals.length === 0 && (
        <div className="empty">No goals yet. Create your first SMART goal above.</div>
      )}
      {goals.map((goal) => (
        <div className="card" key={goal.id}>
          <div className="card-row">
            <div>
              <div className="card-title">{goal.title}</div>
              <div className="inline-actions" style={{ marginTop: 4 }}>
                <span className="badge">{goal.horizon.replace('_', ' ')}</span>
                <span className="badge">{goal.status}</span>
                {goal.time_bound && (
                  <span className="muted small">by {goal.time_bound}</span>
                )}
                {goal.metric_target != null && (
                  <span className="muted small">
                    {goal.metric_current ?? 0} / {goal.metric_target}
                  </span>
                )}
              </div>
              {goal.specific && (
                <p className="muted small" style={{ marginTop: 6, marginBottom: 0 }}>
                  {goal.specific}
                </p>
              )}
            </div>
            <div className="card-actions">
              <select
                aria-label="Goal status"
                value={goal.status}
                onChange={(e) => changeStatus(goal.id, e.target.value as GoalStatus)}
              >
                {GOAL_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
              <button className="btn btn-ghost btn-small" onClick={() => startEdit(goal)}>
                Edit
              </button>
              <button className="btn btn-danger btn-small" onClick={() => remove(goal.id)}>
                Delete
              </button>
            </div>
          </div>
        </div>
      ))}
    </div>
  )
}

function SmartRow({ label, crit }: { label: string; crit: SmartCriterion }) {
  return (
    <li className={`smart-item ${crit.ok ? 'ok' : 'fail'}`}>
      <span className="smart-mark" aria-hidden>
        {crit.ok ? '✓' : '✗'}
      </span>
      <span>
        <span className="label">{label}: </span>
        <span className="muted">{crit.message}</span>
      </span>
    </li>
  )
}
