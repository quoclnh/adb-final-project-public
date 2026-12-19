import { NextResponse } from 'next/server'
import { sql } from 'kysely'
import { db } from '@/lib/db'

// Pictures and videos of one medical record, for the patient who owns it.
// request: the optional symptom picture and video the patient sent with the online consultation request
// doctor:  the images and videos the doctor saved with the consultation
export async function GET(
  _request: Request,
  context: { params: Promise<{ patientId: string; recordId: string }> },
) {
  const { patientId: rawPatient, recordId: rawRecord } = await context.params
  const patientId = Number(rawPatient)
  const recordId = Number(rawRecord)
  if (![patientId, recordId].every(value => Number.isSafeInteger(value) && value > 0)) {
    return NextResponse.json({ error: 'Invalid patient or medical record ID' }, { status: 400 })
  }
  try {
    const record = await sql<{ appointment_id: number | null; is_diagnosis_secret: boolean }>`
      SELECT appointment_id, is_diagnosis_secret FROM public.medical_record
      WHERE medical_record_id = ${recordId}::integer
        AND patient_id = ${patientId}::integer
    `.execute(db)
    if (!record.rows.length) {
      return NextResponse.json({ error: 'Medical record not found for this patient.' }, { status: 404 })
    }
    const appointmentId = record.rows[0].appointment_id
    const secret = record.rows[0].is_diagnosis_secret

    const requestFiles = appointmentId == null ? { rows: [] } : await sql<{
      file_no: number; file_kind: string; content_type: string
    }>`
      SELECT file_no, file_kind, content_type
      FROM public.appointment_request_file
      WHERE appointment_id = ${appointmentId}::integer
        AND file_kind IN ('symptom_picture', 'symptom_video')
      ORDER BY file_no
    `.execute(db)

    // a secret record keeps the doctor's files away from the patient
    const doctorFiles = secret ? { rows: [] } : await sql<{ evidence_no: number; evidence_type: string; file_path: string }>`
      SELECT evidence_no, evidence_type, file_path
      FROM public.evidence
      WHERE medical_record_id = ${recordId}::integer
      ORDER BY evidence_no
    `.execute(db)

    return NextResponse.json({
      doctorSecret: secret,
      request: requestFiles.rows.map(file => ({
        kind: file.file_kind === 'symptom_video' ? 'video' : 'image',
        label: file.file_kind === 'symptom_video' ? 'Symptom video' : 'Symptom picture',
        url: `/api/appointments/${appointmentId}/request-files/${file.file_no}?role=Patient&actor=${patientId}`,
      })),
      doctor: doctorFiles.rows.map(file => ({
        kind: file.evidence_type === 'video' ? 'video' : 'image',
        label: `Doctor evidence #${file.evidence_no}`,
        url: file.file_path,
      })),
    }, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (error) {
    console.error('Failed to load medical record media', error)
    return NextResponse.json({ error: 'Unable to load pictures and videos.' }, { status: 500 })
  }
}
