'use client'
import { useState } from 'react'
import { MAX_EVIDENCE_TOTAL_SIZE_MB } from '@/lib/evidence-limits'

export type IdentityDocumentType = 'NHI' | 'Identity Card' | 'ARC'

export type OnlineConsultationValue = {
  symptomPicture: File | null
  symptomVideo: File | null
  documentType: IdentityDocumentType
  identityDocument: File | null
  faceImage: File | null
  syntheticConfirmed: boolean
  assessmentAgreed: boolean
  consentAnswer: '' | 'yes' | 'no'
}

export const emptyOnlineConsultation: OnlineConsultationValue = {
  symptomPicture: null,
  symptomVideo: null,
  documentType: 'NHI',
  identityDocument: null,
  faceImage: null,
  syntheticConfirmed: false,
  assessmentAgreed: false,
  consentAnswer: '',
}

// Lists what is still missing in the online consultation part of the form
export function onlineConsultationProblems(value: OnlineConsultationValue) {
  const problems: string[] = []
  if (!value.identityDocument) problems.push('Document image (identity verification)')
  if (!value.faceImage) problems.push('Face image (identity verification)')
  if (value.consentAnswer !== 'yes') problems.push('Read the informed consent and choose Yes')
  if (!value.syntheticConfirmed) problems.push('Tick: these are synthetic files')
  if (!value.assessmentAgreed) problems.push('Tick: I agree to remote assessment and identity checks')
  const total = [value.symptomPicture, value.symptomVideo, value.identityDocument, value.faceImage]
    .reduce((sum, file) => sum + (file?.size ?? 0), 0)
  if (total > MAX_EVIDENCE_TOTAL_SIZE_MB * 1024 * 1024) problems.push(`All files together must be ${MAX_EVIDENCE_TOTAL_SIZE_MB} MB or less`)
  return problems
}

// Adapted from a hospital telemedicine consent form, for this course project
const CONSENT_CLAUSES = [
  'I agree to accept self funded remote diagnosis and treatment. The diagnosis and treatment include: (1) condition inquiry, (2) condition diagnosis after hospital discharge, (3) prescription adjustment and care instructions, (4) health education, and (5) prescriptions (rural areas and offshore islands only).',
  'If telemedicine serves patients located in Taiwan and its outer islands, it is regarded as a domestic service. You will be charged NT$500 for 5 to 10 minutes of basic diagnosis and treatment. If the service is over 10 minutes, you will pay an additional NT$100 per minute. If telemedicine serves patients located outside Taiwan, it is considered an overseas service. You will pay NT$6500 for 30 minutes of basic diagnosis and treatment. If the service is over 30 minutes, you will pay an additional NT$200 per minute.',
  'According to the Medical Institution Medical Privacy Preservation Regulations published by the Department of Medical Affairs of the Ministry of Health and Welfare in 2015, sound and video recording requires patient consent.',
  'According to the demands of the health authority, remote diagnosis and treatment by telemedicine requires sound and video recording and archiving of the entire process, to protect the rights and interests of both parties. Your rights are protected by law, including the confidentiality of personal information and privacy. A medical record retrieval application is required to access the information.',
  'For questions, contact the Careway service desk through this app.',
  'If this notification agreement is insufficient, both parties shall negotiate according to the principles of good faith, commercial practice and standard medical regulations. The legal relationships created by this agreement shall be interpreted and applied according to the laws of the Republic of China, and the principles of the conflict of laws do not apply. If disputes and litigation result from this agreement, both parties agree to designate the Taiwan Taipei District Court as the court of first instance.',
]

function FilePick({ label, accept, file, onChange }: {
  label: string; accept: string; file: File | null; onChange: (file: File | null) => void
}) {
  const [inputKey, setInputKey] = useState(0)
  return (
    <div style={{ display: 'grid', gap: 6, alignContent: 'start' }}>
      <label>{label}
        <input key={inputKey} type="file" accept={accept}
          onChange={event => onChange(event.target.files?.[0] ?? null)}/>
      </label>
      {file && <button type="button" className="secondary" style={{ justifySelf: 'start', color: '#b42318' }}
        onClick={() => { onChange(null); setInputKey(inputKey + 1) }}>Remove</button>}
    </div>
  )
}

const IMAGE_TYPES = 'image/jpeg,image/png,image/gif,image/webp'
const VIDEO_TYPES = 'video/mp4,video/quicktime,video/webm'

