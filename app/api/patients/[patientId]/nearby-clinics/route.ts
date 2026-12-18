import { NextResponse } from 'next/server'
import { sql } from 'kysely'
import { db } from '@/lib/db'

function parsePatientId(value: string) {
  const patientId = Number(value)
  return Number.isSafeInteger(patientId) && patientId > 0 ? patientId : null
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ patientId: string }> },
) {
  const { patientId: rawPatientId } = await context.params
  const patientId = parsePatientId(rawPatientId)
  if (patientId === null) {
    return NextResponse.json({ error: 'Invalid patient ID' }, { status: 400 })
  }

  try {
    const patient = await sql<{ current_location: unknown }>`
      SELECT current_location
      FROM patient
      WHERE patient_id = ${patientId}
    `.execute(db)
    if (!patient.rows.length) {
      return NextResponse.json({ error: 'Patient not found' }, { status: 404 })
    }
    if (patient.rows[0].current_location == null) {
      return NextResponse.json(
        { error: 'Save a current location before searching for nearby clinics.' },
        { status: 400 },
      )
    }

    const result = await sql<{
      clinic_id: number
      clinic_name: string | null
      clinic_address: string
      latitude: number
      longitude: number
      distance_m: number
    }>`
      SELECT
        c.clinic_id,
        c.clinic_name,
        c.clinic_address,
        ST_Y(c.clinic_location)::float8 AS latitude,
        ST_X(c.clinic_location)::float8 AS longitude,
        ROUND(ST_Distance(
          p.current_location::geography,
          c.clinic_location::geography
        ))::float8 AS distance_m
      FROM patient p
      CROSS JOIN clinic c
      WHERE p.patient_id = ${patientId}
        AND p.current_location IS NOT NULL
        AND c.clinic_location IS NOT NULL
      ORDER BY p.current_location::geography <-> c.clinic_location::geography,
               c.clinic_id
      LIMIT 5
    `.execute(db)

    return NextResponse.json(result.rows)
  } catch (error) {
    console.error('Failed to find nearby clinics', error)
    return NextResponse.json(
      { error: 'Unable to find nearby clinics' },
      { status: 500 },
    )
  }
}
