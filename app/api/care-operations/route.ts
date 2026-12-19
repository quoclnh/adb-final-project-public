import { createHash, randomUUID } from 'node:crypto'
import { sql } from 'kysely'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { EvidenceStorageError, removeEvidence, storeEvidence } from '@/lib/evidence-storage'
import {
  MAX_EVIDENCE_FILE_SIZE_MB,
  MAX_EVIDENCE_FILE_SIZE_BYTES,
  MAX_EVIDENCE_FILES,
  MAX_EVIDENCE_TOTAL_SIZE_BYTES,
  MAX_EVIDENCE_TOTAL_SIZE_MB,
} from '@/lib/evidence-limits'

type DemoRole = 'Patient' | 'Doctor' | 'Manager'
type Body = Record<string, unknown>

const evidenceMimeTypes = {
  'image/jpeg': { evidenceType: 'image', extension: 'jpg' },
  'image/png': { evidenceType: 'image', extension: 'png' },
  'image/gif': { evidenceType: 'image', extension: 'gif' },
  'image/webp': { evidenceType: 'image', extension: 'webp' },
  'video/mp4': { evidenceType: 'video', extension: 'mp4' },
  'video/quicktime': { evidenceType: 'video', extension: 'mov' },
  'video/webm': { evidenceType: 'video', extension: 'webm' },
} as const

type PreparedEvidence = {
  evidenceType: 'image' | 'video'
  filename: string
  bytes: Buffer
  contentType: string
  fileHash: string
}

function hasExpectedFileSignature(mimeType: string, bytes: Buffer) {
  switch (mimeType) {
    case 'image/jpeg':
      return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
    case 'image/png':
      return bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    case 'image/gif':
      return bytes.subarray(0, 6).toString('ascii') === 'GIF87a'
        || bytes.subarray(0, 6).toString('ascii') === 'GIF89a'
    case 'image/webp':
      return bytes.subarray(0, 4).toString('ascii') === 'RIFF'
        && bytes.subarray(8, 12).toString('ascii') === 'WEBP'
    case 'video/mp4':
    case 'video/quicktime':
      return bytes.length >= 12 && bytes.subarray(4, 8).toString('ascii') === 'ftyp'
    case 'video/webm':
      return bytes.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))
    default:
      return false
  }
}

async function prepareEvidence(files: File[]): Promise<PreparedEvidence[]> {
  if (files.length > MAX_EVIDENCE_FILES) {
    throw new TypeError(`You can upload at most ${MAX_EVIDENCE_FILES} evidence files.`)
  }
  const totalSize = files.reduce((total, file) => total + file.size, 0)
  if (totalSize > MAX_EVIDENCE_TOTAL_SIZE_BYTES) {
    throw new TypeError(`Evidence files must total ${MAX_EVIDENCE_TOTAL_SIZE_MB} MB or less.`)
  }

  const prepared: PreparedEvidence[] = []
  for (const file of files) {
    const format = evidenceMimeTypes[file.type as keyof typeof evidenceMimeTypes]
    if (!format) {
      throw new TypeError('Evidence must be a supported image or video file.')
    }
    if (file.size < 1 || file.size > MAX_EVIDENCE_FILE_SIZE_BYTES) {
      throw new TypeError(`Each evidence file must be between 1 byte and ${MAX_EVIDENCE_FILE_SIZE_MB} MB.`)
    }
    const bytes = Buffer.from(await file.arrayBuffer())
    if (!hasExpectedFileSignature(file.type, bytes)) {
      throw new TypeError('An evidence file does not match its declared image or video type.')
    }
    prepared.push({
      evidenceType: format.evidenceType,
      filename: `${randomUUID()}.${format.extension}`,
      bytes,
      contentType: file.type,
      fileHash: createHash('sha256').update(bytes).digest('hex'),
    })
  }
  return prepared
}

// Files of an online consultation request, kept in OCI Object Storage.
// Their names start with request-, so the public /api/evidence route does not serve them.
const REQUEST_FILE_KINDS = ['symptomPicture', 'symptomVideo', 'identityDocument', 'faceImage'] as const
type RequestFileKind = typeof REQUEST_FILE_KINDS[number]
const REQUEST_FILE_DB_KIND: Record<RequestFileKind, string> = {
  symptomPicture: 'symptom_picture',
  symptomVideo: 'symptom_video',
  identityDocument: 'identity_document',
  faceImage: 'face_image',
}
const REQUEST_FILE_LABEL: Record<RequestFileKind, string> = {
  symptomPicture: 'The symptom picture',
  symptomVideo: 'The symptom video',
  identityDocument: 'The document image',
  faceImage: 'The face image',
}
const IDENTITY_DOCUMENT_TYPES = ['NHI', 'Identity Card', 'ARC'] as const
const TELEMEDICINE_CONSENT_VERSION = 'careway-telemedicine-2026-12'

type PreparedRequestFile = PreparedEvidence & { kind: RequestFileKind }

