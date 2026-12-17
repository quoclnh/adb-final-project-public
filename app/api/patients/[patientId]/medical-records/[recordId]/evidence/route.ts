import { NextResponse } from 'next/server'
import { sql } from 'kysely'
import { db } from '@/lib/db'

export async function GET(
  _request: Request,
  context: { params: Promise<{ patientId: string; recordId: string }> },
) {
  const { patientId, recordId } = await context.params
  if (!Number.isInteger(Number(patientId)) || !Number.isInteger(Number(recordId))) {
    return NextResponse.json({ error: 'Invalid patient or medical record ID' }, { status: 400 })
  }
  try {
    const result = await sql`
      SELECT
        medical_record_id,
        evidence_no,
        evidence_type,
        file_path,
        to_char(recorded_at, 'YYYY-MM-DD HH24:MI:SS') AS recorded_at
      FROM get_record_evidence_my(${Number(recordId)})
    `.execute(db)
    return NextResponse.json(result.rows)
  } catch (error) {
    console.error('Failed to load patient record evidence', error)
    return NextResponse.json({ error: 'Unable to load patient record evidence' }, { status: 500 })
  }
}
