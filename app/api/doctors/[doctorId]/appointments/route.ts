import { NextResponse } from 'next/server'
import { sql } from 'kysely'
import { db } from '@/lib/db'

export async function GET(
  request: Request,
  context: { params: Promise<{ doctorId: string }> },
) {
  const doctorId = Number((await context.params).doctorId)
  if (!Number.isInteger(doctorId) || doctorId < 1) return NextResponse.json({ error: 'Invalid doctor ID' }, { status: 400 })
  const { searchParams } = new URL(request.url)
  const start = searchParams.get('start')
  const end = searchParams.get('end')
  const status = searchParams.get('status') || null
  if (!start || !end) return NextResponse.json({ error: 'Start and end are required' }, { status: 400 })
  try {
    const result = await sql`
      SELECT * FROM get_doctor_appointments(
        ${doctorId},
        ${start}::TIMESTAMP,
        ${end}::TIMESTAMP,
        ${status}::VARCHAR
      )
    `.execute(db)
    return NextResponse.json(result.rows)
  } catch (error) {
    console.error('Failed to load doctor appointments', error)
    return NextResponse.json({ error: 'Unable to load doctor appointments' }, { status: 500 })
  }
}