async function prepareRequestFiles(files: Partial<Record<RequestFileKind, File>>): Promise<PreparedRequestFile[]> {
  const entries = Object.entries(files) as [RequestFileKind, File][]
  const totalSize = entries.reduce((total, [, file]) => total + file.size, 0)
  if (totalSize > MAX_EVIDENCE_TOTAL_SIZE_BYTES) {
    throw new TypeError(`Files must total ${MAX_EVIDENCE_TOTAL_SIZE_MB} MB or less.`)
  }
  const prepared: PreparedRequestFile[] = []
  for (const [kind, file] of entries) {
    const format = evidenceMimeTypes[file.type as keyof typeof evidenceMimeTypes]
    const wantsVideo = kind === 'symptomVideo'
    if (!format || (format.evidenceType === 'video') !== wantsVideo) {
      throw new TypeError(`${REQUEST_FILE_LABEL[kind]} must be ${wantsVideo ? 'an MP4, MOV or WebM video' : 'a JPEG, PNG, GIF or WebP image'}.`)
    }
    if (file.size < 1 || file.size > MAX_EVIDENCE_FILE_SIZE_BYTES) {
      throw new TypeError(`${REQUEST_FILE_LABEL[kind]} must be between 1 byte and ${MAX_EVIDENCE_FILE_SIZE_MB} MB.`)
    }
    const bytes = Buffer.from(await file.arrayBuffer())
    if (!hasExpectedFileSignature(file.type, bytes)) {
      throw new TypeError(`${REQUEST_FILE_LABEL[kind]} does not match its declared file type.`)
    }
    prepared.push({
      kind,
      evidenceType: format.evidenceType,
      filename: `request-${randomUUID()}.${format.extension}`,
      bytes,
      contentType: file.type,
      fileHash: createHash('sha256').update(bytes).digest('hex'),
    })
  }
  return prepared
}

async function removeStoredFiles(filenames: string[]) {
  for (const filename of filenames) {
    try {
      await removeEvidence(filename)
    } catch (cleanupError) {
      console.error('Failed to remove an unregistered request file', {
        filename,
        error: cleanupError instanceof Error ? cleanupError.message : 'Unknown cleanup error',
      })
    }
  }
}

function positiveId(value: unknown) {
  const id = Number(value)
  if (!Number.isSafeInteger(id) || id < 1 || id > 2147483647) {
    throw new TypeError('A valid ID is required')
  }
  return id
}

function demoRole(value: unknown): DemoRole {
  if (value === 'Patient' || value === 'Doctor' || value === 'Manager') return value
  throw new TypeError('Choose a supported demo role')
}

function databaseError(error: unknown) {
  const err = error as {
    code?: string
    message?: string
    schema?: string
    table?: string
    column?: string
    constraint?: string
  }
  if (error instanceof EvidenceStorageError) {
    console.error('Careway evidence object storage is unavailable', {
      code: error.code,
      message: error.message,
    })
    return NextResponse.json(
      { error: 'Evidence could not be saved to OCI Object Storage. Check the OCI namespace, bucket, credentials, and permissions.' },
      { status: 503 },
    )
  }
  if (error instanceof TypeError || err.code?.startsWith('22')) {
    return NextResponse.json({ error: err.message || 'Check the submitted values.' }, { status: 400 })
  }
  if (err.code === 'P0001' || err.code?.startsWith('23')) {
    return NextResponse.json(
      { error: err.code === 'P0001' ? err.message : 'This change conflicts with existing data. Refresh and retry.' },
      { status: 409 },
    )
  }
  if (['42883', '42P01', '42703'].includes(err.code || '')) {
    console.error('Careway workflow database setup is incomplete', {
      code: err.code,
      message: err.message,
      schema: err.schema,
      table: err.table,
      column: err.column,
    })
    return NextResponse.json(
      { error: 'The live database is missing a required workflow function, table, or column. Apply migrations 005, 007, and 008, then install the demo relational SQL functions.' },
      { status: 503 },
    )
  }
  console.error('Careway workflow API failed', {
    code: err.code,
    message: err.message,
    schema: err.schema,
    table: err.table,
    column: err.column,
    constraint: err.constraint,
  })
  return NextResponse.json(
    { error: 'Workflow unavailable. Check the server logs for the database or storage error.' },
    { status: 503 },
  )
}

