import { sql } from 'kysely'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

type Replacement = { appointmentId: number; replacementId: number }

function validId(value: unknown): number {
  const id = Number(value)
  if (!Number.isSafeInteger(id) || id < 1 || id > 2147483647) throw new TypeError('A valid resource ID is required.')
  return id
}

function validDay(value: unknown): string {
  const day = String(value || '')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new TypeError('Choose a valid calendar date.')
  const [year, month, date] = day.split('-').map(Number)
  const parsed = new Date(Date.UTC(year, month - 1, date))
  if (parsed.getUTCFullYear() !== year || parsed.getUTCMonth() !== month - 1 || parsed.getUTCDate() !== date) {
    throw new TypeError('Choose a valid calendar date.')
  }
  return day
}

function errorResponse(error: unknown) {
  const err = error as { code?: string; message?: string }
  if (error instanceof TypeError || err.code?.startsWith('22')) {
    return NextResponse.json({ error: err.message || 'Check the submitted values.' }, { status: 400 })
  }
  if (err.code === 'P0001' || err.code?.startsWith('23') || err.code === '23P01') {
    return NextResponse.json({ error: err.message || 'A replacement conflicts with an existing appointment.' }, { status: 409 })
  }
  console.error('Manager resource availability request failed', { code: err.code, message: err.message })
  return NextResponse.json({ error: 'Unable to load or update resource availability. Check the server logs.' }, { status: 503 })
}

async function loadDoctorDay(day: string, doctorId: number | null) {
  const resources = await sql<{
    doctor_id: number; doctor_name: string; clinic_address: string | null;
    availability_hours: string; availability_session_count: number; active_appointment_count: number
  }>`
    SELECT d.doctor_id, d.full_name AS doctor_name, c.clinic_address,
           string_agg(
             DISTINCT to_char(da.start_hour, 'HH24:MI') || '–' || to_char(da.end_hour, 'HH24:MI'),
             ', ' ORDER BY to_char(da.start_hour, 'HH24:MI') || '–' || to_char(da.end_hour, 'HH24:MI')
           ) AS availability_hours,
           count(DISTINCT da.start_hour)::integer AS availability_session_count,
           count(DISTINCT a.appointment_id)::integer AS active_appointment_count
    FROM public.doctor_availability da
    JOIN public.doctor d ON d.doctor_id = da.doctor_id
    LEFT JOIN public.clinic c ON c.clinic_id = d.clinic_id
    LEFT JOIN public.appointment a
      ON a.doctor_id = d.doctor_id
     AND a.scheduled_start::date = da.available_day
     AND a.status NOT IN ('cancelled', 'completed')
    WHERE da.available_day = ${day}::date
    GROUP BY d.doctor_id, d.full_name, c.clinic_address
    ORDER BY d.full_name, d.doctor_id
  `.execute(db)

  if (doctorId === null) return { resources: resources.rows, appointments: [] }
  const appointments = await sql<{
    appointment_id: number; patient_id: number; patient_name: string;
    scheduled_start: string; scheduled_end: string; appointment_type: string;
    pickup_address: string | null
  }>`
    SELECT a.appointment_id, p.patient_id, p.full_name AS patient_name,
           to_char(a.scheduled_start, 'YYYY-MM-DD"T"HH24:MI:SS') AS scheduled_start,
           to_char(a.scheduled_end, 'YYYY-MM-DD"T"HH24:MI:SS') AS scheduled_end,
           a.appointment_type, COALESCE(a.pickup_address, p.current_address) AS pickup_address
    FROM public.appointment a
    JOIN public.patient p ON p.patient_id = a.patient_id
    WHERE a.doctor_id = ${doctorId}::integer
      AND a.scheduled_start::date = ${day}::date
      AND a.status NOT IN ('cancelled', 'completed')
    ORDER BY a.scheduled_start, a.appointment_id
  `.execute(db)
  const withCandidates = await Promise.all(appointments.rows.map(async appointment => {
    const candidates = await sql<{
      doctor_id: number; doctor_name: string; clinic_id: number;
      clinic_address: string | null; area_id: number
    }>`
      SELECT candidate.candidate_doctor_id AS doctor_id,
             candidate.candidate_doctor_name AS doctor_name,
             candidate.clinic_id, clinic.clinic_address, candidate.area_id
      FROM public.find_alternative_doctors(${appointment.appointment_id}::integer) candidate
      LEFT JOIN public.clinic clinic ON clinic.clinic_id = candidate.clinic_id
      ORDER BY candidate.candidate_doctor_id
    `.execute(db)
    return { ...appointment, candidates: candidates.rows }
  }))
  return { resources: resources.rows, appointments: withCandidates }
}

