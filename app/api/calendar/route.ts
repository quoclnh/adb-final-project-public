import { sql } from "kysely";
import { db } from "@/lib/db";
import { NextRequest, NextResponse } from "next/server";

const json = NextResponse.json;
function id(x: unknown) {
  if (
    !Number.isSafeInteger(Number(x)) ||
    Number(x) < 1 ||
    Number(x) > 2147483647
  )
    throw new TypeError();
  return Number(x);
}
function failure(e: unknown) {
  const err = e as { code?: string; message?: string };
  if (e instanceof TypeError || err.code?.startsWith("22"))
    return json({ error: "Check the date, time and IDs." }, { status: 400 });
  if (err.code === "P0001" || err.code?.startsWith("23"))
    return json(
      {
        error:
          err.code === "P0001"
            ? err.message
            : "Schedule conflict. Refresh and check all selected weeks.",
      },
      { status: 409 },
    );
  console.error("Calendar API", err.code);
  return json(
    {
      error:
        "Calendar unavailable. Check the database connection and SQL installation.",
    },
    { status: 503 },
  );
}
export async function GET(req: NextRequest) {
  try {
    const q = req.nextUrl.searchParams;
    const patient = q.has("patient") ? id(q.get("patient")) : null;
    const doctor = q.has("doctor") ? id(q.get("doctor")) : null;
    if (
      q.get("manager") === "1" &&
      q.get("unassigned") === "1" &&
      q.has("page")
    ) {
      const page = Number(q.get("page") || 1);
      const bookingSearch = q.get("bookingId")?.trim() ?? "";
      const pageSize = 10;
      const offset = (page - 1) * pageSize;
      if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(offset))
        throw new TypeError();

      const result = await sql<{
        total: number;
        rows: Array<{
          appointment_id: number;
          patient_id: number;
          patient_name: string;
          doctor_id: number | null;
          doctor_name: string | null;
          scheduled_start: string;
          appointment_type: string;
          patrol_car_id: number | null;
          priority: number;
        }>;
      }>`
        WITH filtered AS (
          SELECT a.appointment_id,a.patient_id,p.full_name::text AS patient_name,
                 a.doctor_id,d.full_name::text AS doctor_name,
                 to_char(a.scheduled_start,'YYYY-MM-DD HH24:MI') AS scheduled_start,
                 a.appointment_type,a.patrol_car_id,a.priority
          FROM appointment a
          JOIN patient p USING(patient_id)
          LEFT JOIN doctor d USING(doctor_id)
          WHERE a.status IS DISTINCT FROM 'cancelled'
            AND a.scheduled_start >= (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Taipei')
            AND (
              ${bookingSearch} = ''
              OR a.appointment_id::text ILIKE '%' || ${bookingSearch} || '%'
            )
            AND (
              a.doctor_id IS NULL
              OR (a.appointment_type = 'Clinic pickup' AND a.patrol_car_id IS NULL)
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
                SELECT * FROM filtered
                ORDER BY scheduled_start,appointment_id
                LIMIT ${pageSize} OFFSET ${offset}
              ) page_rows
            ),
            '[]'::json
          ) AS rows
      `.execute(db);

      const data = result.rows[0];
      const rows =
        typeof data.rows === "string" ? JSON.parse(data.rows) : data.rows;
      const total = Number(data.total);
      return json({
        rows,
        total,
        page,
        pageSize,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      });
    }
    if (q.get("manager") === "1" && q.has("visits")) {
      const page = Number(q.get("page") || 1);
      const bookingSearch = q.get("bookingId")?.trim() ?? "";
      const pageSize = 10;
      const offset = (page - 1) * pageSize;
      if (
        !Number.isSafeInteger(page) ||
        page < 1 ||
        !Number.isSafeInteger(offset)
      )
        throw new TypeError();

      const result = await sql<{
        total: number;
        rows: Array<{
          appointment_id: number;
          patient_id: number;
          patient_name: string;
          doctor_id: number;
          doctor_name: string;
          scheduled_start: string;
          scheduled_end: string;
          priority: number;
          appointment_type: string;
          patrol_car_id: number | null;
        }>;
      }>`
        WITH filtered AS (
          SELECT a.appointment_id,a.patient_id,p.full_name::text AS patient_name,
                 a.doctor_id,d.full_name::text AS doctor_name,
                 to_char(a.scheduled_start,'YYYY-MM-DD HH24:MI') AS scheduled_start,
                 to_char(a.scheduled_end,'YYYY-MM-DD HH24:MI') AS scheduled_end,
                 a.priority,a.appointment_type,a.patrol_car_id
          FROM appointment a
          JOIN doctor d USING(doctor_id)
          JOIN patient p USING(patient_id)
          WHERE a.status IS DISTINCT FROM 'cancelled'
            AND a.scheduled_start >=
              ((now() AT TIME ZONE 'Asia/Taipei')::date)::timestamp
            AND (
              ${bookingSearch} = ''
              OR a.appointment_id::text ILIKE '%' || ${bookingSearch} || '%'
            )
        )
        SELECT
          (SELECT count(*) FROM filtered) AS total,
          COALESCE(
            (
              SELECT json_agg(
                row_to_json(page_rows)
                ORDER BY page_rows.scheduled_start ASC,
                         page_rows.priority ASC,
                         page_rows.appointment_id ASC
              )
              FROM (
                SELECT * FROM filtered
                ORDER BY scheduled_start ASC,priority ASC,appointment_id ASC
                LIMIT ${pageSize} OFFSET ${offset}
              ) page_rows
            ),
            '[]'::json
          ) AS rows
      `.execute(db);

      const data = result.rows[0];
      const rows =
        typeof data.rows === "string" ? JSON.parse(data.rows) : data.rows;
      const total = Number(data.total);
      return json({
        rows,
        total,
        page,
        pageSize,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      });
    }
    if (q.get("visits") && q.get("completed") === "1" && doctor) {
      const completedVisits = await sql<{
        appointment_id: number;
        patient_id: number;
        patient_name: string;
        doctor_id: number;
        doctor_name: string;
        scheduled_start: string;
        scheduled_end: string;
        appointment_type: string;
        patrol_car_id: number | null;
        status: string;
        medical_record_id: number | null;
        is_diagnosis_secret: boolean | null;
        diagnosis_datetime: string | null;
        symptoms: string | null;
        diagnosis: string | null;
        treatment_provided: string | null;
        is_remote: boolean | null;
        evidence: Array<{
          evidence_no: number;
          evidence_type: string;
          file_path: string;
          file_size: number;
          recorded_at: string;
          stored_at: string;
        }>;
      }>`
        SELECT a.appointment_id, a.patient_id, p.full_name::text AS patient_name,
               a.doctor_id, d.full_name::text AS doctor_name,
               to_char(a.scheduled_start, 'YYYY-MM-DD HH24:MI') AS scheduled_start,
               to_char(a.scheduled_end, 'YYYY-MM-DD HH24:MI') AS scheduled_end,
               a.appointment_type, a.patrol_car_id, a.status,
               m.medical_record_id, COALESCE(m.is_diagnosis_secret, FALSE) AS is_diagnosis_secret,
               CASE WHEN m.is_diagnosis_secret THEN NULL ELSE
                 to_char(m.diagnosis_datetime, 'YYYY-MM-DD HH24:MI:SS') END AS diagnosis_datetime,
               CASE WHEN m.is_diagnosis_secret THEN NULL ELSE m.symptoms END AS symptoms,
               CASE WHEN m.is_diagnosis_secret THEN NULL ELSE m.diagnosis END AS diagnosis,
               CASE WHEN m.is_diagnosis_secret THEN NULL ELSE m.treatment_provided END AS treatment_provided,
               CASE WHEN m.is_diagnosis_secret THEN NULL ELSE m.is_remote END AS is_remote,
               COALESCE(evidence.items, '[]'::json) AS evidence
        FROM public.appointment AS a
        JOIN public.patient AS p USING (patient_id)
        JOIN public.doctor AS d USING (doctor_id)
        LEFT JOIN LATERAL (
          SELECT candidate.*
          FROM public.medical_record AS candidate
          WHERE candidate.patient_id = a.patient_id
            AND candidate.doctor_id = a.doctor_id
            AND (
              candidate.appointment_id = a.appointment_id
              OR (
                candidate.appointment_id IS NULL
                AND candidate.diagnosis_datetime BETWEEN a.scheduled_start AND a.scheduled_end
              )
            )
          ORDER BY (candidate.appointment_id = a.appointment_id) DESC,
                   candidate.diagnosis_datetime DESC
          LIMIT 1
        ) AS m ON TRUE
        LEFT JOIN LATERAL (
          SELECT json_agg(
            json_build_object(
              'evidence_no', e.evidence_no,
              'evidence_type', e.evidence_type,
              'file_path', e.file_path,
              'file_size', e.file_size,
              'recorded_at', to_char(e.recorded_at, 'YYYY-MM-DD HH24:MI:SS'),
              'stored_at', to_char(e.stored_at, 'YYYY-MM-DD HH24:MI:SS')
            ) ORDER BY e.evidence_no
          ) AS items
          FROM public.evidence AS e
          WHERE e.medical_record_id = m.medical_record_id
            AND NOT COALESCE(m.is_diagnosis_secret, FALSE)
        ) AS evidence ON TRUE
        WHERE a.doctor_id = ${doctor}
          AND a.status = 'completed'
        ORDER BY a.scheduled_start DESC, a.appointment_id DESC
      `.execute(db);
      return json(completedVisits.rows);
    }
    if (q.has("visits") && doctor && q.has("page")) {
      const page = Math.max(1, Number(q.get("page")) || 1);
      const pageSize = 10;
      const offset = (page - 1) * pageSize;
      const mode = q.get("mode") || "All";
      if (!["All", "Clinic pickup", "Online consultation"].includes(mode))
        throw new TypeError();

      const result = await sql<{
        appointment_id: number;
        patient_id: number;
        patient_name: string;
        doctor_id: number;
        doctor_name: string;
        scheduled_start: string;
        scheduled_end: string;
        priority: number;
        appointment_type: string;
        patrol_car_id: number | null;
        total_count: number;
      }>`
        WITH filtered AS (
          SELECT a.appointment_id,a.patient_id,p.full_name::text AS patient_name,
                 a.doctor_id,d.full_name::text AS doctor_name,
                 to_char(a.scheduled_start,'YYYY-MM-DD HH24:MI') AS scheduled_start,
                 to_char(a.scheduled_end,'YYYY-MM-DD HH24:MI') AS scheduled_end,
                 a.priority,a.appointment_type,a.patrol_car_id
          FROM appointment a
          JOIN doctor d USING(doctor_id)
          JOIN patient p USING(patient_id)
          WHERE a.doctor_id=${doctor}
            AND a.status IS DISTINCT FROM 'cancelled'
            AND a.scheduled_start >= (now() AT TIME ZONE 'Asia/Taipei')
            AND (${mode} = 'All'
              OR a.appointment_type = ${mode})
        ),
        paged AS (
          SELECT *, count(*) OVER () AS total_count
          FROM filtered
          ORDER BY scheduled_start ASC, appointment_id ASC
          LIMIT ${pageSize} OFFSET ${offset}
        )
        SELECT * FROM paged
      `.execute(db);

      const total = result.rows.length ? Number(result.rows[0].total_count) : 0;
      return json({
        rows: result.rows,
        total,
        page,
        pageSize,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      });
    }
    if (q.has("visits"))
      return json(
        (
          await sql`
            SELECT a.appointment_id,a.patient_id,p.full_name::text AS patient_name,
                   a.doctor_id,d.full_name::text AS doctor_name,
                   to_char(a.scheduled_start,'YYYY-MM-DD HH24:MI') AS scheduled_start,
                   to_char(a.scheduled_end,'YYYY-MM-DD HH24:MI') AS scheduled_end,
                   a.priority,a.appointment_type,a.patrol_car_id
            FROM appointment a
            JOIN doctor d USING(doctor_id)
            JOIN patient p USING(patient_id)
            WHERE (${patient}::int IS NULL OR a.patient_id=${patient}::int)
              AND (${doctor}::int IS NULL OR a.doctor_id=${doctor}::int)
              AND a.status IS DISTINCT FROM 'cancelled'
            ORDER BY a.scheduled_start
          `.execute(db)
        ).rows,
      );
    if (!doctor || !q.get("day")) throw new TypeError();
    const day = q.get("day"),
      edit = q.has("edit") ? id(q.get("edit")) : null;
    const sessions =
      await sql`select * from cw_sessions(${doctor}::int,${day}::date)`.execute(
        db,
      );
    const slots =
      await sql`select * from cw_slots(${doctor}::int,${day}::date,${patient}::int,${edit}::int,false)`.execute(
        db,
      );
    return json({ sessions: sessions.rows, slots: slots.rows });
  } catch (e) {
    return failure(e);
  }
}
// Demo workspace. The role selector is not a verified session.
export async function POST(req: NextRequest) {
  try {
    const b = await req.json();
    if (b.action === "cancel") {
      return json(
        { error: "Use the visit cancellation action." },
        { status: 400 },
      );
    } else if (
      b.action === "book" &&
      typeof b.pickup === "boolean" &&
      b.day &&
      b.t
    ) {
      await sql`select cw_book_visit(${id(b.doctor)}::int,${id(b.patient)}::int,${b.day}::date,${b.t}::time,${b.edit ? id(b.edit) : null}::int,${b.pickup}::boolean,${id(b.minutes)}::int,${String(b.symptoms || "")}::text)`.execute(
        db,
      );
    } else if (
      ["add", "remove"].includes(b.action) &&
      b.role === "Doctor" &&
      b.day &&
      b.s &&
      b.e &&
      ["consultation", "emergency"].includes(b.kind)
    ) {
      await sql`select cw_session_change(${id(b.doctor)}::int,${b.day}::date,${b.s}::time,${b.e}::time,${b.kind}::text,${id(b.weeks)}::int,${b.action === "remove"}::boolean)`.execute(
        db,
      );
    } else return json({ error: "Invalid operation" }, { status: 400 });
    return json({ ok: true });
  } catch (e) {
    return failure(e);
  }
}