export function OnlineConsultationFields({ value, onChange }: {
  value: OnlineConsultationValue
  onChange: (value: OnlineConsultationValue) => void
}) {
  const [consentOpen, setConsentOpen] = useState(false)
  const set = (patch: Partial<OnlineConsultationValue>) => onChange({ ...value, ...patch })
  const twoColumns: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 16 }

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <h3 style={{ margin: 0 }}>Online consultation</h3>
      <p style={{ margin: 0 }}>Use fictional files only. Combined limit {MAX_EVIDENCE_TOTAL_SIZE_MB} MB. Your saved location is used for clinic comparison.</p>
      <div style={twoColumns}>
        <FilePick label="Picture · optional" accept={IMAGE_TYPES} file={value.symptomPicture}
          onChange={file => set({ symptomPicture: file })}/>
        <FilePick label="Video · optional" accept={VIDEO_TYPES} file={value.symptomVideo}
          onChange={file => set({ symptomVideo: file })}/>
      </div>

      <h3 style={{ margin: '8px 0 0' }}>Identity verification</h3>
      <details>
        <summary>Need synthetic files for class?</summary>
        <p style={{ margin: '8px 0 0' }}>Make a simple picture of a card with an invented name and number, and use a drawn or generated face. Never upload a real identity document or a real face.</p>
      </details>
      <label>Document
        <select value={value.documentType} onChange={event => set({ documentType: event.target.value as IdentityDocumentType })}>
          <option value="NHI">NHI</option>
          <option value="Identity Card">Identity Card</option>
          <option value="ARC">ARC</option>
        </select>
      </label>
      <div style={twoColumns}>
        <FilePick label="Document image" accept={IMAGE_TYPES} file={value.identityDocument}
          onChange={file => set({ identityDocument: file })}/>
        <FilePick label="Face image" accept={IMAGE_TYPES} file={value.faceImage}
          onChange={file => set({ faceImage: file })}/>
      </div>

      <button type="button" className="secondary" style={{ justifySelf: 'start' }} onClick={() => setConsentOpen(true)}>
        Read informed consent{value.consentAnswer === 'yes' ? ' · accepted' : ''}
      </button>
      <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <input type="checkbox" style={{ width: 'auto', margin: 0 }} checked={value.syntheticConfirmed} onChange={event => set({ syntheticConfirmed: event.target.checked })}/>
        These are synthetic files. No genuine ID or patient image is included.
      </label>
      <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <input type="checkbox" style={{ width: 'auto', margin: 0 }} checked={value.assessmentAgreed} onChange={event => set({ assessmentAgreed: event.target.checked })}/>
        I agree to remote assessment, identity checks and the access described in the informed consent.
      </label>

      {consentOpen && (
        <div role="dialog" aria-modal="true" aria-labelledby="telemedicine-consent-title"
          onClick={() => setConsentOpen(false)}
          style={{ position: 'fixed', inset: 0, zIndex: 6000, background: 'rgba(15,23,42,.45)', display: 'grid', placeItems: 'center', padding: 16 }}>
          <div onClick={event => event.stopPropagation()}
            style={{ background: '#fff', color: '#0f172a', borderRadius: 14, maxWidth: 720, width: '100%', maxHeight: '85vh', overflowY: 'auto', padding: 24, boxShadow: '0 20px 50px rgba(0,0,0,.3)' }}>
            <h2 id="telemedicine-consent-title" style={{ marginTop: 0 }}>Telemedicine informed consent</h2>
            <ol style={{ paddingLeft: 20, lineHeight: 1.6 }}>
              {CONSENT_CLAUSES.map(clause => <li key={clause.slice(0, 24)} style={{ marginBottom: 8 }}>{clause}</li>)}
            </ol>
            <fieldset style={{ border: '1px solid #e2e8f0', borderRadius: 10, padding: 12 }}>
              <legend>I accept the terms above of Careway</legend>
              <div style={{ display: 'flex', gap: 32 }}>
                {(['yes', 'no'] as const).map(answer =>
                  <label key={answer} style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
                    <input type="radio" name="telemedicine-consent" style={{ width: 'auto', margin: 0 }}
                      checked={value.consentAnswer === answer}
                      onChange={() => set({ consentAnswer: answer })}/>
                    {answer === 'yes' ? 'Yes' : 'No'}
                  </label>)}
              </div>
            </fieldset>
            <p style={{ fontSize: 13, color: '#475569' }}>Signatory disclaimer: the information above has been explained to me, and I have been sufficiently informed about this agreement. I can ask my clinician or the examination unit for information at any time after signing.</p>
            {value.consentAnswer === 'no' && <p role="alert" style={{ color: '#b42318' }}>An online consultation cannot be requested without this consent. You can choose Clinic pickup instead.</p>}
            <button type="button" className="primary" onClick={() => setConsentOpen(false)}>Close</button>
          </div>
        </div>
      )}
    </div>
  )
}
