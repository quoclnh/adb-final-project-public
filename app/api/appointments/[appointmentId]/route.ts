import { NextResponse } from 'next/server'
import { sql } from 'kysely'
import { db } from '@/lib/db'

function parseId(value: string) {
  const id = Number(value)
  return Number.isInteger(id) && id > 0 ? id : null
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ appointmentId: string }> },
) {
  const { appointmentId: raw } = await context.params
  const appointmentId = parseId(raw)
  if (appointmentId === null) {
    return NextResponse.json({ error: 'Invalid appointment ID' }, { status: 400 })
  }

  let body: Record<string, unknown>
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const doctorId = Number(body.doctorId ?? body.doctor_id)
  const start = String(body.start ?? body.scheduled_start ?? '')
  const end = String(body.end ?? body.scheduled_end ?? '')
  const priority = Number(body.priority)
  const patrolCarId = body.patrolCarId ?? body.patrol_car_id

  if (!Number.isInteger(doctorId) || !start || !end || !Number.isInteger(priority)) {
    return NextResponse.json({ error: 'Doctor, start, end, and priority are required' }, { status: 400 })
  }

  try {
    await sql`
      SELECT update_appointment(
        ${appointmentId},
        ${doctorId},
        ${start}::TIMESTAMP,
        ${end}::TIMESTAMP,
        ${priority},
        ${patrolCarId == null ? null : Number(patrolCarId)}::INT
      )
    `.execute(db)
    return NextResponse.json({ appointment_id: appointmentId, updated: true })
  } catch (error) {
    console.error('Failed to update appointment', error)
    return NextResponse.json({ error: 'Unable to update appointment' }, { status: 400 })
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ appointmentId: string }> },
) {
  const { appointmentId: raw } = await context.params
  const appointmentId = parseId(raw)
  if (appointmentId === null) {
    return NextResponse.json({ error: 'Invalid appointment ID' }, { status: 400 })
  }

  try {
    await sql`SELECT cancel_appointment(${appointmentId})`.execute(db)
    return NextResponse.json({ appointment_id: appointmentId, cancelled: true })
  } catch (error) {
    console.error('Failed to cancel appointment', error)
    return NextResponse.json({ error: 'Unable to cancel appointment' }, { status: 400 })
  }
}