async function loadCarDay(day: string, carId: number | null) {
  const resources = await sql<{
    patrol_car_id: number; current_location_geojson: string | null;
    covered_areas: string; coverage_hours: string; active_appointment_count: number;
    crew_names: string
  }>`
    SELECT pc.patrol_car_id,
           ST_AsGeoJSON(pc.current_location) AS current_location_geojson,
           string_agg(DISTINCT ar.area_id::text, ', ' ORDER BY ar.area_id::text) AS covered_areas,
           string_agg(
             DISTINCT to_char(cv.start_hour, 'HH24:MI') || '–' || to_char(cv.end_hour, 'HH24:MI'),
             ', ' ORDER BY to_char(cv.start_hour, 'HH24:MI') || '–' || to_char(cv.end_hour, 'HH24:MI')
           ) AS coverage_hours,
           count(DISTINCT a.appointment_id)::integer AS active_appointment_count,
           COALESCE(string_agg(DISTINCT cm.full_name, ', ' ORDER BY cm.full_name), 'No crew listed') AS crew_names
    FROM public.operating_schedule os
    JOIN public.patrol_car pc ON pc.patrol_car_id = os.patrol_car_id
    LEFT JOIN public.covers cv
      ON cv.patrol_car_id = os.patrol_car_id AND cv.operation_day = os.operation_day
    LEFT JOIN public.area ar ON ar.area_id = cv.area_id
    LEFT JOIN public.crew_member cm ON cm.patrol_car_id = pc.patrol_car_id
    LEFT JOIN public.appointment a
      ON a.patrol_car_id = pc.patrol_car_id
     AND a.scheduled_start::date = os.operation_day
     AND a.status NOT IN ('cancelled', 'completed')
    WHERE os.operation_day = ${day}::date
    GROUP BY pc.patrol_car_id, pc.current_location
    ORDER BY pc.patrol_car_id
  `.execute(db)

  if (carId === null) return { resources: resources.rows, appointments: [] }
  const appointments = await sql<{
    appointment_id: number; patient_id: number; patient_name: string;
    scheduled_start: string; scheduled_end: string; appointment_type: string;
    pickup_address: string | null
  }>`
    SELECT a.appointment_id, p.patient_id, p.full_name AS patient_name,
           to_char(a.scheduled_start, 'YYYY-MM-DD"T"HH24:MI:SS') AS scheduled_start,
           to_char(a.scheduled_end, 'YYYY-MM-DD"T"HH24:MI:SS') AS scheduled_end,
           a.appointment_type, COALESCE(a.pickup_address, p.current_address) AS pickup_address
    FROM public.appointment a
    JOIN public.patient p ON p.patient_id = a.patient_id
    WHERE a.patrol_car_id = ${carId}::integer
      AND a.scheduled_start::date = ${day}::date
      AND a.status NOT IN ('cancelled', 'completed')
    ORDER BY a.scheduled_start, a.appointment_id
  `.execute(db)
  const withCandidates = await Promise.all(appointments.rows.map(async appointment => {
    const candidates = await sql<{
      patrol_car_id: number; crew_member_id: number; crew_member_name: string;
      area_id: number; distance_to_patient_m: number
    }>`
      SELECT alternative_car_id AS patrol_car_id, crew_member_id,
             crew_member_name, area_id, distance_to_patient_m
      FROM public.find_alternative_patrol_cars(${appointment.appointment_id}::integer)
      ORDER BY distance_to_patient_m, alternative_car_id
    `.execute(db)
    return { ...appointment, candidates: candidates.rows }
  }))
  return { resources: resources.rows, appointments: withCandidates }
}

