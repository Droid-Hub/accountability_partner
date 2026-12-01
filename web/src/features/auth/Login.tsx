import { useState } from 'react'
import { supabase } from '../../lib/supabase'

export default function Login() {
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function signIn() {
    setError(null)
    setBusy(true)
    const { error: oauthError } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        scopes: 'https://www.googleapis.com/auth/calendar.events',
        redirectTo: window.location.origin,
      },
    })
    if (oauthError) {
      setError(oauthError.message)
      setBusy(false)
    }
    // On success the browser redirects to Google, so no further handling needed.
  }

  return (
    <div className="centered">
      <div className="login">
        <div className="brand">
          <span className="brand-mark">AP</span>
          <span className="brand-name">Accountability Partner</span>
        </div>
        <div className="card">
          <h2>Welcome back</h2>
          <p className="muted">
            Set SMART goals, track tasks across every horizon, and let your AI partner
            keep you honest.
          </p>
          <button className="btn btn-google" onClick={signIn} disabled={busy}>
            <span aria-hidden>🔐</span>
            {busy ? 'Redirecting…' : 'Sign in with Google'}
          </button>
          {error && <p className="error">{error}</p>}
          <p className="muted small" style={{ marginTop: '1rem', marginBottom: 0 }}>
            Access requires being on the Git allowlist. We also request Google Calendar
            permission so tasks can create reminder events.
          </p>
        </div>
      </div>
    </div>
  )
}
