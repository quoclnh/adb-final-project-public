import { NextResponse } from 'next/server'
import { sql } from 'kysely'
import { db } from '@/lib/db'

type BookedClinicRow = {
  clinic_id: number
  clinic_name: string | null
  clinic_address: string
  latitude: number | null
  longitude: number | null
  appointments: Array<{
    appointment_id: number
    scheduled_start: string
    doctor_name: string
    status: string | null
  }>
}

export async function GET(
  request: Request,
  context: { params: Promise<{ patientId: string }> },
) {
  const patientId = Number((await context.params).patientId)
  if (!Number.isSafeInteger(patientId) || patientId < 1) {
    return NextResponse.json({error: 'Invalid patient ID'}, {status: 400})
  }

  const filter = new URL(request.url).searchParams.get('status') || 'upcoming'
  if (!['upcoming', 'completed', 'all'].includes(filter)) {
    return NextResponse.json({error: 'Invalid appointment status filter'}, {status: 400})
  }

  try {
    const result = await sql<BookedClinicRow>`
      WITH filtered_appointments AS (
        SELECT a.appointment_id, a.scheduled_start, a.status,
               d.clinic_id, d.full_name AS doctor_name
        FROM public.appointment a
        JOIN public.doctor d ON d.doctor_id = a.doctor_id
        WHERE a.patient_id = ${patientId}
          AND (
            ${filter}::TEXT = 'all'
            OR (
              ${filter}::TEXT = 'completed'
              AND LOWER(COALESCE(a.status, '')) = 'completed'
            )
            OR (
              ${filter}::TEXT = 'upcoming'
              AND a.scheduled_start >= LOCALTIMESTAMP
              AND LOWER(COALESCE(a.status, '')) = 'scheduled'
            )
          )
      ),
      clinic_appointments AS (
        SELECT clinic_id,
               json_agg(
                 json_build_object(
                   'appointment_id', appointment_id,
                   'scheduled_start', to_char(scheduled_start, 'YYYY-MM-DD"T"HH24:MI:SS'),
                   'doctor_name', doctor_name,
                   'status', status
                 ) ORDER BY scheduled_start, appointment_id
               ) AS appointments
        FROM filtered_appointments
        GROUP BY clinic_id
      )
      SELECT c.clinic_id, c.clinic_name, c.clinic_address,
             ST_Y(c.clinic_location)::FLOAT8 AS latitude,
             ST_X(c.clinic_location)::FLOAT8 AS longitude,
             ca.appointments
      FROM clinic_appointments ca
      JOIN public.clinic c ON c.clinic_id = ca.clinic_id
      ORDER BY c.clinic_name NULLS LAST, c.clinic_id
    `.execute(db)

    return NextResponse.json(result.rows)
  } catch (error) {
    console.error('Failed to load patient booked clinics', error)
    return NextResponse.json({error: 'Unable to load booked clinics'}, {status: 500})
  }
}
