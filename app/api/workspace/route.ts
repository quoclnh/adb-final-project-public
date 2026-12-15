import { identity } from "@/lib/session";
import { transaction, sql, spatial, cursor } from "@/lib/database";
import { plan, type Point } from "@/lib/route";
import { timingSafeEqual } from "node:crypto";
import type { PoolClient } from "pg";

export const runtime = "nodejs";
class Invalid extends Error {}
function positive(v: unknown) {
  const n = Number(v);
  if (!Number.isSafeInteger(n) || n < 1 || n > 2147483647)
    throw new Invalid("Choose a valid ID.");
  return n;
}
function day(v: string) {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(v) ||
    !Number.isFinite(Date.parse(v)) ||
    new Date(v).toISOString().slice(0, 10) !== v
  )
    throw new Invalid("Select a valid date.");
  return v;
}
function allowed(req: Request) {
  if (process.env.CAREWAY_LOCAL === "1")
    return (
      ["127.0.0.1", "localhost"].includes(new URL(req.url).hostname) &&
      /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.get("host") || "")
    );
  const key = process.env.CAREWAY_OPERATOR_KEY;
  if (!key || key.length < 24) return false;
  const a = Buffer.from(req.headers.get("authorization") || "");
  const b = Buffer.from("Bearer " + key);
  return a.length === b.length && timingSafeEqual(a, b);
}
async function slots(
  db: PoolClient,
  patient: number,
  doctor: number,
  date: string,
) {
  const source = await db.query(
    "SELECT 1 FROM appointment WHERE patient_id=$1 AND doctor_id=$2",
    [patient, doctor],
  );
  if (!source.rowCount)
    throw new Invalid("Select a doctor from this patient’s appointments.");
  let ids: number[] | null = null;
  if (process.env.CAREWAY_GRAPH === "1") {
    // AGE requires a literal Cypher statement. Only a validated integer is substituted.
    const graph = sql("graph").replace(
      "SOURCE_DOCTOR",
      String(positive(doctor)),
    );
    ids = (await db.query(graph)).rows.map((r) => r.doctor_id);
  }
  return (await db.query(sql("alternatives"), [doctor, patient, date, ids]))
    .rows;
}
async function query(db: PoolClient, p: URLSearchParams) {
  const task = p.get("task");
  const id = (key: string) => positive(p.get(key));
  const date = () => day(p.get("day") || "");
  const rows = async (text: string, params: unknown[] = []) =>
    (await db.query(text, params)).rows;
  switch (task) {
    case "directory":
      return {
        patients: await rows(
          "SELECT patient_id,full_name FROM patient ORDER BY patient_id",
        ),
        doctors: await rows(
          "SELECT doctor_id,full_name,specialty FROM doctor ORDER BY doctor_id",
        ),
        cars: await rows(
          "SELECT patrol_car_id,is_available FROM patrol_car ORDER BY patrol_car_id",
        ),
        dates: await rows(
          "SELECT DISTINCT scheduled_start::date AS day FROM appointment ORDER BY day",
        ),
        graph: process.env.CAREWAY_GRAPH === "1",
        local: process.env.CAREWAY_LOCAL === "1",
      };
    case "patient": {
      const patient = id("patient");
      const profile = await cursor(db, "SELECT get_patient_profile($1)", [
        patient,
      ]);
      return {
        profile: profile.map((r) => ({
          patient_id: r.patient_id,
          full_name: r.full_name,
          current_address: r.current_address,
        })),
        appointments: await cursor(db, "SELECT get_patient_appointments($1)", [
          patient,
        ]),
        conditions: await cursor(db, "SELECT get_patient_conditions($1)", [
          patient,
        ]),
        treatments: await cursor(db, "SELECT get_patient_treatments($1)", [
          patient,
        ]),
        clinics: await rows(spatial("nearest_clinics"), [patient, 5]),
        areas: await rows(spatial("area_containing_patient"), [patient]),
      };
    }
    case "records": {
      if (process.env.CAREWAY_LOCAL !== "1")
        throw new Invalid(
          "Clinical examples are limited to the supplied local dataset.",
        );
      const patient = id("patient");
      return {
        records: await rows(
          `SELECT m.medical_record_id,m.symptoms,m.diagnosis,m.treatment_provided,
          m.diagnosis_datetime,m.is_remote,d.full_name AS doctor
          FROM medical_record m JOIN doctor d USING(doctor_id)
          WHERE m.patient_id=$1 AND NOT m.is_diagnosis_secret ORDER BY m.diagnosis_datetime DESC`,
          [patient],
        ),
        consent: await rows(
          `SELECT c.* FROM consent c JOIN medical_record m USING(medical_record_id)
          WHERE m.patient_id=$1 AND NOT m.is_diagnosis_secret ORDER BY c.agreed_at DESC`,
          [patient],
        ),
        evidence: await rows(
          `SELECT e.medical_record_id,e.evidence_no,e.evidence_type,e.file_size,e.recorded_at,e.file_hash
          FROM evidence e JOIN medical_record m USING(medical_record_id)
          WHERE m.patient_id=$1 AND NOT m.is_diagnosis_secret ORDER BY e.recorded_at DESC`,
          [patient],
        ),
        access: await rows(
          `SELECT l.*,u.user_role FROM access_log l JOIN medical_record m USING(medical_record_id)
          JOIN app_user u USING(user_id) WHERE m.patient_id=$1 AND NOT m.is_diagnosis_secret ORDER BY l.accessed_at DESC`,
          [patient],
        ),
      };
    }
    case "doctor":
      return {
        appointments: await cursor(
          db,
          "SELECT get_doctor_appointments($1,'-infinity','infinity')",
          [id("doctor")],
        ),
        sessions: await cursor(db, "SELECT get_doctor_availability($1,$2,$2)", [
          id("doctor"),
          date(),
        ]),
      };
    case "area":
      return {
        patients: await rows(spatial("get_patients_in_area"), [id("area")]),
        traffic: await rows(spatial("get_traffic_conditions"), [
          null,
          id("area"),
          date() + " 09:00:00",
        ]),
        workload: (
          await rows(spatial("area_workload"), [
            date(),
            new Date(Date.parse(date()) + 86400000).toISOString().slice(0, 10),
          ])
        ).filter((r) => r.area_id === id("area")),
      };
    case "stored":
      return { legs: await rows(spatial("car_trip_route"), [id("car")]) };
    case "groups":
      return { pickups: await rows(sql("pickups"), [date(), null, null]) };
    case "route": {
      const car = id("car");
      const pickup = await rows(sql("pickups"), [
        date(),
        id("area"),
        id("clinic"),
      ]);
      if (!pickup.length) return { pickups: [], legs: [] };
      const start = (
        await rows(
          "SELECT ST_X(current_location) lon,ST_Y(current_location) lat FROM patrol_car WHERE patrol_car_id=$1 AND is_available",
          [car],
        )
      )[0];
      if (!start) throw new Invalid("Select an available car.");
      const stops = [...new Map(pickup.map((r) => [r.patient_id, r])).values()];
      if (stops.length > 12)
        throw new Invalid("Split groups above 12 patients into smaller trips.");
      const end = {
        lon: pickup[0].clinic_lon,
        lat: pickup[0].clinic_lat,
        full_name: "Clinic " + id("clinic"),
      };
      if ([start, end, ...stops].some((q) => q.lat == null || q.lon == null))
        throw new Invalid("Coordinates missing for this trip.");
      const legs = plan(start as Point, stops as Point[], end);
      return {
        legs,
        pickups: pickup,
        metres: legs.reduce((sum, r) => sum + r.metres, 0),
      };
    }
    case "alternatives":
      return { slots: await slots(db, id("patient"), id("doctor"), date()) };
    case "available":
      return {
        doctors: await rows(
          `SELECT d.doctor_id,d.full_name,d.specialty,min(t) first_open_slot
      FROM doctor d JOIN doctor_availability av USING(doctor_id)
      CROSS JOIN LATERAL generate_series(av.available_day+av.start_hour,
        av.available_day+av.end_hour-interval '30 minutes',interval '30 minutes') t
      WHERE d.is_available AND av.available_day=$1 AND av.availability_type='consultation'
      AND NOT EXISTS(SELECT 1 FROM appointment a WHERE lower(coalesce(a.status,''))<>'cancelled' and a.doctor_id=d.doctor_id AND a.scheduled_start<t+interval '30 minutes' AND a.scheduled_end>t)
      GROUP BY d.doctor_id ORDER BY first_open_slot,d.doctor_id`,
          [date()],
        ),
      };
    default:
      throw new Invalid("Unknown operation.");
  }
}
async function handle(req: Request) {
  const reply = (body: unknown, status = 200) =>
    Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
  if (
    !allowed(req) ||
    (process.env.CAREWAY_LOCAL === "1" &&
      !(await transaction(
        async (db) => (await identity(db, req))?.role === "manager",
      )))
  )
    return reply(
      {
        error: "Operator key required. For a local dataset run npm run local.",
      },
      401,
    );
  try {
    if (req.method === "GET")
      return reply(
        await transaction(async (db) => {
          const args = new URL(req.url).searchParams;
          if (args.get("task") === "records") {
            const u = await identity(db, req);
            if (!u?.user_id) throw new Invalid("Login required");
            await db.query(
              "insert into access_log(medical_record_id,user_id,access_type) select medical_record_id,$1,'viewed' from medical_record where patient_id=$2 and not is_diagnosis_secret",
              [u.user_id, args.get("patient")],
            );
          }
          return query(db, args);
        }),
      );
    if (
      req.headers.get("origin") !==
        new URL(req.url).protocol + "//" + req.headers.get("host") ||
      !req.headers.get("content-type")?.startsWith("application/json")
    )
      return reply({ error: "Invalid request origin or content type." }, 403);
    if (
      process.env.CAREWAY_LOCAL !== "1" &&
      process.env.CAREWAY_BOOKING !== "1"
    )
      return reply({ error: "Shared database booking is disabled." }, 403);
    const body = await req.json();
    const patient = positive(body.patient),
      source = positive(body.source),
      doctor = positive(body.doctor);
    const date = day(body.day);
    return reply(
      await transaction(async (db) => {
        const options = await slots(db, patient, source, date);
        if (
          !options.some(
            (r) => r.doctor_id === doctor && r.start_at === body.start,
          )
        )
          throw new Invalid("This slot is no longer available.");
        const result = await db.query(
          `SELECT create_appointment($1,$2,$3::timestamp,$3::timestamp+interval '30 minutes',1,NULL) AS id`,
          [patient, doctor, body.start],
        );
        return result.rows[0];
      }),
      201,
    );
  } catch (e) {
    if (e instanceof Invalid) return reply({ error: e.message }, 400);
    const dbError = e as { code?: string; message?: string };
    if (dbError.code === "23P01" || dbError.code === "P0001")
      return reply(
        {
          error:
            "The booking conflicts with the current schedule. Refresh and choose another time.",
        },
        409,
      );
    console.error(
      "Careway database query failed",
      dbError.code,
      dbError.message?.slice(0, 180),
    );
    return reply(
      {
        error:
          "Query failed. Check the server log, schema and extension setup.",
      },
      500,
    );
  }
}
export { handle as GET, handle as POST };
