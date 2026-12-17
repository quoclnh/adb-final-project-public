import { NextResponse } from 'next/server'
import { sql } from 'kysely'
import { db } from '@/lib/db'

export async function GET(
  _request: Request,
  context: { params: Promise<{ recordId: string }> },
) {
  const id = Number((await context.params).recordId)
  if (!Number.isInteger(id) || id < 1) return NextResponse.json({ error: 'Invalid medical record ID' }, { status: 400 })
  try {
    const result = await sql`
      SELECT
        medical_record_id,
        consent_type,
        agreed_by,
        to_char(agreed_at, 'YYYY-MM-DD HH24:MI:SS') AS agreed_at,
        patient_id
      FROM get_record_consents(${id})
    `.execute(db)
    return NextResponse.json(result.rows)
  } catch (error) {
    console.error('Failed to load record consents', error)
    return NextResponse.json({ error: 'Unable to load record consents' }, { status: 500 })
  }
}
