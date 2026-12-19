'use client'

import Image from 'next/image'
import { ChevronDown } from 'lucide-react'
import { useEffect, useState } from 'react'

type CompletedVisit = {
  appointment_id: number
  patient_id: number
  patient_name: string
  doctor_id: number
  doctor_name: string
  scheduled_start: string
  scheduled_end: string
  appointment_type: string
  status: string
  medical_record_id: number | null
  is_diagnosis_secret: boolean
  secret_reason?: string | null
  diagnosis_datetime: string | null
  symptoms: string | null
  diagnosis: string | null
  treatment_provided: string | null
  is_remote: boolean | null
  evidence: {
    evidence_no: number
    evidence_type: string
    file_path: string
    file_size: number
    recorded_at: string
    stored_at: string
  }[]
}

type HistoryState = {
  visits: CompletedVisit[]
  error: string
}

export function DoctorVisitHistory({
  doctorId,
  onNewAssessment,
}: {
  doctorId: number
  onNewAssessment: () => void
}) {
  const [history, setHistory] = useState<HistoryState>({ visits: [], error: '' })
  const [loaded, setLoaded] = useState(false)
  const [expandedVisitId, setExpandedVisitId] = useState<number | null>(null)
  const [loggingVisitId, setLoggingVisitId] = useState<number | null>(null)
  const [accessLogError, setAccessLogError] = useState<{visitId: number; message: string} | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    fetch(`/api/calendar?visits=1&completed=1&doctor=${doctorId}`, { signal: controller.signal })
      .then(async response => {
        const data = await response.json()
        if (!response.ok) throw new Error(data.error || 'Unable to load completed visits.')
        return data as CompletedVisit[]
      })
      .then(visits => setHistory({ visits, error: '' }))
      .catch(error => {
        if (error instanceof Error && error.name !== 'AbortError') {
          setHistory({ visits: [], error: error.message })
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoaded(true)
      })

    return () => controller.abort()
  }, [doctorId])

  const toggleVisitDetails = async (visit: CompletedVisit) => {
    if (expandedVisitId === visit.appointment_id) {
      setExpandedVisitId(null)
      setAccessLogError(null)
      return
    }

    setAccessLogError(null)
    if (visit.medical_record_id === null) {
      setExpandedVisitId(visit.appointment_id)
      return
    }

    setLoggingVisitId(visit.appointment_id)
    try {
      const response = await fetch(`/api/medical-records/${visit.medical_record_id}/access-log`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({accessType: 'viewed', doctorId}),
      })
      const result = await response.json()
      if (!response.ok) {
        throw new Error(result.error || 'Unable to record medical record access.')
      }
      setExpandedVisitId(visit.appointment_id)
    } catch (error) {
      setAccessLogError({
        visitId: visit.appointment_id,
        message: error instanceof Error ? error.message : 'Unable to record medical record access.',
      })
    } finally {
      setLoggingVisitId(null)
    }
  }

  return <section className="panel">
    <div className="panelTitle">
      <h2>Visit history</h2>
      <button onClick={onNewAssessment}>New assessment</button>
    </div>
    {!loaded && <p role="status">Loading completed visits…</p>}
    {history.error && <p role="alert">{history.error}</p>}
    {loaded && !history.error && history.visits.map(visit => {
      const [day, time] = visit.scheduled_start.split(' ')
      const formattedDay = new Date(`${day}T12:00:00`).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
      })
      return <div className="visit doctorVisitRow" key={visit.appointment_id}>
        <div className="datebox"><small>{formattedDay.split(' ')[0]}</small><b>{formattedDay.split(' ')[1]}</b></div>
        <div className="vinfo">
          <strong>{visit.patient_name}</strong>
          <small>Appointment #{visit.appointment_id} · {visit.appointment_type}</small>
          <small>{visit.doctor_name} · {time?.slice(0, 5)} · {visit.status}</small>
        </div>
        <button
          className="doctorVisitDetailsToggle"
          type="button"
          aria-expanded={expandedVisitId === visit.appointment_id}
          aria-controls={`visit-details-${visit.appointment_id}`}
          disabled={loggingVisitId !== null}
          aria-label={loggingVisitId === visit.appointment_id
            ? 'Recording medical record access'
            : expandedVisitId === visit.appointment_id ? 'Hide visit details' : 'Show visit details'}
          onClick={() => void toggleVisitDetails(visit)}
        >
          <ChevronDown
            size={20}
            aria-hidden="true"
            className={expandedVisitId === visit.appointment_id ? 'expanded' : ''}
          />
        </button>
        {accessLogError?.visitId === visit.appointment_id && <p role="alert">{accessLogError.message}</p>}
        {expandedVisitId === visit.appointment_id && <div className="doctorVisitDetails" id={`visit-details-${visit.appointment_id}`}>
          {visit.is_diagnosis_secret && <div className="doctorVisitNotice" role="status">
                <strong>Secret record</strong>
                <p>The patient sees only that the result is confidential. Reason: {visit.secret_reason || 'not given'}</p>
              </div>}
          {visit.medical_record_id
              ? <>
                  <div className="doctorVisitDetailsHeader">
                    <h3>Record #{visit.medical_record_id}</h3>
                  </div>
                  <section className="doctorVisitSection" aria-label="Consultation overview">
                    <h4>Consultation overview</h4>
                    <dl className="doctorVisitFacts">
                      <div>
                        <dt>Consultation time</dt>
                        <dd>{visit.diagnosis_datetime || '—'}</dd>
                      </div>
                      <div>
                        <dt>Appointment type</dt>
                        <dd>{visit.appointment_type}</dd>
                      </div>
                    </dl>
                  </section>
                  <section className="doctorVisitSection" aria-label="Clinical notes">
                    <h4>Clinical notes</h4>
                    <dl className="doctorVisitClinicalNotes">
                      <div>
                        <dt>Symptoms</dt>
                        <dd>{visit.symptoms || '—'}</dd>
                      </div>
                      <div>
                        <dt>Diagnosis</dt>
                        <dd>{visit.diagnosis || '—'}</dd>
                      </div>
                      <div>
                        <dt>Treatment provided</dt>
                        <dd>{visit.treatment_provided || '—'}</dd>
                      </div>
                    </dl>
                  </section>
                  <section className="doctorVisitSection" aria-label="Evidence">
                    <div className="doctorVisitEvidenceHeading">
                      <h4>Evidence</h4>
                      <span>{visit.evidence.length}</span>
                    </div>
                    {visit.evidence.length
                      ? <div className="doctorVisitEvidenceList">
                          {visit.evidence.map(item => <figure className="doctorVisitEvidence" key={item.evidence_no}>
                            <figcaption>
                              <strong>{item.evidence_type} #{item.evidence_no}</strong>
                              <span>{item.file_size} bytes · Recorded {item.recorded_at}</span>
                            </figcaption>
                            {item.evidence_type === 'image'
                              ? <Image
                                  src={item.file_path}
                                  alt={`Evidence image ${item.evidence_no} for appointment ${visit.appointment_id}`}
                                  width={640}
                                  height={480}
                                  unoptimized
                                />
                              : <video controls preload="metadata">
                                  <source src={item.file_path}/>
                                  Your browser does not support video playback.
                                </video>}
                          </figure>)}
                        </div>
                      : <p className="doctorVisitEmptyEvidence">No evidence attached.</p>}
                  </section>
                </>
              : <p className="doctorVisitNoRecord">No medical record is linked to this appointment.</p>}
        </div>}
      </div>
    })}
    {loaded && !history.error && !history.visits.length && <p>No completed visits for this doctor.</p>}
  </section>
}
