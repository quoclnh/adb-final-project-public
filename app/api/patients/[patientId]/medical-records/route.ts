import { NextResponse } from 'next/server'
import { sql } from 'kysely'
import { db } from '@/lib/db'

export async function GET(
  _request: Request,
  context: { params: Promise<{ patientId: string }> },
) {
  const id = Number((await context.params).patientId)
  if (!Number.isInteger(id) || id < 1) return NextResponse.json({ error: 'Invalid patient ID' }, { status: 400 })
  try {
    const result = await sql`
      SELECT
        patient_id,
        medical_record_id,
        symptoms,
        diagnosis,
        treatment_provided,
        to_char(diagnosis_datetime, 'YYYY-MM-DD HH24:MI:SS') AS diagnosis_datetime
      FROM get_patient_medical_records(${id})
    `.execute(db)
    return NextResponse.json(result.rows)
  } catch (error) {
    console.error('Failed to load patient medical records', error)
    return NextResponse.json({ error: 'Unable to load patient medical records' }, { status: 500 })
  }
}
