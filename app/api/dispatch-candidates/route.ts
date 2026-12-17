import { NextResponse } from 'next/server'
import { sql } from 'kysely'
import { db } from '@/lib/db'

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const day = searchParams.get('day')
  const areaId = Number(searchParams.get('areaId'))
  const patrolCarId = Number(searchParams.get('patrolCarId'))
  if (!day || !Number.isInteger(areaId) || !Number.isInteger(patrolCarId)) {
    return NextResponse.json({ error: 'day, areaId, and patrolCarId are required' }, { status: 400 })
  }
  try {
    const result = await sql`
      SELECT
        appointment_id,
        patient_id,
        patient_name,
        ST_X(current_location)::FLOAT8 AS longitude,
        ST_Y(current_location)::FLOAT8 AS latitude,
        doctor_id,
        doctor_name,
        to_char(scheduled_start, 'YYYY-MM-DD HH24:MI:SS') AS scheduled_start,
        to_char(scheduled_end, 'YYYY-MM-DD HH24:MI:SS') AS scheduled_end,
        priority,
        patrol_car_id
      FROM get_dispatch_candidates(${day}::DATE, ${areaId}, ${patrolCarId})
    `.execute(db)
    return NextResponse.json(result.rows)
  } catch (error) {
    console.error('Failed to load dispatch candidates', error)
    return NextResponse.json({ error: 'Unable to load dispatch candidates' }, { status: 500 })
  }
}
