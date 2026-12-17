import { NextResponse } from 'next/server'
import { sql } from 'kysely'
import { db } from '@/lib/db'

function patientId(value: string) {
  const id = Number(value)
  return Number.isInteger(id) && id > 0 ? id : null
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ patientId: string }> },
) {
  const id = patientId((await context.params).patientId)
  if (id === null) return NextResponse.json({ error: 'Invalid patient ID' }, { status: 400 })
  try {
    const result = await sql`SELECT * FROM get_patient_treatments(${id})`.execute(db)
    return NextResponse.json(result.rows)
  } catch (error) {
    console.error('Failed to load patient treatments', error)
    return NextResponse.json({ error: 'Unable to load patient treatments' }, { status: 500 })
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ patientId: string }> },
) {
  const id = patientId((await context.params).patientId)
  if (id === null) return NextResponse.json({ error: 'Invalid patient ID' }, { status: 400 })
  let body: Record<string, unknown>
  try { body = await request.json() } catch { return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 }) }
  const name = typeof body.treatmentName === 'string' ? body.treatmentName.trim() : typeof body.treatment_name === 'string' ? body.treatment_name.trim() : ''
  const ongoing = body.isOngoing ?? body.is_ongoing
  if (!name) return NextResponse.json({ error: 'Treatment name is required' }, { status: 400 })
  try {
    const result = await sql<{ create_patient_treatment: number }>`
      SELECT create_patient_treatment(
        ${id},
        ${name}::VARCHAR,
        ${ongoing == null ? true : Boolean(ongoing)}::BOOLEAN
      )
    `.execute(db)
    return NextResponse.json({ treatment_id: result.rows[0]?.create_patient_treatment }, { status: 201 })
  } catch (error) {
    console.error('Failed to create patient treatment', error)
    return NextResponse.json({ error: 'Unable to create patient treatment' }, { status: 400 })
  }
}
