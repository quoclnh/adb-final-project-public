'use client'
import { useState } from 'react'

type Row = Record<string, string>
type Visibility = { restricted: boolean, reason: string, at: string }
const visibilityKey = 'careway:record-visibility'

function decisions(): Record<string, Visibility> {
  try {
    return JSON.parse(localStorage.getItem(visibilityKey) || '{}')
  } catch {
    return {}
  }
}

const storage = 'careway:visit-consents'

function saved(): Row[] {
  try {
    return JSON.parse(localStorage.getItem(storage) || '[]')
  } catch {
    return []
  }
}

export default function EncounterRecords({records, evidence, consents, doctor, patient, doctorName}: {
  records: Row[],
  evidence: Row[],
  consents: Row[],
  doctor: boolean,
  patient: string,
  doctorName: (id: string) => string
}) {
  const [added, setAdded] = useState<Row[]>(saved)
  const [visibility, setVisibility] = useState(decisions)

  function update(id: string, restricted: boolean, reason: string) {
    const next = {...decisions(), [id]: {restricted, reason, at: new Date().toISOString()}}
    localStorage.setItem(visibilityKey, JSON.stringify(next));
    setVisibility(next)
  }

  return <><h2>Medical records</h2>{records.map(r => {
    const id = r.medical_record_id, restricted = visibility[id]?.restricted ?? (r.is_diagnosis_secret === 't'),
      reason = visibility[id]?.reason ?? r.secret_reason, hidden = restricted && !doctor,
      pending = !r.doctor_signed_at && !r.diagnosis
    if (hidden) return null
    const agreements = [...consents, ...added].filter(c => c.medical_record_id === id)
    return <section className="panel form" key={id}><h3>{r.is_remote === 't' ? 'Online consultation' : 'Clinic visit'} ·
      #{id}</h3><p>{doctorName(r.doctor_id)} · {pending ? 'Awaiting consultation' : r.diagnosis_datetime}</p>
      <dl>
        <dt>Symptoms</dt>
        <dd>{r.symptoms}</dd>
        <dt>Diagnosis</dt>
        <dd>{hidden ? 'Restricted to the treating doctor' : r.diagnosis || 'Pending assessment'}</dd>
        {doctor && restricted && <>
            <dt>Reason for restricted diagnosis</dt>
            <dd>{reason}</dd>
        </>}
        <dt>Treatment</dt>
        <dd>{hidden ? 'Restricted with diagnosis' : r.treatment_provided || 'Pending assessment'}</dd>
      </dl>
      {doctor && <details>
          <summary>Medical record attributes</summary>
          <dl>{Object.entries({
            ...r,
            is_diagnosis_secret: restricted ? 'true' : 'false',
            secret_reason: r.secret_reason || reason
          }).map(([field, value]) => <div key={field}>
            <dt>{field}</dt>
            <dd>{value || '—'}</dd>
          </div>)}</dl>
      </details>}
      {doctor && !pending && <section><h4>Patient visibility</h4>{restricted ? <form key="release" onSubmit={e => {
        e.preventDefault();
        update(id, false, '')
      }}><label><input type="checkbox" required/> I have discussed this diagnosis with {patient}.</label>
        <button className="primary">Release diagnosis to patient</button>
      </form> : <>
        <p>{visibility[id]?.at ? 'Released on ' + new Date(visibility[id].at).toLocaleString() : 'Visible to patient'}</p></>}
      </section>}
      <h4>Evidence</h4>{evidence.filter(e => e.medical_record_id === id).map(e => <p
        key={e.evidence_no}>{e.evidence_type} #{e.evidence_no} · {e.recorded_at} · {e.file_size} bytes {e.file_path === 'evidence/maya-diary.png' &&
            <a href={(process.env.NEXT_PUBLIC_BASE_PATH || '') + '/evidence/maya-diary.png'} target="_blank"
               rel="noreferrer">Open diary image</a>}</p>)}{!evidence.some(e => e.medical_record_id === id) &&
            <p>No evidence filed.</p>}
      <h4>Consent</h4>{agreements.map(c => <p
        key={c.consent_type}>{c.consent_type} · {c.agreed_by} · {c.agreed_at}</p>)}{!agreements.length &&
            <p>No consent recorded.</p>}
      {pending && <><p>The patient reviews diagnosis consent before the assessment begins. Recording requires a separate
          decision before the camera or microphone
          starts.</p>{!doctor && ['diagnosis', 'recording'].filter(t => !agreements.some(c => c.consent_type === t)).map(t =>
        <form key={id + t} onSubmit={ev => {
          ev.preventDefault();
          const prior = saved();
          if (!prior.some(c => c.medical_record_id === id && c.consent_type === t)) prior.push({
            medical_record_id: id,
            consent_type: t,
            agreed_by: patient,
            agreed_at: new Date().toISOString()
          });
          localStorage.setItem(storage, JSON.stringify(prior));
          setAdded(prior)
        }}><label><input type="checkbox"
                         required/> {t === 'diagnosis' ? 'I agree to the diagnostic assessment for this visit.' : 'I agree to recording this consultation (optional).'}
        </label>
          <button>Give {t} consent</button>
        </form>)}</>}
    </section>
  })}{!records.length && <p>No medical records for this patient.</p>}</>
}
