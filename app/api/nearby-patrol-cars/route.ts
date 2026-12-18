import { NextResponse } from 'next/server'
import { sql } from 'kysely'
import { db } from '@/lib/db'

export async function GET(request: Request) {
  const rawPatientIds = new URL(request.url).searchParams.get('patientIds')
  const patientIds = rawPatientIds?.split(',').map(value => Number(value))

  if (
    !patientIds?.length ||
    patientIds.length > 50 ||
    patientIds.some(id => !Number.isSafeInteger(id) || id < 1)
  ) {
    return NextResponse.json({ error: 'Invalid patient IDs' }, { status: 400 })
  }

  try {
    const result = await sql<{
      patient_id: number
      patrol_car_id: number
      distance_km: number | null
    }>`
      SELECT
        p.patient_id,
        pc.patrol_car_id,
        CASE
          WHEN p.current_location IS NOT NULL AND pc.current_location IS NOT NULL
          THEN ROUND(
            (ST_Distance(p.current_location::geography, pc.current_location::geography) / 1000)::numeric,
            1
          )::float8
          ELSE NULL
        END AS distance_km
      FROM patient p
      CROSS JOIN patrol_car pc
      WHERE p.patient_id = ANY(${patientIds}::int[])
        AND pc.is_available = TRUE
      ORDER BY p.patient_id, distance_km ASC NULLS LAST, pc.patrol_car_id
    `.execute(db)

    return NextResponse.json(result.rows)
  } catch (error) {
    console.error('Failed to load nearby patrol cars', error)
    return NextResponse.json(
      { error: 'Unable to load nearby patrol cars' },
      { status: 500 },
    )
  }
}
