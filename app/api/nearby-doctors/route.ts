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
      doctor_id: number
      full_name: string
      clinic_id: number
      clinic_name: string
      distance_km: number | null
    }>`
      SELECT
        p.patient_id,
        d.doctor_id,
        d.full_name,
        c.clinic_id,
        COALESCE(c.clinic_name, 'Clinic ' || c.clinic_id::text) AS clinic_name,
        CASE
          WHEN p.current_location IS NOT NULL AND c.clinic_location IS NOT NULL
          THEN ROUND(
            (ST_Distance(p.current_location::geography, c.clinic_location::geography) / 1000)::numeric,
            1
          )::float8
          ELSE NULL
        END AS distance_km
      FROM patient p
      JOIN doctor d ON d.is_available = TRUE
      JOIN clinic c ON c.clinic_id = d.clinic_id
      WHERE p.patient_id = ANY(${patientIds}::int[])
      ORDER BY p.patient_id, distance_km ASC NULLS LAST, d.doctor_id
    `.execute(db)

    return NextResponse.json(result.rows)
  } catch (error) {
    console.error('Failed to load nearby doctors', error)
    return NextResponse.json(
      { error: 'Unable to load nearby doctors' },
      { status: 500 },
    )
  }
}
