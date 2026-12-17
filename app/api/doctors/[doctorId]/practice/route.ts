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
    const result = await sql`
      SELECT
        doctor_id,
        doctor_name,
        specialty,
        clinic_id,
        clinic_address,
        ST_X(clinic_location)::FLOAT8 AS clinic_longitude,
        ST_Y(clinic_location)::FLOAT8 AS clinic_latitude,
        area_id,
        ST_AsGeoJSON(geographical_area) AS geographical_area
      FROM get_doctor_practice(${doctorId})
    `.execute(db)
    return NextResponse.json(result.rows)
  } catch (error) {
    console.error('Failed to load doctor practice', error)
    return NextResponse.json({ error: 'Unable to load doctor practice' }, { status: 500 })
  }
}
