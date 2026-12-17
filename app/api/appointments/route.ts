import { NextResponse } from 'next/server'
import { sql } from 'kysely'
import { db } from '@/lib/db'

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const start = searchParams.get('start') || null
  const end = searchParams.get('end') || null
  const patientId = searchParams.get('patientId')
  const doctorId = searchParams.get('doctorId')
  const patrolCarId = searchParams.get('patrolCarId')
  const areaId = searchParams.get('areaId')
  const status = searchParams.get('status') || null

  try {
    const result = await sql`
      SELECT * FROM get_appointments(
        ${start}::TIMESTAMP,
        ${end}::TIMESTAMP,
        ${patientId ? Number(patientId) : null}::INT,
        ${doctorId ? Number(doctorId) : null}::INT,
        ${patrolCarId ? Number(patrolCarId) : null}::INT,
        ${areaId ? Number(areaId) : null}::INT,
        ${status}::VARCHAR
      )
    `.execute(db)
    return NextResponse.json(result.rows)
  } catch (error) {
    console.error('Failed to load appointments', error)
    return NextResponse.json({ error: 'Unable to load appointments' }, { status: 500 })
  }
}

export async function POST(request: Request) {
  let body: Record<string, unknown>
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const patientId = Number(body.patientId ?? body.patient_id)
  const doctorId = Number(body.doctorId ?? body.doctor_id)
  const start = String(body.start ?? body.scheduled_start ?? '')
  const end = String(body.end ?? body.scheduled_end ?? '')
  const priority = body.priority == null ? 1 : Number(body.priority)
  const patrolCarId = body.patrolCarId ?? body.patrol_car_id

  if (!Number.isInteger(patientId) || !Number.isInteger(doctorId) || !start || !end) {
    return NextResponse.json({ error: 'Patient, doctor, start, and end are required' }, { status: 400 })
  }

  try {
    const result = await sql<{ create_appointment: number }>`
      SELECT create_appointment(
        ${patientId},
        ${doctorId},
        ${start}::TIMESTAMP,
        ${end}::TIMESTAMP,
        ${priority},
        ${patrolCarId == null ? null : Number(patrolCarId)}::INT
      )
    `.execute(db)
    return NextResponse.json({ appointment_id: result.rows[0]?.create_appointment }, { status: 201 })
  } catch (error) {
    console.error('Failed to create appointment', error)
    return NextResponse.json({ error: 'Unable to create appointment' }, { status: 400 })
  }
}
