'use client'
import { CalendarX2 } from 'lucide-react'
import { useState } from 'react'

// Cancel button for the manager. A reason is required and is shown to the patient.
export function ManagerCancelButton({ appointmentId, onCancelled }: {
  appointmentId: number
  onCancelled: () => void
}) {
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  if (!open) {
    return <button
      type="button"
      className="managerEditButton managerActionIconButton"
      style={{ color: '#b42318' }}
      aria-label="Cancel appointment"
      title="Cancel appointment"
      onClick={() => { setOpen(true); setReason(''); setError('') }}
    ><CalendarX2 size={17} aria-hidden="true"/></button>
  }

  return <form style={{ gridColumn: '1 / -1', display: 'grid', gap: 8, border: '1px solid #fecaca', background: '#fef2f2', borderRadius: 10, padding: 12 }}
    onSubmit={async event => {
      event.preventDefault()
      if (reason.trim().length < 3) { setError('Write a cancellation reason of at least 3 characters.'); return }
      setSaving(true)
      setError('')
      try {
        const response = await fetch('/api/care-operations', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ role: 'Manager', action: 'cancel', appointmentId, reason: reason.trim() }),
        })
        const result = await response.json().catch(() => ({}))
        if (!response.ok) throw new Error(result.error || 'Unable to cancel the appointment.')
        setOpen(false)
        onCancelled()
      } catch (reasonError) {
        setError(reasonError instanceof Error ? reasonError.message : 'Unable to cancel the appointment.')
      } finally {
        setSaving(false)
      }
    }}>
    <label style={{ display: 'grid', gap: 4 }}>Reason for cancelling booking {appointmentId} (shown to the patient)
      <textarea required minLength={3} maxLength={1000} value={reason} onChange={event => setReason(event.target.value)}/>
    </label>
    <div style={{ display: 'flex', gap: 8 }}>
      <button type="submit" className="managerEditButton" disabled={saving}>{saving ? 'Cancelling…' : 'Confirm cancel'}</button>
      <button type="button" className="managerEditButton" disabled={saving} onClick={() => setOpen(false)}>Keep appointment</button>
    </div>
    {error && <p role="alert" style={{ margin: 0, color: '#b42318' }}>{error}</p>}
  </form>
}