export async function GET(request: NextRequest) {
  try {
    const query = request.nextUrl.searchParams
    const role = demoRole(query.get('role'))
    const actor = role === 'Manager' ? null : positiveId(query.get('actor'))

    if (role === 'Patient') {
      const appointments = await sql<{
        appointment_id: number
        status: string
        priority: number
        requested_start: string
        requested_end: string
        symptoms: string | null
        pickup_address: string | null
        pickup_location_geojson: string | null
        doctor_id: number | null
        doctor_name: string | null
        clinic_id: number | null
        clinic_address: string | null
        patrol_car_id: number | null
        appointment_type: string | null
        cancelled_by_role: string | null
        cancel_reason: string | null
        cancelled_at: string | null
      }>`
        SELECT
          a.appointment_id,
          a.status,
          a.priority,
          a.scheduled_start AS requested_start,
          a.scheduled_end AS requested_end,
          a.request_symptoms AS symptoms,
          a.pickup_address,
          ST_AsGeoJSON(a.pickup_location) AS pickup_location_geojson,
          d.doctor_id,
          d.full_name AS doctor_name,
          c.clinic_id,
          c.clinic_address,
          a.patrol_car_id,
          a.appointment_type,
          ac.cancelled_by_role,
          ac.reason AS cancel_reason,
          to_char(ac.cancelled_at, 'YYYY-MM-DD HH24:MI') AS cancelled_at
        FROM public.appointment a
        LEFT JOIN public.doctor d ON d.doctor_id = a.doctor_id
        LEFT JOIN public.clinic c ON c.clinic_id = d.clinic_id
        LEFT JOIN public.appointment_cancellation ac ON ac.appointment_id = a.appointment_id
        WHERE a.patient_id = ${actor}::integer
        ORDER BY a.scheduled_start DESC, a.appointment_id DESC
      `.execute(db)
      const routes = await sql<{
        appointment_id: number
        route_plan_id: number
        plan_type: string
        plan_status: string
        route_color: string
        leg_order: number
        leg_type: string
        distance_m: number | null
        travel_time: string | null
        path_geojson: string
      }>`
        SELECT rp.appointment_id, rp.route_plan_id, rp.plan_type,
               rp.status AS plan_status,
               CASE rp.plan_type WHEN 'original' THEN 'red' ELSE 'blue' END AS route_color,
               leg.leg_order, leg.leg_type,
               leg.distance_m, leg.travel_time, ST_AsGeoJSON(leg.path) AS path_geojson
        FROM public.appointment_route_plan rp
        JOIN public.appointment a ON a.appointment_id = rp.appointment_id
        JOIN public.appointment_route_plan_leg leg ON leg.route_plan_id = rp.route_plan_id
        WHERE a.patient_id = ${actor}::integer AND rp.status = 'approved'
        ORDER BY rp.approved_at DESC, leg.leg_order
      `.execute(db)
      const routeLegsByAppointment = new Map<number, typeof routes.rows>()
      for (const route of routes.rows) {
        const legs = routeLegsByAppointment.get(route.appointment_id) || []
        legs.push(route)
        routeLegsByAppointment.set(route.appointment_id, legs)
      }
      return NextResponse.json({
        appointments: appointments.rows.map(appointment => ({
          ...appointment,
          route_legs: routeLegsByAppointment.get(appointment.appointment_id) || [],
        })),
      })
    }

    if (role === 'Doctor') {
      if (query.has('page')) {
        const page = Number(query.get('page'))
        const appointmentSearch = query.get('appointmentId')?.trim() ?? ''
        const includePast = query.get('includePast') === '1'
        const includeCompleted = query.get('includeCompleted') === '1'
        const pageSize = 20
        const offset = (page - 1) * pageSize
        if (
          !Number.isSafeInteger(page) ||
          page < 1 ||
          !Number.isSafeInteger(offset) ||
          appointmentSearch.length > 20
        ) {
          return NextResponse.json({ error: 'Invalid appointment page.' }, { status: 400 })
        }

        const result = await sql<{
          total: number
          appointments: Array<Record<string, unknown>> | string
        }>`
          WITH filtered AS (
            SELECT
              a.appointment_id,
              a.scheduled_start,
              a.scheduled_end,
              a.status,
              a.priority,
              p.patient_id,
              p.full_name AS patient_name,
              a.request_symptoms AS symptoms,
              COALESCE(a.pickup_address, p.current_address) AS pickup_address,
              c.clinic_id,
              c.clinic_address,
              a.patrol_car_id,
              a.appointment_type,
              ari.document_type AS identity_document_type,
              ari.documents_verified_at IS NOT NULL AS documents_verified,
              COALESCE((
                SELECT json_agg(json_build_object(
                  'file_no', f.file_no, 'file_kind', f.file_kind, 'content_type', f.content_type
                ) ORDER BY f.file_no)
                FROM public.appointment_request_file f
                WHERE f.appointment_id = a.appointment_id
              ), '[]'::json) AS request_files
            FROM public.appointment a
            JOIN public.patient p ON p.patient_id = a.patient_id
            JOIN public.doctor d ON d.doctor_id = a.doctor_id
            LEFT JOIN public.appointment_request_identity ari ON ari.appointment_id = a.appointment_id
            LEFT JOIN public.clinic c ON c.clinic_id = d.clinic_id
            WHERE a.doctor_id = ${actor}::integer
              AND (
                a.status = 'scheduled'
                OR (${includeCompleted}::boolean AND a.status = 'completed')
              )
              AND (
                ${includePast}::boolean
                OR a.scheduled_start >= (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Taipei')
              )
              AND (
                ${appointmentSearch} = ''
                OR a.appointment_id::text ILIKE '%' || ${appointmentSearch} || '%'
              )
          )
          SELECT
            (SELECT count(*) FROM filtered) AS total,
            COALESCE(
              (
                SELECT json_agg(
                  row_to_json(page_rows)
                  ORDER BY page_rows.scheduled_start, page_rows.appointment_id
                )
                FROM (
                  SELECT *
                  FROM filtered
                  ORDER BY scheduled_start, appointment_id
                  LIMIT ${pageSize} OFFSET ${offset}
                ) page_rows
              ),
              '[]'::json
            ) AS appointments
        `.execute(db)
        const row = result.rows[0]
        const appointments = typeof row.appointments === 'string'
          ? JSON.parse(row.appointments)
          : row.appointments
        const total = Number(row.total)
        return NextResponse.json({
          appointments,
          total,
          page,
          pageSize,
          totalPages: Math.max(1, Math.ceil(total / pageSize)),
        })
      }

      const appointments = await sql`
        SELECT * FROM public.get_doctor_appointments(${actor}::integer)
      `.execute(db)
      return NextResponse.json({ appointments: appointments.rows })
    }

    if (query.get('action') === 'patrol-car-appointments') {
      if (role !== 'Manager') {
        return NextResponse.json({ error: 'Manager access is required.' }, { status: 403 })
      }
      const page = Number(query.get('page') || 1)
      const patrolCarId = query.get('patrolCarId')?.trim() ?? ''
      const fromDate = query.get('fromDate')?.trim() ?? ''
      const toDate = query.get('toDate')?.trim() ?? ''
      const pageSize = 5
      const offset = (page - 1) * pageSize
      const isCalendarDate = (value: string) => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
        const [year, month, day] = value.split('-').map(Number)
        const date = new Date(Date.UTC(year, month - 1, day))
        return date.getUTCFullYear() === year
          && date.getUTCMonth() === month - 1
          && date.getUTCDate() === day
      }
      if (
        !Number.isSafeInteger(page) ||
        page < 1 ||
        !Number.isSafeInteger(offset) ||
        patrolCarId.length > 10 ||
        !/^\d*$/.test(patrolCarId) ||
        (fromDate !== '' && !isCalendarDate(fromDate)) ||
        (toDate !== '' && !isCalendarDate(toDate)) ||
        (fromDate !== '' && toDate !== '' && fromDate > toDate)
      ) {
        return NextResponse.json({ error: 'Provide valid date filters, a page, and patrol car ID search.' }, { status: 400 })
      }

      const result = await sql<{
        total: number
        appointments: Array<Record<string, unknown>> | string
      }>`
        WITH filtered AS (
          SELECT a.appointment_id, a.scheduled_start, a.scheduled_end, a.status,
                 p.full_name AS patient_name, d.full_name AS doctor_name, a.patrol_car_id
          FROM public.appointment AS a
          JOIN public.patient AS p ON p.patient_id = a.patient_id
          LEFT JOIN public.doctor AS d ON d.doctor_id = a.doctor_id
          WHERE a.patrol_car_id IS NOT NULL
            AND a.status NOT IN ('cancelled', 'completed')
            AND (
              ${patrolCarId} = ''
              OR a.patrol_car_id::text LIKE '%' || ${patrolCarId} || '%'
            )
            AND (
              ${fromDate || null}::date IS NULL
              OR a.scheduled_start >= ${fromDate || null}::date
            )
            AND (
              ${toDate || null}::date IS NULL
              OR a.scheduled_start < ${toDate || null}::date + INTERVAL '1 day'
            )
        )
        SELECT
          (SELECT count(*) FROM filtered) AS total,
          COALESCE(
            (
              SELECT json_agg(row_to_json(page_rows) ORDER BY page_rows.scheduled_start, page_rows.appointment_id)
              FROM (
                SELECT appointment_id,
                       to_char(scheduled_start, 'YYYY-MM-DD"T"HH24:MI:SS') AS scheduled_start,
                       to_char(scheduled_end, 'YYYY-MM-DD"T"HH24:MI:SS') AS scheduled_end,
                       status, patient_name, doctor_name, patrol_car_id
                FROM filtered
                ORDER BY scheduled_start, appointment_id
                LIMIT ${pageSize} OFFSET ${offset}
              ) AS page_rows
            ),
            '[]'::json
          ) AS appointments
      `.execute(db)
      const row = result.rows[0]
      const appointments = typeof row.appointments === 'string'
        ? JSON.parse(row.appointments)
        : row.appointments
      const total = Number(row.total)
      const totalPages = Math.max(1, Math.ceil(total / pageSize))
      return NextResponse.json({
        appointments,
        total,
        page: Math.min(page, totalPages),
        pageSize,
        totalPages,
      })
    }

    const appointmentId = query.has('appointmentId')
      ? positiveId(query.get('appointmentId'))
      : null
    if (appointmentId !== null) {
      const includeReplacementSuggestions = query.get('purpose') === 'replacements'
      const [appointment, doctors, cars, history, routes] = await Promise.all([
        sql<{ scheduled_start: string | null; clinic_id: number | null }>`
          SELECT * FROM public.get_appointment_overview(${appointmentId}::integer)
        `.execute(db),
        sql<{ clinic_id: number | null }>`
          SELECT * FROM public.find_doctors_for_appointment(${appointmentId}::integer)
        `.execute(db),
        sql`SELECT * FROM public.find_nearby_available_cars_for_appointment(${appointmentId}::integer, 10::integer)`.execute(db),
        sql`SELECT * FROM public.get_appointment_assignment_history(${appointmentId}::integer)`.execute(db),
        sql<{
          route_plan_id: number
          plan_type: string
          plan_status: string
          route_color: string
          leg_order: number
          leg_type: string
          distance_m: number | null
          travel_time: string | null
          path_geojson: string
        }>`
          SELECT route_plan_id, plan_type, plan_status, route_color, leg_order,
                 leg_type, distance_m, travel_time::text AS travel_time, path_geojson
          FROM public.get_appointment_route_plan_comparison(${appointmentId}::integer)
        `.execute(db),
      ])
      const [replacementDoctors, replacementCars] = includeReplacementSuggestions
        ? await Promise.all([
            sql<{
              doctor_id: number
              doctor_name: string
              clinic_id: number
              clinic_address: string
              area_id: number
            }>`
              SELECT candidate.candidate_doctor_id AS doctor_id,
                     candidate.candidate_doctor_name AS doctor_name,
                     candidate.clinic_id,
                     clinic.clinic_address,
                     candidate.area_id
              FROM public.find_alternative_doctors(${appointmentId}::integer) candidate
              JOIN public.clinic clinic ON clinic.clinic_id = candidate.clinic_id
              ORDER BY candidate.candidate_doctor_id
            `.execute(db),
            sql<{
              patrol_car_id: number
              crew_member_id: number
              crew_member_name: string
              area_id: number
              distance_to_patient_m: number
              car_location_geojson: string
            }>`
              SELECT candidate.alternative_car_id AS patrol_car_id,
                     candidate.crew_member_id,
                     candidate.crew_member_name,
                     candidate.area_id,
                     candidate.distance_to_patient_m,
                     ST_AsGeoJSON(car.current_location) AS car_location_geojson
              FROM public.find_alternative_patrol_cars(${appointmentId}::integer) candidate
              JOIN public.patrol_car car
                ON car.patrol_car_id = candidate.alternative_car_id
              ORDER BY candidate.distance_to_patient_m, candidate.alternative_car_id
            `.execute(db),
          ])
        : [{ rows: [] }, { rows: [] }]
      const start = appointment.rows[0]?.scheduled_start
      const routePlanIds = [...new Set(routes.rows.map(row => row.route_plan_id))]
      const routeIncidents = start
        ? await Promise.all(routePlanIds.map(routePlanId =>
            sql`SELECT * FROM public.get_incidents_near_route_plan(
              ${routePlanId}::integer, ${start}::timestamp
            )`.execute(db),
          ))
        : []
      const assignedClinicId = appointment.rows[0]?.clinic_id
      return NextResponse.json({
        appointment: appointment.rows[0] || null,
        doctors: assignedClinicId == null
          ? doctors.rows
          : doctors.rows.filter(doctor => doctor.clinic_id === assignedClinicId),
        cars: cars.rows,
        replacementDoctors: replacementDoctors.rows,
        replacementCars: replacementCars.rows,
        history: history.rows,
        routes: routes.rows,
        routeIncidents: routeIncidents.flatMap(result => result.rows),
      })
    }

    const routeableOnly = query.get('routeable') === '1'
    const appointments = await sql<Record<string, unknown> & {
      scheduled_start: string | null
      appointment_type: string | null
    }>`
      SELECT queue.*, a.appointment_type
      FROM public.get_manager_appointments_for_period(
        '0001-01-01'::timestamp, '9999-12-31'::timestamp
      ) AS queue
      JOIN public.appointment a USING (appointment_id)
      ${routeableOnly ? sql`
        WHERE a.appointment_type = 'Clinic pickup'
          AND queue.status NOT IN ('cancelled', 'completed')
          AND queue.scheduled_start >= (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Taipei')
          AND queue.doctor_id IS NOT NULL
          AND queue.clinic_id IS NOT NULL
          AND queue.patrol_car_id IS NOT NULL
          AND queue.pickup_location_geojson IS NOT NULL
          AND EXISTS (
            SELECT 1 FROM public.patrol_car pc
            WHERE pc.patrol_car_id = queue.patrol_car_id
              AND pc.current_location IS NOT NULL
          )
          AND EXISTS (
            SELECT 1 FROM public.clinic c
            WHERE c.clinic_id = queue.clinic_id
              AND c.clinic_location IS NOT NULL
          )
      ` : sql``}
      ORDER BY queue.scheduled_start, queue.priority DESC, queue.appointment_id
    `.execute(db)
    const traffic = await sql`
      SELECT * FROM public.get_active_traffic_conditions(LOCALTIMESTAMP)
    `.execute(db)
    return NextResponse.json({ appointments: appointments.rows, traffic: traffic.rows })
  } catch (error) {
    return databaseError(error)
  }
}

