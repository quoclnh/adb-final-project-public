import { NextResponse } from 'next/server'
import { sql } from 'kysely'
import { db } from '@/lib/db'

function recordId(value: string) {
  const id = Number(value)
  return Number.isInteger(id) && id > 0 ? id : null
}

function optionalTimestamp(value: unknown) {
  return value == null || value === '' ? null : String(value)
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ recordId: string }> },
) {
  const id = recordId((await context.params).recordId)
  if (id === null) return NextResponse.json({ error: 'Invalid medical record ID' }, { status: 400 })
  let body: Record<string, unknown>
  try { body = await request.json() } catch { return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 }) }
  const doctorId = Number(body.doctorId ?? body.doctor_id)
  if (!Number.isInteger(doctorId) || doctorId < 1) return NextResponse.json({ error: 'Invalid doctor ID' }, { status: 400 })
  const symptoms = body.symptoms == null ? null : String(body.symptoms)
  const diagnosis = body.diagnosis == null ? null : String(body.diagnosis)
  const treatment = body.treatmentProvided ?? body.treatment_provided
  const datetime = body.diagnosisDatetime ?? body.diagnosis_datetime
  if (!datetime) return NextResponse.json({ error: 'Diagnosis datetime is required' }, { status: 400 })

  const isRemote = body.isRemote ?? body.is_remote ?? false
  const isSecret = body.isDiagnosisSecret ?? body.is_diagnosis_secret ?? false
  const secretReason = body.secretReason ?? body.secret_reason
  const patientVerified = optionalTimestamp(body.patientVerifiedAt ?? body.patient_verified_at)
  const doctorSigned = optionalTimestamp(body.doctorSignedAt ?? body.doctor_signed_at)

  try {
    await sql`
      SELECT update_medical_record(
        ${doctorId},
        ${id},
        ${symptoms}::TEXT,
        ${diagnosis}::TEXT,
        ${treatment == null ? null : String(treatment)}::TEXT,
        ${String(datetime)}::TIMESTAMP,
        ${Boolean(isRemote)}::BOOLEAN,
        ${Boolean(isSecret)}::BOOLEAN,
        ${secretReason == null ? null : String(secretReason)}::TEXT,
        ${patientVerified}::TIMESTAMP,
        ${doctorSigned}::TIMESTAMP
      )
    `.execute(db)
    return NextResponse.json({ medical_record_id: id, updated: true })
  } catch (error) {
    console.error('Failed to update medical record', error)
    return NextResponse.json({ error: 'Unable to update medical record' }, { status: 400 })
  }
}
