'use client'
import { useState, useEffect } from 'react'

const fields = [['full_name', 'Full name', 255], ['identity_number', 'Demo identity number', 20], ['date_of_birth', 'Date of birth', 0], ['contact_phone', 'Contact phone', 30], ['contact_email', 'Contact email', 255], ['medical_history', 'Medical history', 0], ['emergency_contact_name', 'Emergency contact name', 255], ['emergency_contact_phone', 'Emergency contact phone', 30], ['current_address', 'Pickup address', 0]] as const
type Props = { patientId: string; name: string; address: string; onSave: (n: string, a: string) => void }

export function Profile({patientId, name, address, onSave}: Props) {
  const [data, set] = useState<Record<string, string>>({}), [ready, R] = useState(false), [error, E] = useState('')
  useEffect(() => {
    let saved = {};
    try {
      saved = JSON.parse(localStorage.getItem((patientId === '1' ? 'careway:profile' : 'careway:profile:' + patientId)) || '{}')
    } catch {
    }
    set({
      patient_id: patientId,
      identity_number: 'DEMO-' + patientId.padStart(6, '0'),
      date_of_birth: '1999-06-15', ...(patientId === '1' ? {
        contact_phone: '03-555-0101',
        contact_email: 'maya.lin@example.invalid',
        medical_history: 'History of hypertension. Follow-up care with Dr. Lin Wei.',
        emergency_contact_name: 'Jamie Lin',
        emergency_contact_phone: '03-555-0102',
        lng: '120.998',
        lat: '24.795'
      } : {}),
      full_name: name,
      current_address: address, ...saved
    });
    R(true)
  }, [name, address])
  const update = (k: string, v: string) => set({...data, [k]: v})
  return ready ? <form className="panel form" onSubmit={e => {
    e.preventDefault();
    if (!data.full_name.trim() || !data.identity_number.trim()) {
      E('Enter a name and demo identity number.');
      return
    }
    if (Boolean(data.lng) !== Boolean(data.lat)) {
      E('Enter both coordinates, or leave both empty.');
      return
    }
    E('');
    localStorage.setItem((patientId === '1' ? 'careway:profile' : 'careway:profile:' + patientId), JSON.stringify(data));
    onSave(data.full_name.trim(), data.current_address || '')
  }}><h2>Patient profile</h2><p>Use synthetic information for this demo.</p>
    <div className="profileGrid"><label>Patient ID<input value={data.patient_id}
                                                         readOnly/></label>{fields.map(([k, label, max]) => <label
      key={k}>{label}{k === 'medical_history' ?
      <textarea value={data[k] || ''} onChange={e => update(k, e.target.value)}/> : <input
        type={k === 'date_of_birth' ? 'date' : k === 'contact_email' ? 'email' : k.includes('phone') ? 'tel' : 'text'}
        maxLength={max || undefined} required={['full_name', 'identity_number', 'date_of_birth'].includes(k)}
        value={data[k] || ''} onChange={e => update(k, e.target.value)}/>}</label>)}</div>
    <h2>Current location</h2><p>Geographic point in WGS 84 (SRID 4326).</p>
    <div className="profileGrid">{['lng', 'lat'].map((k, i) => <label key={k}>{i ? 'Latitude' : 'Longitude'}<input
      type="number" step="any" min={i ? -90 : -180} max={i ? 90 : 180} value={data[k] || ''}
      onChange={e => update(k, e.target.value)}/></label>)}</div>
    {error && <p role="alert">{error}</p>}
    <button className="primary">Save profile</button>
  </form> : null
}
