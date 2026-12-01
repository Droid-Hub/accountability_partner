import { useState } from 'react'
import { supabase, useRealtimeList } from '../../lib/supabase'
import {
  INCENTIVE_KINDS,
  type Incentive,
  type IncentiveKind,
  type LedgerEntry,
} from '../../types'

interface Props {
  userId: string
}

interface FormState {
  id: string | null
  kind: IncentiveKind
  label: string
  description: string
  points: string
}

const EMPTY_FORM: FormState = {
  id: null,
  kind: 'REWARD',
  label: '',
  description: '',
  points: '10',
}

export default function RewardsPanel({ userId }: Props) {
  const { rows: incentives, loading, error } = useRealtimeList<Incentive>('incentives', {
    column: 'owner_id',
    value: userId,
  })
  const { rows: ledger } = useRealtimeList<LedgerEntry>('incentive_ledger', {
    column: 'owner_id',
    value: userId,
  })
  const [form, setForm] = useState<FormState>(EMPTY_FORM)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)

  function update<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((f) => ({ ...f, [key]: value }))
  }

  function startEdit(inc: Incentive) {
    setForm({
      id: inc.id,
      kind: inc.kind,
      label: inc.label,
      description: inc.description ?? '',
      points: String(inc.points),
    })
    setSaveError(null)
  }

  async function save() {
    if (!form.label.trim() || saving) return
    setSaving(true)
    setSaveError(null)
    const pointsNum = Number(form.points)
    const payload = {
      ...(form.id ? { id: form.id } : {}),
      owner_id: userId,
      kind: form.kind,
      label: form.label.trim(),
      description: form.description.trim() || null,
      points: Number.isFinite(pointsNum) ? Math.round(pointsNum) : 0,
    }
    const { error: upsertError } = await supabase.from('incentives').upsert(payload)
    if (upsertError) {
      setSaveError(upsertError.message)
    } else {
      setForm(EMPTY_FORM)
    }
    setSaving(false)
  }

  async function remove(id: string) {
    await supabase.from('incentives').delete().eq('id', id)
    if (form.id === id) setForm(EMPTY_FORM)
  }

  return (
    <div className="panel">
      <div className="panel-header">
        <h1>Rewards &amp; Punishments</h1>
        {form.id && (
          <button className="btn btn-ghost btn-small" onClick={() => setForm(EMPTY_FORM)}>
            Cancel edit
          </button>
        )}
      </div>

      <div className="card">
        <h3>{form.id ? 'Edit incentive' : 'New incentive'}</h3>
        <div className="form">
          <div className="row">
            <div className="field" style={{ maxWidth: 160 }}>
              <label htmlFor="r-kind">Kind</label>
              <select
                id="r-kind"
                value={form.kind}
                onChange={(e) => update('kind', e.target.value as IncentiveKind)}
              >
                {INCENTIVE_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="r-label">Label</label>
              <input
                id="r-label"
                value={form.label}
                onChange={(e) => update('label', e.target.value)}
                placeholder={form.kind === 'REWARD' ? 'Movie night' : 'No dessert'}
              />
            </div>
            <div className="field" style={{ maxWidth: 120 }}>
              <label htmlFor="r-points">Points</label>
              <input
                id="r-points"
                type="number"
                value={form.points}
                onChange={(e) => update('points', e.target.value)}
              />
            </div>
          </div>
          <div className="field">
            <label htmlFor="r-desc">Description</label>
            <textarea
              id="r-desc"
              value={form.description}
              onChange={(e) => update('description', e.target.value)}
            />
          </div>

          {saveError && <p className="error">{saveError}</p>}

          <div className="inline-actions">
            <button className="btn" onClick={save} disabled={!form.label.trim() || saving}>
              {saving ? 'Saving…' : form.id ? 'Update' : 'Add to catalog'}
            </button>
          </div>
        </div>
      </div>

      <h2 className="section-title">Catalog</h2>
      {loading && <p className="muted">Loading…</p>}
      {error && <p className="error">{error}</p>}
      {!loading && incentives.length === 0 && (
        <div className="empty">No incentives yet. Define rewards and punishments above.</div>
      )}
      {incentives.map((inc) => (
        <div className="card" key={inc.id}>
          <div className="card-row">
            <div>
              <div className="card-title">
                {inc.label}{' '}
                <span className={`badge ${inc.kind === 'REWARD' ? 'reward' : 'punishment'}`}>
                  {inc.kind}
                </span>
              </div>
              <div className="inline-actions" style={{ marginTop: 4 }}>
                <span className="muted small">{inc.points} pts</span>
                {inc.description && <span className="muted small">— {inc.description}</span>}
              </div>
            </div>
            <div className="card-actions">
              <button className="btn btn-ghost btn-small" onClick={() => startEdit(inc)}>
                Edit
              </button>
              <button className="btn btn-danger btn-small" onClick={() => remove(inc.id)}>
                Delete
              </button>
            </div>
          </div>
        </div>
      ))}

      <h2 className="section-title">Ledger</h2>
      {ledger.length === 0 && (
        <div className="empty">No ledger entries yet. They appear as incentives are applied.</div>
      )}
      <div className="ledger-feed">
        {ledger.map((entry) => {
          const positive = entry.kind === 'REWARD'
          return (
            <div className="ledger-item" key={entry.id}>
              <div>
                <strong>{entry.label}</strong>
                {entry.reason && <span className="muted small"> — {entry.reason}</span>}
                <div className="muted small">
                  {new Date(entry.created_at).toLocaleString()}
                </div>
              </div>
              <span className={`points ${positive ? 'pos' : 'neg'}`}>
                {positive ? '+' : '−'}
                {Math.abs(entry.points)}
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}