export async function POST(request: NextRequest) {
  let body: Body
  let evidenceFiles: File[] = []
  const requestFiles: Partial<Record<RequestFileKind, File>> = {}
  try {
    if (request.headers.get('content-type')?.includes('multipart/form-data')) {
      const contentLength = Number(request.headers.get('content-length'))
      if (Number.isFinite(contentLength) && contentLength > MAX_EVIDENCE_TOTAL_SIZE_BYTES + 1024 * 1024) {
        return NextResponse.json({ error: `Evidence request must be ${MAX_EVIDENCE_TOTAL_SIZE_MB + 1} MB or less.` }, { status: 413 })
      }
      const formData = await request.formData()
      body = {}
      for (const [key, value] of formData.entries()) {
        if (typeof value === 'string') body[key] = value
      }
      evidenceFiles = formData.getAll('evidence').filter(
        (value): value is File => typeof value !== 'string' && Boolean(value.name),
      )
      for (const kind of REQUEST_FILE_KINDS) {
        const value = formData.get(kind)
        if (value && typeof value !== 'string' && value.name) requestFiles[kind] = value
      }
    } else {
      body = await request.json() as Body
    }
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON or multipart form data.' }, { status: 400 })
  }

  try {
    const role = demoRole(body.role)
    const action = String(body.action || '')
    if (evidenceFiles.length && (action !== 'consultation' || role !== 'Doctor')) {
      return NextResponse.json({ error: 'Evidence uploads are only supported for doctor consultations.' }, { status: 400 })
    }

    if (action === 'request' && role === 'Patient') {
      const patientId = positiveId(body.actor)
      const appointmentType = String(body.appointmentType || '')
      if (appointmentType !== 'Online consultation' && appointmentType !== 'Clinic pickup') {
        throw new TypeError('Choose Online consultation or Clinic pickup.')
      }
      const latitude = Number(body.latitude)
      const longitude = Number(body.longitude)
      if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90
        || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
        throw new TypeError('Choose a valid pickup location on the map.')
      }
      // the requested slot must be in the future and within one year (server side check)
      const slotCheck = await sql<{ ok: boolean }>`
        SELECT (${String(body.start || '')}::timestamp > (now() AT TIME ZONE 'Asia/Taipei')
            AND ${String(body.start || '')}::timestamp <= (now() AT TIME ZONE 'Asia/Taipei') + INTERVAL '1 year') AS ok
      `.execute(db)
      if (!slotCheck.rows[0]?.ok) {
        throw new TypeError('Choose a date and time later than now and within one year.')
      }
      const submissionKey = String(body.submissionKey || '')
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(submissionKey)) {
        throw new TypeError('A valid request submission key is required.')
      }
      const isOnline = appointmentType === 'Online consultation'
      const documentType = String(body.identityDocumentType || '')
      if (isOnline) {
        if (!IDENTITY_DOCUMENT_TYPES.includes(documentType as typeof IDENTITY_DOCUMENT_TYPES[number])) {
          throw new TypeError('Choose NHI, Identity Card or ARC as the identity document.')
        }
        if (!requestFiles.identityDocument || !requestFiles.faceImage) {
          throw new TypeError('A document image and a face image are required for an online consultation.')
        }
        if (body.telemedicineConsent !== 'yes') {
          throw new TypeError('Read the informed consent and accept it with Yes.')
        }
      } else if (Object.keys(requestFiles).length) {
        throw new TypeError('Files can only be sent with an online consultation request.')
      }

      const preparedFiles = isOnline ? await prepareRequestFiles(requestFiles) : []
      const storedFiles: string[] = []
      try {
        for (const file of preparedFiles) {
          await storeEvidence(file.filename, file.bytes, file.contentType)
          storedFiles.push(file.filename)
        }
        const saved = await db.transaction().execute(async transaction => {
          const result = await sql<{ create_patient_appointment_request: number }>`
            SELECT public.create_patient_appointment_request(
              ${patientId}::integer,
              ${String(body.symptoms || '')},
              ${String(body.pickupAddress || '')},
              ST_SetSRID(ST_MakePoint(${longitude}, ${latitude}), 4326)::geometry(Point, 4326),
              ${String(body.start || '')}::timestamp,
              ${String(body.end || '')}::timestamp,
              ${submissionKey}::uuid,
              ${appointmentType}::varchar
            )
          `.execute(transaction)
          const appointmentId = result.rows[0]?.create_patient_appointment_request
          if (!appointmentId || !isOnline) return { appointmentId, filesKept: false }

          // A repeated submission returns the same appointment: keep the files of the first one
          const identity = await sql<{ appointment_id: number }>`
            INSERT INTO public.appointment_request_identity (
              appointment_id, document_type, consent_version, consent_accepted_at
            )
            VALUES (${appointmentId}::integer, ${documentType}, ${TELEMEDICINE_CONSENT_VERSION}, LOCALTIMESTAMP)
            ON CONFLICT (appointment_id) DO NOTHING
            RETURNING appointment_id
          `.execute(transaction)
          if (!identity.rows.length) return { appointmentId, filesKept: false }

          let fileNo = 0
          for (const file of preparedFiles) {
            fileNo += 1
            await sql`
              INSERT INTO public.appointment_request_file (
                appointment_id, file_no, file_kind, file_path, content_type, file_size, file_hash, uploaded_at
              )
              VALUES (
                ${appointmentId}::integer, ${fileNo}::smallint, ${REQUEST_FILE_DB_KIND[file.kind]},
                ${`oci://evidence/${file.filename}`}, ${file.contentType}, ${file.bytes.length}::bigint,
                ${file.fileHash}, LOCALTIMESTAMP
              )
            `.execute(transaction)
          }
          return { appointmentId, filesKept: true }
        })
        if (!saved.filesKept) await removeStoredFiles(storedFiles)
        return NextResponse.json({ appointment_id: saved.appointmentId }, { status: 201 })
      } catch (error) {
        await removeStoredFiles(storedFiles)
        throw error
      }
    }

    if (action === 'cancel' && (role === 'Patient' || role === 'Manager')) {
      const appointmentId = positiveId(body.appointmentId)
      const reason = String(body.reason || '').trim()
      if (reason.length < 3) throw new TypeError('Write a cancellation reason of at least 3 characters.')
      if (reason.length > 1000) throw new TypeError('The cancellation reason must be 1000 characters or fewer.')
      const actorId = role === 'Patient' ? positiveId(body.actor) : null
      try {
        await sql`
          SELECT public.cancel_appointment_with_reason(
            ${appointmentId}::integer, ${role}::varchar, ${actorId}::integer, ${reason}
          )
        `.execute(db)
      } catch (error) {
        // the SQL function explains why a cancel is refused
        const message = (error as { message?: string }).message || ''
        if ((error as { code?: string }).code === 'P0001') {
          return NextResponse.json({ error: message }, { status: 409 })
        }
        throw error
      }
      return NextResponse.json({ appointment_id: appointmentId, status: 'cancelled' })
    }

    if (role !== 'Manager' && role !== 'Doctor') {
      return NextResponse.json({ error: 'This action is not available for this role.' }, { status: 403 })
    }

    if (action === 'consultation' && role === 'Doctor') {
      const doctorId = positiveId(body.actor)
      const appointmentId = positiveId(body.appointmentId)
      const isSecret = body.isSecret === true || body.isSecret === 'true'
      const secretReason = String(body.secretReason || '').trim()
      if (isSecret && !secretReason) {
        throw new TypeError('A secret reason is required when the diagnosis is marked secret.')
      }
      if (secretReason.length > 4000) {
        throw new TypeError('Secret reason must be 4000 characters or fewer.')
      }
      if (evidenceFiles.length && body.recordingConsentConfirmed !== 'true') {
        throw new TypeError('Patient or guardian recording consent is required before uploading evidence.')
      }
      const ownsAppointment = await sql<{ scheduled_start: string; user_id: number | null }>`
        SELECT to_char(a.scheduled_start, 'YYYY-MM-DD HH24:MI:SS.US') AS scheduled_start,
               u.user_id
        FROM public.appointment AS a
        LEFT JOIN public.app_user AS u
          ON u.doctor_id = a.doctor_id AND u.is_active
        WHERE a.appointment_id = ${appointmentId}::integer
          AND a.doctor_id = ${doctorId}::integer
          AND a.status = 'scheduled'
      `.execute(db)
      if (!ownsAppointment.rows.length) {
        return NextResponse.json({ error: 'This appointment is not assigned to the selected doctor.' }, { status: 403 })
      }
      if (!ownsAppointment.rows[0].user_id) {
        return NextResponse.json({ error: 'An active doctor account is required to save this consultation.' }, { status: 403 })
      }
      const identity = await sql<{ appointment_id: number }>`
        SELECT appointment_id FROM public.appointment_request_identity
        WHERE appointment_id = ${appointmentId}::integer
      `.execute(db)
      const documentsVerified = body.documentsVerified === true || body.documentsVerified === 'true'
      if (identity.rows.length && !documentsVerified) {
        throw new TypeError('Confirm that the identity documents are valid before saving the consultation.')
      }
      const preparedEvidence = await prepareEvidence(evidenceFiles)
      const storedEvidence: string[] = []
      try {
        for (const evidence of preparedEvidence) {
          await storeEvidence(evidence.filename, evidence.bytes, evidence.contentType)
          storedEvidence.push(evidence.filename)
        }

        const result = await db.transaction().execute(async transaction => {
          await sql`
            SELECT set_config('app.user_id', ${String(ownsAppointment.rows[0].user_id)}, true)
          `.execute(transaction)

          const completed = await sql<{ complete_appointment_consultation: number }>`
            SELECT public.complete_appointment_consultation(
              ${appointmentId}::integer,
              ${String(body.diagnosis || '')},
              ${String(body.symptoms || '')},
              ${String(body.treatment || '')},
              ${ownsAppointment.rows[0].scheduled_start}::timestamp
            )
          `.execute(transaction)
          const medicalRecordId = completed.rows[0]?.complete_appointment_consultation
          if (!medicalRecordId) throw new Error('Consultation did not return a medical record ID.')

          if (identity.rows.length) {
            await sql`
              UPDATE public.appointment_request_identity
              SET documents_verified_by = ${doctorId}::integer,
                  documents_verified_at = LOCALTIMESTAMP
              WHERE appointment_id = ${appointmentId}::integer
            `.execute(transaction)
          }

          await sql`
            UPDATE public.medical_record
            SET is_diagnosis_secret = ${isSecret},
                secret_reason = ${isSecret ? secretReason : null}
            WHERE medical_record_id = ${medicalRecordId}::integer
          `.execute(transaction)

          if (preparedEvidence.length) {
            await sql`
              INSERT INTO public.consent (medical_record_id, consent_type, agreed_by, agreed_at)
              SELECT ${medicalRecordId}::integer, 'recording', patient.full_name, LOCALTIMESTAMP
              FROM public.medical_record AS record
              JOIN public.patient AS patient ON patient.patient_id = record.patient_id
              WHERE record.medical_record_id = ${medicalRecordId}::integer
            `.execute(transaction)
          }

          const evidence = []
          for (const item of preparedEvidence) {
            const filePath = `/api/evidence/${item.filename}`
            const registered = await sql<{ add_record_evidence: number }>`
              SELECT public.add_record_evidence(
                ${medicalRecordId}::integer,
                ${item.evidenceType},
                ${filePath},
                ${item.bytes.length}::bigint,
                ${item.fileHash},
                LOCALTIMESTAMP,
                LOCALTIMESTAMP
              )
            `.execute(transaction)
            evidence.push({
              evidence_no: registered.rows[0]?.add_record_evidence,
              file_path: filePath,
            })
          }
          return { medicalRecordId, evidence }
        })
        return NextResponse.json({
          medical_record_id: result.medicalRecordId,
          appointment_id: appointmentId,
          evidence: result.evidence,
        }, { status: 201 })
      } catch (error) {
        for (const filename of storedEvidence) {
          try {
            await removeEvidence(filename)
          } catch (cleanupError) {
            console.error('Failed to remove an unregistered consultation evidence file', {
              filename,
              error: cleanupError instanceof Error ? cleanupError.message : 'Unknown cleanup error',
            })
          }
        }
        throw error
      }
    }

    if (role !== 'Manager') {
      return NextResponse.json({ error: 'Manager approval is required.' }, { status: 403 })
    }

    const appointmentId = positiveId(body.appointmentId)
    if (action === 'priority') {
      const priority = Number(body.priority)
      if (!Number.isInteger(priority) || priority < 1 || priority > 5) {
        throw new TypeError('Priority must be between 1 and 5.')
      }
      const result = await sql<{ set_appointment_priority: boolean }>`
        SELECT public.set_appointment_priority(${appointmentId}::integer, ${priority}::integer)
      `.execute(db)
      if (!result.rows[0]?.set_appointment_priority) {
        return NextResponse.json({ error: 'Appointment was not found or is no longer active.' }, { status: 404 })
      }
      return NextResponse.json({ ok: true })
    }

    if (action === 'assign') {
      const doctorId = positiveId(body.doctorId)
      const carId = positiveId(body.patrolCarId)
      await db.transaction().execute(async transaction => {
        await sql`
          SELECT public.reassign_appointment(
            ${appointmentId}::integer, ${doctorId}::integer, ${carId}::integer
          )
        `.execute(transaction)
        await sql`
          UPDATE public.appointment
          SET status = 'scheduled'
          WHERE appointment_id = ${appointmentId}::integer
            AND status = 'init'
            AND doctor_id IS NOT NULL
            AND (appointment_type <> 'Clinic pickup' OR patrol_car_id IS NOT NULL)
        `.execute(transaction)
      })
      return NextResponse.json({ ok: true })
    }

    if (action === 'doctor-unavailable') {
      const doctorId = positiveId(body.doctorId)
      const result = await sql<{ remove_doctor_availability_slot: boolean }>`
        SELECT public.remove_doctor_availability_slot(
          a.doctor_id, a.scheduled_start::date, a.scheduled_start::time
        )
        FROM public.appointment a
        WHERE a.appointment_id = ${appointmentId}::integer
          AND a.doctor_id = ${doctorId}::integer
          AND a.status NOT IN ('cancelled', 'completed')
          AND a.scheduled_start::date = ${String(body.day)}::date
          AND a.scheduled_start::time = ${String(body.startTime)}::time
      `.execute(db)
      if (!result.rows[0]?.remove_doctor_availability_slot) {
        return NextResponse.json({ error: 'No matching doctor availability session was found.' }, { status: 409 })
      }
      return NextResponse.json({ ok: true })
    }

    if (action === 'car-unavailable') {
      const carId = positiveId(body.patrolCarId)
      const result = await sql<{ remove_car_area_coverage: boolean }>`
        SELECT public.remove_car_area_coverage(
          ${carId}::integer, a.scheduled_start::date, ar.area_id
        )
        FROM public.appointment a
        JOIN public.patient p ON p.patient_id = a.patient_id
        JOIN public.area ar
          ON ST_Covers(
            ar.geographical_area, COALESCE(a.pickup_location, p.current_location)
          )
        WHERE a.appointment_id = ${appointmentId}::integer
          AND a.patrol_car_id = ${carId}::integer
          AND a.status NOT IN ('cancelled', 'completed')
          AND a.scheduled_start::date = ${String(body.day)}::date
        ORDER BY ar.area_id
        LIMIT 1
      `.execute(db)
      if (!result.rows[0]?.remove_car_area_coverage) {
        return NextResponse.json({ error: 'No matching patrol-car coverage was found.' }, { status: 409 })
      }
      return NextResponse.json({ ok: true })
    }

    if (action === 'route-plan') {
      const result = await sql<{ create_appointment_route_plan: number }>`
        SELECT public.create_appointment_route_plan(${appointmentId}::integer)
      `.execute(db)
      return NextResponse.json({ route_plan_id: result.rows[0]?.create_appointment_route_plan }, { status: 201 })
    }

    if (action === 'route-leg') {
      const routePlanId = positiveId(body.routePlanId)
      const order = Number(body.legOrder)
      const geojson = body.path
      if (!Number.isInteger(order) || ![1, 2].includes(order)
        || !geojson || typeof geojson !== 'object'
        || (geojson as { type?: unknown }).type !== 'LineString'
        || !Array.isArray((geojson as { coordinates?: unknown }).coordinates)
        || ((geojson as { coordinates: unknown[] }).coordinates).length < 2) {
        throw new TypeError('Provide a GeoJSON LineString with at least two coordinates.')
      }
      const result = await sql`
        SELECT public.save_appointment_route_plan_leg(
          ${routePlanId}::integer, ${order}::smallint,
          ST_StartPoint(ST_SetSRID(ST_GeomFromGeoJSON(${JSON.stringify(geojson)}), 4326))::geometry(Point, 4326),
          ST_EndPoint(ST_SetSRID(ST_GeomFromGeoJSON(${JSON.stringify(geojson)}), 4326))::geometry(Point, 4326),
          ST_SetSRID(ST_GeomFromGeoJSON(${JSON.stringify(geojson)}), 4326)::geometry(LineString, 4326),
          ${body.distance == null || body.distance === '' ? null : Number(body.distance)}::numeric,
          ${body.travelTime ? String(body.travelTime) : null}::interval
        )
      `.execute(db)
      return NextResponse.json({ ok: true, rows: result.rows.length })
    }

    if (action === 'route-approve') {
      const routePlanId = positiveId(body.routePlanId)
      await sql`SELECT public.approve_appointment_route_plan(${routePlanId}::integer)`.execute(db)
      return NextResponse.json({ ok: true })
    }

    return NextResponse.json({ error: 'Unknown Care Operations action.' }, { status: 400 })
  } catch (error) {
    return databaseError(error)
  }
}
