import { NextResponse } from 'next/server'
import { sql } from 'kysely'
import { db } from '@/lib/db'

export async function POST(request: Request) {
  let body: Record<string, unknown>
  try { body = await request.json() } catch { return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 }) }
  const doctorId = Number(body.doctorId ?? body.doctor_id)
  const appointmentId = Number(body.appointmentId ?? body.appointment_id)
  const datetime = body.diagnosisDatetime ?? body.diagnosis_datetime
  if (!Number.isInteger(doctorId) || !Number.isInteger(appointmentId) || !datetime) {
    return NextResponse.json({ error: 'Doctor, appointment, and diagnosis datetime are required' }, { status: 400 })
  }
  const value = (camel: string, snake: string) => body[camel] ?? body[snake]
  try {
    const result = await sql<{ create_medical_record: number }>`
      SELECT create_medical_record(
        ${doctorId},
        ${appointmentId},
        ${value('symptoms', 'symptoms') == null ? null : String(value('symptoms', 'symptoms'))}::TEXT,
        ${value('diagnosis', 'diagnosis') == null ? null : String(value('diagnosis', 'diagnosis'))}::TEXT,
        ${value('treatmentProvided', 'treatment_provided') == null ? null : String(value('treatmentProvided', 'treatment_provided'))}::TEXT,
        ${String(datetime)}::TIMESTAMP,
        ${Boolean(value('isRemote', 'is_remote') ?? false)}::BOOLEAN,
        ${value('patientVerifiedAt', 'patient_verified_at') == null ? null : String(value('patientVerifiedAt', 'patient_verified_at'))}::TIMESTAMP,
        ${value('doctorSignedAt', 'doctor_signed_at') == null ? null : String(value('doctorSignedAt', 'doctor_signed_at'))}::TIMESTAMP
      )
    `.execute(db)
    return NextResponse.json({ medical_record_id: result.rows[0]?.create_medical_record }, { status: 201 })
  } catch (error) {
    console.error('Failed to create medical record', error)
    return NextResponse.json({ error: 'Unable to create medical record' }, { status: 400 })
  }
}
