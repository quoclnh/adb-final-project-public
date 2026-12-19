import { db } from "@/lib/db";
import { sql } from "kysely";
import { NextRequest, NextResponse } from "next/server";
const json = NextResponse.json;
function positive(n: unknown) {
  if (!Number.isSafeInteger(Number(n)) || Number(n) < 1) throw new TypeError();
  return Number(n);
}
async function handle(req: NextRequest) {
  try {
    const q = req.nextUrl.searchParams,
      role = q.get("role");
    if (!["Patient", "Doctor", "Manager", "Admin"].includes(role || ""))
      throw new TypeError();
    const actor =
      role === "Patient" || role === "Doctor" ? positive(q.get("id")) : 0;
    if (req.method === "GET") {
      if (q.has("logs") && ["Manager", "Admin"].includes(role!))
        return json((await sql`select * from cw_log_list()`.execute(db)).rows);
      if (q.has("records") && role === "Patient")
        // the patient also sees secret records, but not their diagnosis, treatment or doctor files
        return json(
          (
            await sql`
              SELECT h.medical_record_id AS id, h.appointment_id, p.full_name::text AS patient, d.full_name::text AS doctor,
                     to_char(h.diagnosis_datetime, 'YYYY-MM-DD HH24:MI') AS day,
                     h.symptoms,
                     CASE WHEN h.is_diagnosis_secret THEN NULL ELSE h.diagnosis END AS diagnosis,
                     CASE WHEN h.is_diagnosis_secret THEN NULL ELSE h.treatment_provided END AS treatment,
                     h.is_diagnosis_secret AS secret, NULL::text AS reason,
                     (SELECT jsonb_agg(jsonb_build_object('kind', c.consent_type, 'by', c.agreed_by, 'date', c.agreed_at))
                        FROM consent c WHERE c.medical_record_id = h.medical_record_id) AS agreements,
                     CASE WHEN h.is_diagnosis_secret THEN NULL ELSE
                       (SELECT jsonb_agg(jsonb_build_object('number', e.evidence_no, 'kind', e.evidence_type,
                                                            'size', e.file_size, 'date', e.recorded_at))
                          FROM evidence e WHERE e.medical_record_id = h.medical_record_id) END AS files
              FROM medical_record h
              JOIN patient p USING (patient_id)
              JOIN doctor d USING (doctor_id)
              WHERE h.patient_id = ${actor}::int
              ORDER BY h.diagnosis_datetime DESC, h.medical_record_id DESC
            `.execute(db)
          ).rows,
        );
      if (q.has("records"))
        return json(
          (
            await sql`select * from cw_clinical_history(${role}::text,${actor}::int)`.execute(
              db,
            )
          ).rows,
        );
      if (q.has("fleet") && ["Manager", "Admin"].includes(role!))
        return json((await sql`select * from cw_fleet()`.execute(db)).rows);
      if (role !== "Manager") throw new TypeError();
      const visit = positive(q.get("visit"));
      if (q.has("location")) {
        const patient = positive(q.get("location"));
        const result = await sql`
          SELECT ST_Y(p.current_location)::float8 AS latitude,
                 ST_X(p.current_location)::float8 AS longitude
          FROM public.get_patient_profile(${patient}::int) p
          WHERE EXISTS (
            SELECT 1 FROM public.cw_visits(${patient}::int, NULL::int) v
            WHERE v.appointment_id = ${visit}::int
          )
        `.execute(db);
        return json(result.rows, {
          headers: { "Cache-Control": "private, no-store" },
        });
      }
      return json(
        (
          await sql`
            SELECT eligible.*, fleet.latitude, fleet.longitude
            FROM public.cw_eligible_cars(${visit}::int) eligible
            LEFT JOIN public.cw_fleet() fleet USING (car_id)
            ORDER BY eligible.metres, eligible.car_id
          `.execute(db)
        ).rows,
      );
    }
    const { action, visit, data } = await req.json();
    if (action === "consent" && role === "Patient")
      await sql`select cw_consent(${actor}::int,${positive(visit)}::int,${data.kind}::text)`.execute(
        db,
      );
    else if (action === "view")
      await sql`select cw_log_record_view(${role}::text,${actor}::int,${positive(visit)}::int)`.execute(
        db,
      );
    else if (action === "release" && role === "Doctor")
      await sql`select cw_release_record(${actor}::int,${positive(visit)}::int)`.execute(
        db,
      );
    else
      await sql`select cw_visit_action(${positive(visit)}::int,${role}::text,${actor}::int,${action}::text,${JSON.stringify(data || {})}::jsonb)`.execute(
        db,
      );
    return json({ ok: true });
  } catch (e) {
    const err = e as { code?: string; message: string };
    console.error("Visit API", err.code);
    return json(
      {
        error:
          e instanceof TypeError
            ? "Check role or visit ID."
            : err.code === "P0001"
              ? err.message
              : err.code?.startsWith("23")
                ? "A booking or record conflicts with this update. Refresh and retry."
                : "Check the database, AGE graph and installed visit functions.",
      },
      { status: 409 },
    );
  }
}
export const GET = handle;
export const POST = handle;
