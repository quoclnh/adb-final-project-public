import { NextResponse } from 'next/server'
import { sql } from 'kysely'
import { db } from '@/lib/db'

export async function PATCH(
  request: Request,
  context: { params: Promise<{ treatmentId: string }> },
) {
  const { treatmentId: raw } = await context.params
  const treatmentId = Number(raw)
  if (!Number.isInteger(treatmentId) || treatmentId < 1) {
    return NextResponse.json({ error: 'Invalid treatment ID' }, { status: 400 })
  }
  let body: Record<string, unknown>
  try { body = await request.json() } catch { return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 }) }
  const name = typeof body.treatmentName === 'string' ? body.treatmentName.trim() : typeof body.treatment_name === 'string' ? body.treatment_name.trim() : ''
  const ongoing = body.isOngoing ?? body.is_ongoing
  if (!name || typeof ongoing !== 'boolean') {
    return NextResponse.json({ error: 'Treatment name and is_ongoing are required' }, { status: 400 })
  }
  try {
    await sql`
      SELECT update_patient_treatment(
        ${treatmentId},
        ${name}::VARCHAR,
        ${ongoing}::BOOLEAN
      )
    `.execute(db)
    return NextResponse.json({ treatment_id: treatmentId, updated: true })
  } catch (error) {
    console.error('Failed to update patient treatment', error)
    return NextResponse.json({ error: 'Unable to update patient treatment' }, { status: 400 })
  }
}
