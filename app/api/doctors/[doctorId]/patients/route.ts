import { NextResponse } from 'next/server'
import { sql } from 'kysely'
import { db } from '@/lib/db'

export async function GET(
  _request: Request,
  context: { params: Promise<{ doctorId: string }> },
) {
  const doctorId = Number((await context.params).doctorId)
  if (!Number.isInteger(doctorId) || doctorId < 1) return NextResponse.json({ error: 'Invalid doctor ID' }, { status: 400 })
  try {
    const result = await sql`SELECT * FROM get_doctor_patients(${doctorId})`.execute(db)
    return NextResponse.json(result.rows)
  } catch (error) {
    console.error('Failed to load doctor patients', error)
    return NextResponse.json({ error: 'Unable to load doctor patients' }, { status: 500 })
  }
}