export async function GET(request: NextRequest) {
  try {
    const query = request.nextUrl.searchParams
    if (query.get('role') !== 'Manager') return NextResponse.json({ error: 'Manager access is required.' }, { status: 403 })
    const type = query.get('type')
    if (type !== 'doctor' && type !== 'car') return NextResponse.json({ error: 'Choose doctor or car availability.' }, { status: 400 })
    const day = validDay(query.get('day'))
    const resourceId = query.has('resourceId') ? validId(query.get('resourceId')) : null
    const result = type === 'doctor'
      ? await loadDoctorDay(day, resourceId)
      : await loadCarDay(day, resourceId)
    return NextResponse.json({ day, ...result })
  } catch (error) {
    return errorResponse(error)
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json() as Record<string, unknown>
    if (body.role !== 'Manager') return NextResponse.json({ error: 'Manager access is required.' }, { status: 403 })
    const type = body.type
    if (type !== 'doctor' && type !== 'car') throw new TypeError('Choose doctor or car availability.')
    const day = validDay(body.day)
    const resourceId = validId(body.resourceId)
    if (!Array.isArray(body.replacements)) throw new TypeError('Replacement assignments must be an array.')
    const replacements = (body.replacements as unknown[]).map(value => {
      if (!value || typeof value !== 'object') throw new TypeError('Invalid replacement assignment.')
      const row = value as Record<string, unknown>
      return { appointmentId: validId(row.appointmentId), replacementId: validId(row.replacementId) }
    }) as Replacement[]
    if (new Set(replacements.map(row => row.appointmentId)).size !== replacements.length) {
      throw new TypeError('An appointment can only have one replacement.')
    }

    const result = await db.transaction().execute(async transaction => {
      const affected = type === 'doctor'
        ? await sql<{ appointment_id: number }>`
            SELECT appointment_id FROM public.appointment
            WHERE doctor_id = ${resourceId}::integer
              AND scheduled_start::date = ${day}::date
              AND status NOT IN ('cancelled', 'completed')
            ORDER BY scheduled_start, appointment_id FOR UPDATE
          `.execute(transaction)
        : await sql<{ appointment_id: number }>`
            SELECT appointment_id FROM public.appointment
            WHERE patrol_car_id = ${resourceId}::integer
              AND scheduled_start::date = ${day}::date
              AND status NOT IN ('cancelled', 'completed')
            ORDER BY scheduled_start, appointment_id FOR UPDATE
          `.execute(transaction)
      const affectedIds = affected.rows.map(row => row.appointment_id).sort((a, b) => a - b)
      const submittedIds = replacements.map(row => row.appointmentId).sort((a, b) => a - b)
      if (affectedIds.length !== submittedIds.length || affectedIds.some((id, index) => id !== submittedIds[index])) {
        throw new TypeError('The affected appointments changed. Refresh the list and assign a replacement to every appointment.')
      }

      for (const replacement of replacements) {
        if (type === 'doctor') {
          await sql`SELECT public.reassign_appointment(
            ${replacement.appointmentId}::integer, ${replacement.replacementId}::integer, NULL::integer
          )`.execute(transaction)
        } else {
          await sql`SELECT public.reassign_appointment(
            ${replacement.appointmentId}::integer, NULL::integer, ${replacement.replacementId}::integer
          )`.execute(transaction)
        }
      }

      if (type === 'doctor') {
        await sql`DELETE FROM public.doctor_availability
          WHERE doctor_id = ${resourceId}::integer AND available_day = ${day}::date
        `.execute(transaction)
      } else {
        const deleted = await sql<{ patrol_car_id: number }>`
          DELETE FROM public.operating_schedule
          WHERE patrol_car_id = ${resourceId}::integer AND operation_day = ${day}::date
          RETURNING patrol_car_id
        `.execute(transaction)
        if (!deleted.rows.length) throw new TypeError('No operating schedule was found for this car and date.')
      }
      return { reassigned: replacements.length }
    })
    return NextResponse.json({ ok: true, ...result })
  } catch (error) {
    return errorResponse(error)
  }
}
