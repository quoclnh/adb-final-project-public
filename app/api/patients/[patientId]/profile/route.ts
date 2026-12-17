import { NextResponse } from 'next/server'
import { sql } from 'kysely'
import { db } from '@/lib/db'

interface PatientProfileRow {
  patient_id: number
  full_name: string
  identity_number: string
  date_of_birth: string
  contact_phone: string | null
  contact_email: string | null
  emergency_contact_name: string | null
  emergency_contact_phone: string | null
  current_address: string | null
  longitude: number | null
  latitude: number | null
}

async function getPatientProfile(patientId: number) {
  return sql<PatientProfileRow>`
    SELECT
      patient_id,
      full_name,
      identity_number,
      to_char(date_of_birth, 'YYYY-MM-DD') AS date_of_birth,
      contact_phone,
      contact_email,
      emergency_contact_name,
      emergency_contact_phone,
      current_address,
      ST_X(current_location)::FLOAT8 AS longitude,
      ST_Y(current_location)::FLOAT8 AS latitude
    FROM get_patient_profile(${patientId})
  `.execute(db)
}

function parsePatientId(value: string) {
  const patientId = Number(value)
  return Number.isInteger(patientId) && patientId > 0 ? patientId : null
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
    const result = await getPatientProfile(patientId)
    if (!result.rows[0]) {
      return NextResponse.json({ error: 'Patient not found' }, { status: 404 })
    }

    return NextResponse.json(result.rows[0])
  } catch (error) {
    console.error('Failed to load patient profile', error)
    return NextResponse.json(
      { error: 'Unable to load patient profile' },
      { status: 500 },
    )
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ patientId: string }> },
) {
  const { patientId: rawPatientId } = await context.params
  const patientId = parsePatientId(rawPatientId)

  if (patientId === null) {
    return NextResponse.json({ error: 'Invalid patient ID' }, { status: 400 })
  }

  let body: Record<string, unknown>
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const contactPhone = typeof body.contact_phone === 'string' ? body.contact_phone.trim() : ''
  const contactEmail = typeof body.contact_email === 'string' ? body.contact_email.trim() : ''
  const currentAddress = typeof body.current_address === 'string' ? body.current_address.trim() : ''
  const longitude = body.longitude === '' || body.longitude == null ? null : Number(body.longitude)
  const latitude = body.latitude === '' || body.latitude == null ? null : Number(body.latitude)

  if (Boolean(contactEmail) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)) {
    return NextResponse.json({ error: 'Enter a valid contact email' }, { status: 400 })
  }
  if ((longitude === null) !== (latitude === null)) {
    return NextResponse.json(
      { error: 'Enter both coordinates, or leave both empty' },
      { status: 400 },
    )
  }
  if (
    (longitude !== null && (!Number.isFinite(longitude) || longitude < -180 || longitude > 180)) ||
    (latitude !== null && (!Number.isFinite(latitude) || latitude < -90 || latitude > 90))
  ) {
    return NextResponse.json({ error: 'Coordinates are out of range' }, { status: 400 })
  }

  try {
    await sql`
      SELECT update_patient_profile(
        ${patientId},
        ${contactPhone || null}::VARCHAR,
        ${contactEmail || null}::VARCHAR,
        ${currentAddress || null}::TEXT,
        CASE
          WHEN ${longitude}::FLOAT8 IS NULL OR ${latitude}::FLOAT8 IS NULL THEN NULL
          ELSE ST_SetSRID(ST_MakePoint(${longitude}::FLOAT8, ${latitude}::FLOAT8), 4326)
        END
      )
    `.execute(db)

    const result = await getPatientProfile(patientId)
    if (!result.rows[0]) {
      return NextResponse.json({ error: 'Patient not found' }, { status: 404 })
    }

    return NextResponse.json(result.rows[0])
  } catch (error) {
    console.error('Failed to update patient profile', error)
    return NextResponse.json(
      { error: 'Unable to update patient profile' },
      { status: 500 },
    )
  }
}
