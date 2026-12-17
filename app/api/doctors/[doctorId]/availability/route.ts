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
  const start = searchParams.get('start') || null
  const end = searchParams.get('end') || null
  try {
    const result = await sql`
      SELECT
        doctor_id,
        to_char(available_day, 'YYYY-MM-DD') AS available_day,
        start_hour::TEXT,
        end_hour::TEXT,
        availability_type
      FROM get_doctor_availability(${doctorId}, ${start}::DATE, ${end}::DATE)
    `.execute(db)
    return NextResponse.json(result.rows)
  } catch (error) {
    console.error('Failed to load doctor availability', error)
    return NextResponse.json({ error: 'Unable to load doctor availability' }, { status: 500 })
  }
}

export async function PUT(
  request: Request,
  context: { params: Promise<{ doctorId: string }> },
) {
  const doctorId = Number((await context.params).doctorId)
  if (!Number.isInteger(doctorId) || doctorId < 1) return NextResponse.json({ error: 'Invalid doctor ID' }, { status: 400 })
  let body: Record<string, unknown>
  try { body = await request.json() } catch { return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 }) }
  const day = String(body.availableDay ?? body.available_day ?? '')
  const start = String(body.startHour ?? body.start_hour ?? '')
  const end = String(body.endHour ?? body.end_hour ?? '')
  const type = String(body.availabilityType ?? body.availability_type ?? '')
  if (!day || !start || !end || !type) return NextResponse.json({ error: 'Availability fields are required' }, { status: 400 })
  try {
    await sql`
      SELECT save_doctor_availability(
        ${doctorId},
        ${day}::DATE,
        ${start}::TIME,
        ${end}::TIME,
        ${type}::VARCHAR
      )
    `.execute(db)
    return NextResponse.json({ doctor_id: doctorId, updated: true })
  } catch (error) {
    console.error('Failed to save doctor availability', error)
    return NextResponse.json({ error: 'Unable to save doctor availability' }, { status: 400 })
  }
}
