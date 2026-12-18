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

  if (
    Object.keys(body).length === 2 &&
    'doctorId' in body &&
    'patrolCarId' in body
  ) {
    const doctorId = Number(body.doctorId)
    const patrolCarId = body.patrolCarId == null ? null : Number(body.patrolCarId)
    if (
      !Number.isSafeInteger(doctorId) ||
      doctorId < 1 ||
      (patrolCarId !== null && (!Number.isSafeInteger(patrolCarId) || patrolCarId < 1))
    ) {
      return NextResponse.json({ error: 'A valid doctor and patrol car are required' }, { status: 400 })
    }

    try {
      const updated = await db.transaction().execute(async transaction => {
        const current = await sql<{
          appointment_type: string;
          doctor_id: number | null;
          patrol_car_id: number | null;
        }>`
          SELECT appointment_type, doctor_id, patrol_car_id
          FROM appointment
          WHERE appointment_id = ${appointmentId}
            AND status IS DISTINCT FROM 'cancelled'
            AND status IS DISTINCT FROM 'completed'
          FOR UPDATE
        `.execute(transaction)
        if (!current.rows.length) {
          return { error: 'Appointment not found or inactive' as const }
        }
        if (current.rows[0].appointment_type === 'Clinic pickup' && patrolCarId === null) {
          return { error: 'Clinic pickup appointments require a patrol car' as const }
        }

        const assignment = await sql`
          UPDATE appointment a
          SET doctor_id = ${doctorId},
              patrol_car_id = ${patrolCarId}
          WHERE a.appointment_id = ${appointmentId}
            AND EXISTS (
              SELECT 1 FROM doctor d
              WHERE d.doctor_id = ${doctorId}
                AND (d.is_available OR d.doctor_id = ${current.rows[0].doctor_id})
            )
            AND (
              ${patrolCarId}::int IS NULL
              OR ${patrolCarId}::int = ${current.rows[0].patrol_car_id}::int
              OR EXISTS (
                SELECT 1 FROM patrol_car pc
                WHERE pc.patrol_car_id = ${patrolCarId} AND pc.is_available
              )
            )
          RETURNING a.appointment_id
        `.execute(transaction)
        if (!assignment.rows.length) {
          return { error: 'The selected doctor or patrol car is unavailable' as const }
        }

        const statusUpdate = await sql<{ appointment_id: number; status: string }>`
          UPDATE appointment
          SET status = 'scheduled'
          WHERE appointment_id = ${appointmentId}
            AND doctor_id IS NOT NULL
            AND (appointment_type <> 'Clinic pickup' OR patrol_car_id IS NOT NULL)
          RETURNING appointment_id, status
        `.execute(transaction)
        if (statusUpdate.rows[0]?.status !== 'scheduled') {
          throw new Error(`Appointment ${appointmentId} assignment did not persist scheduled status`)
        }

        return { appointment: statusUpdate.rows[0] }
      })
      if ('error' in updated) {
        const status = updated.error.includes('not found') ? 404 : 400
        return NextResponse.json({ error: updated.error }, { status })
      }
      return NextResponse.json({
        appointment_id: updated.appointment.appointment_id,
        status: updated.appointment.status,
        updated: true,
      })
    } catch (error) {
      const code = (error as { code?: string }).code
      if (code === '23P01') {
        return NextResponse.json({ error: 'The doctor, patient or patrol car is already booked at that time' }, { status: 409 })
      }
      console.error('Failed to assign appointment', error)
      return NextResponse.json({ error: 'Unable to assign appointment' }, { status: 500 })
    }
  }

  if (
    Object.keys(body).length === 3 &&
    'date' in body &&
    'time' in body &&
    'doctorId' in body
  ) {
    const doctorId = Number(body.doctorId)
    const date = String(body.date)
    const time = String(body.time)
    if (
      !Number.isSafeInteger(doctorId) ||
      doctorId < 1 ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      Number.isNaN(Date.parse(`${date}T00:00:00Z`)) ||
      new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date ||
      !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)
    ) {
      return NextResponse.json({ error: 'A valid date, time and doctor are required' }, { status: 400 })
    }

    try {
      const result = await sql`
        UPDATE appointment
        SET doctor_id = ${doctorId},
            scheduled_start = ${date}::date + ${time}::time,
            scheduled_end = (${date}::date + ${time}::time)
              + (scheduled_end - scheduled_start)
        WHERE appointment_id = ${appointmentId}
          AND status IS DISTINCT FROM 'cancelled'
        RETURNING appointment_id
      `.execute(db)
      if (!result.rows.length) {
        return NextResponse.json({ error: 'Appointment not found or cancelled' }, { status: 404 })
      }
      return NextResponse.json({ appointment_id: appointmentId, updated: true })
    } catch (error) {
      const code = (error as { code?: string }).code
      if (code === '23P01') {
        return NextResponse.json({ error: 'The doctor or patient is already booked at that time' }, { status: 409 })
      }
      console.error('Failed to reschedule appointment', error)
      return NextResponse.json({ error: 'Unable to update appointment' }, { status: 500 })
    }
  }

  if (Object.keys(body).length === 1 && 'priority' in body) {
    const priority = Number(body.priority)
    if (!Number.isInteger(priority) || priority < 1 || priority > 5) {
      return NextResponse.json({ error: 'Priority must be between 1 and 5' }, { status: 400 })
    }

    try {
      const result = await sql`
        UPDATE appointment
        SET priority = ${priority}
        WHERE appointment_id = ${appointmentId}
          AND status IS DISTINCT FROM 'cancelled'
        RETURNING appointment_id
      `.execute(db)
      if (!result.rows.length) {
        return NextResponse.json({ error: 'Appointment not found or cancelled' }, { status: 404 })
      }
      return NextResponse.json({ appointment_id: appointmentId, priority, updated: true })
    } catch (error) {
      console.error('Failed to update appointment priority', error)
      return NextResponse.json({ error: 'Unable to update appointment priority' }, { status: 500 })
    }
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
