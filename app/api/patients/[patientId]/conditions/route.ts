import { NextResponse } from 'next/server'
import { sql } from 'kysely'
import { db } from '@/lib/db'

export async function GET(
  _request: Request,
  context: { params: Promise<{ patientId: string }> },
) {
  const { patientId } = await context.params
  const id = Number(patientId)
  if (!Number.isInteger(id) || id < 1) return NextResponse.json({ error: 'Invalid patient ID' }, { status: 400 })
  try {
    const result = await sql`SELECT * FROM get_patient_conditions(${id})`.execute(db)
    return NextResponse.json(result.rows)
  } catch (error) {
    console.error('Failed to load patient conditions', error)
    return NextResponse.json({ error: 'Unable to load patient conditions' }, { status: 500 })
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ patientId: string }> },
) {
  const { patientId } = await context.params
  const id = Number(patientId)
  if (!Number.isInteger(id) || id < 1) return NextResponse.json({ error: 'Invalid patient ID' }, { status: 400 })
  let body: Record<string, unknown>
  try { body = await request.json() } catch { return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 }) }
  const diseaseId = Number(body.diseaseId ?? body.disease_id)
  if (!Number.isInteger(diseaseId) || diseaseId < 1) {
    return NextResponse.json({ error: 'Invalid disease ID' }, { status: 400 })
  }
  try {
    await sql`SELECT add_patient_condition(${id}, ${diseaseId})`.execute(db)
    return NextResponse.json({ patient_id: id, disease_id: diseaseId, added: true }, { status: 201 })
  } catch (error) {
    console.error('Failed to add patient condition', error)
    return NextResponse.json({ error: 'Unable to add patient condition' }, { status: 400 })
  }
}
