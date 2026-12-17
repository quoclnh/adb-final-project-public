import { NextResponse } from 'next/server'
import { sql } from 'kysely'
import { db } from '@/lib/db'

interface PatientAppointmentRow {
  appointment_id: number
  scheduled_start: string
  scheduled_end: string
  priority: number
  status: string | null
  doctor_id: number
  doctor_name: string
  specialty: string
  patrol_car_id: number | null
}

export async function GET(
  request: Request,
  context: { params: Promise<{ patientId: string }> },
) {
  const { patientId } = await context.params
  const patientIdNumber = Number(patientId)

  if (!Number.isInteger(patientIdNumber) || patientIdNumber < 1) {
    return NextResponse.json({ error: 'Invalid patient ID' }, { status: 400 })
  }

  const { searchParams } = new URL(request.url)
  const start = searchParams.get('start') || null
  const end = searchParams.get('end') || null
  const status = searchParams.get('status') || null

  try {
    const result = await sql<PatientAppointmentRow>`
      SELECT
        appointment_id,
        to_char(scheduled_start, 'YYYY-MM-DD HH24:MI:SS') AS scheduled_start,
        to_char(scheduled_end, 'YYYY-MM-DD HH24:MI:SS') AS scheduled_end,
        priority,
        status,
        doctor_id,
        doctor_name,
        specialty,
        patrol_car_id
      FROM get_patient_appointments(
        ${patientIdNumber},
        ${start}::TIMESTAMP,
        ${end}::TIMESTAMP,
        ${status}::VARCHAR
      )
    `.execute(db)

    return NextResponse.json(result.rows)
  } catch (error) {
    console.error('Failed to load patient appointments', error)
    return NextResponse.json(
      { error: 'Unable to load patient appointments' },
      { status: 500 },
    )
  }
}
