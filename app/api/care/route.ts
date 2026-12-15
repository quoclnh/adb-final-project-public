import { classroomCode } from "@/scripts/demo-code.mjs";
import { transaction, spatial, cursor } from "@/lib/database";
import { identity, token, digest, hash, equal } from "@/lib/session";
import { randomBytes } from "node:crypto";
import queries from "@/lib/spatial.json";
import { trips } from "@/lib/trips";
import { clinical } from "@/lib/clinical";
import { dispatch } from "@/lib/dispatch";
import { visits } from "@/lib/visits";
function check(value: any, message = "You do not have access to this item.") {
  if (!value) throw Error(message);
}
const errors: Record<string, string> = {
  "23505": "This entry already exists.",
  "23503": "Check the linked ID or schedule.",
  "23514": "Check required fields and time ranges.",
  "23P01": "This time overlaps another booking or schedule.",
};
export async function POST(req: Request) {
  let cookie = "";
  try {
    check(
      process.env.CAREWAY_LOCAL === "1" &&
        /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(
          req.headers.get("host") || "",
        ) &&
        req.headers.get("origin") === "http://" + req.headers.get("host") &&
        req.headers.get("content-type") === "application/json",
    );
    check(
      +(req.headers.get("content-length") || 0) < 8000000,
      "Maximum file size is 5 MB.",
    );
    const x = await req.json(),
      a = x.action;
    const data = await transaction(async (db) => {
      const q = async (s: string, args: any[] = []) =>
        (await db.query(s, args)).rows;
      const one = async (s: string, args: any[] = []) => (await q(s, args))[0];
      if (a === "logout") {
        await q("delete from portal_session where token=$1", [token(req)]);
        cookie = "cw=; Max-Age=0";
        return {};
      }
      if (a === "signup") {
        check(!["care.manager", "care.dispatch"].includes(x.username));
        check(
          !/^(patient|doctor)[0-9]+$/.test(x.username) &&
            typeof x.password === "string" &&
            x.password.length >= 10 &&
            x.username?.trim() &&
            x.name?.trim(),
          "Enter a name, username and password with at least 10 characters.",
        );
        const p = await one(
          "insert into patient(full_name,identity_number,date_of_birth) values($1,$2,$3) returning patient_id",
          [x.name, x.identity, x.birth],
        );
        await q(
          "insert into app_user(username,password_hash,local_hash,user_role,patient_id) values($1,'disabled',$2,'patient',$3)",
          [x.username, hash(x.password), p.patient_id],
        );
      }
      if (["login", "signup"].includes(a)) {
        const alias = /^(patient|doctor)(\d+)$/.exec(x.username);
        const user = await one(
          "select * from app_user where is_active and " +
            (alias
              ? alias[1] === "patient"
                ? "patient_id"
                : "doctor_id"
              : "username") +
            "=$1",
          [alias ? alias[2] : x.username],
        );
        check(
          user &&
            typeof x.password === "string" &&
            (user.local_hash
              ? equal(
                  user.local_hash,
                  hash(x.password, user.local_hash.split(":")[0]),
                )
              : process.env.CAREWAY_SAMPLE &&
                equal(
                  classroomCode(
                    process.env.CAREWAY_SAMPLE,
                    user.patient_id
                      ? "patient" + user.patient_id
                      : user.doctor_id
                        ? "doctor" + user.doctor_id
                        : user.username,
                  ),
                  x.password,
                )),
          "Check your username and password.",
        );
        const id = randomBytes(32).toString("hex");
        await q(
          "insert into portal_session values($1,$2,now()+interval '8 hours')",
          [digest(id), user.user_id],
        );
        cookie = "cw=" + id + "; Max-Age=28800";
        return { signed: true };
      }
      const u = await identity(db, req);
      if (a === "me") return { user: u || null };
      check(u, "Please sign in again.");
      const { role, user_id: uid, patient_id: p, doctor_id: d } = u,
        staff = ["admin", "manager"].includes(role);
      const patient = p || x.patient_id;
      const run = (name: string, args: any[]) =>
        cursor(
          db,
          "select " +
            name +
            "(" +
            args.map((_, i) => "$" + (i + 1)).join(",") +
            ")",
          args,
        );
      if (a === "password") {
        check(x.password?.length >= 10, "Use at least 10 characters.");
        await q("update app_user set local_hash=$1 where user_id=$2", [
          hash(x.password),
          uid,
        ]);
        await q("delete from portal_session where uid=$1 and token<>$2", [
          uid,
          token(req),
        ]);
        return {};
      }
      if (a === "classCode") {
        check(role === "manager");
        const account = await one(
          "select username,patient_id,doctor_id from app_user where user_id=$1 and is_active and local_hash is null",
          [x.user_id],
        );
        check(
          account,
          "Only active classroom accounts without personal passwords have a sign-in code.",
        );
        const name = account.patient_id
          ? "patient" + account.patient_id
          : account.doctor_id
            ? "doctor" + account.doctor_id
            : account.username;
        return {
          classroom: [
            {
              username: name,
              code: classroomCode(process.env.CAREWAY_SAMPLE, name),
            },
          ],
        };
      }
      if (a === "accounts" || a === "toggle") {
        check(role === "manager");
        if (a === "toggle") {
          check(+x.user_id !== uid);
          await q(
            "update app_user set is_active=not is_active where user_id=$1",
            [x.user_id],
          );
          await q("delete from portal_session where uid=$1", [x.user_id]);
        }
        return {
          accounts: await q(
            "select user_id,username,user_role,manager,patient_id,doctor_id,is_active from app_user order by user_id",
          ),
        };
      }
      if (a === "directory") {
        if (d)
          return {
            patients: await q(
              "select distinct p.patient_id,p.full_name from patient p join appointment a using(patient_id) where doctor_id=$1 order by 1",
              [d],
            ),
          };
        check(staff);
        return {
          patients: await q(
            "select patient_id,full_name,contact_phone,current_address from patient order by 1",
          ),
          doctors: await q("select * from doctor order by 1"),
          clinics: await q(
            "select clinic_id,clinic_name,clinic_address from clinic order by 1",
          ),
        };
      }
      if (
        [
          "profile",
          "editProfile",
          "location",
          "removeLocation",
          "condition",
          "treatment",
          "changeTreatment",
        ].includes(a)
      ) {
        if (d)
          check(
            await one(
              "select 1 from appointment where patient_id=$1 and doctor_id=$2",
              [patient, d],
            ),
          );
        check(role !== "admin");
        if (a === "editProfile") {
          check(p);
          await q(
            "update patient set contact_phone=$2,contact_email=$3,current_address=$4,emergency_contact_name=$5,emergency_contact_phone=$6,current_location=coalesce(ST_SetSRID(ST_MakePoint($7,$8),4326),current_location) where patient_id=$1",
            [
              p,
              x.phone,
              x.email,
              x.address,
              x.contact,
              x.emergency,
              x.lon || null,
              x.lat || null,
            ],
          );
        }
        if (a === "location") {
          check(p);
          await q(
            "insert into emergency_location values($1,$2,ST_SetSRID(ST_MakePoint($3,$4),4326)) on conflict(patient_id,location_no) do update set location=excluded.location",
            [p, x.location_no, x.lon, x.lat],
          );
        }
        if (a === "removeLocation") {
          check(p);
          await q(
            "delete from emergency_location where patient_id=$1 and location_no=$2",
            [p, x.location_no],
          );
        }
        if (a === "condition") {
          check(d);
          await q(
            "insert into diagnosed_with(patient_id,disease_id) values($1,$2)",
            [patient, x.disease_id],
          );
        }
        if (a === "treatment") {
          check(d);
          await q(
            "insert into treatment(patient_id,treatment_name) values($1,$2)",
            [patient, x.treatment],
          );
        }
        if (a === "changeTreatment") {
          check(d);
          await q(
            "update treatment set treatment_name=$3,is_ongoing=$4 where patient_id=$1 and treatment_id=$2",
            [patient, x.treatment_id, x.treatment, x.ongoing],
          );
        }
        const profile = await run("get_patient_profile", [patient]);
        if (!profile.length) throw Error("Patient not found.");
        Object.assign(
          profile[0],
          await one(
            "select medical_history,ST_X(current_location) lon,ST_Y(current_location) lat from patient where patient_id=$1",
            [patient],
          ),
        );
        delete profile[0].current_location;
        return {
          profile,
          conditions: await run("get_patient_conditions", [patient]),
          treatments: await run("get_patient_treatments", [patient]),
          locations: await q(
            "select location_no,ST_X(location) lon,ST_Y(location) lat from emergency_location where patient_id=$1",
            [patient],
          ),
          clinics: await q(spatial("nearest_clinics"), [patient, 5]),
          areas: await q(spatial("area_containing_patient"), [patient]),
          ...(d
            ? { diseases: await q("select * from disease order by 1") }
            : {}),
        };
      }
      if (["practice", "schedule"].includes(a)) {
        check(d);
        if (a === "schedule") {
          check([1, 4, 8, 12].includes(+x.weeks));
          await q(
            "insert into doctor_availability(doctor_id,available_day,start_hour,end_hour,availability_type) select $1,$2::date+7*i,$3,$4,$5 from generate_series(0,$6::int-1) i on conflict(doctor_id,available_day,start_hour) do update set end_hour=excluded.end_hour,availability_type=excluded.availability_type",
            [d, x.day, x.start, x.end, x.kind, x.weeks],
          );
        }
        return {
          practice: await q(
            "select d.*,c.clinic_name,c.clinic_address from doctor d join clinic c using(clinic_id) where doctor_id=$1",
            [d],
          ),
          areas: await q(
            "select area_id from practices_in where doctor_id=$1",
            [d],
          ),
          sessions: await run("get_doctor_availability", [d, x.day, x.until]),
        };
      }
      if (
        [
          "appointments",
          "consent",
          "slots",
          "book",
          "cancel",
          "status",
          "alternatives",
          "retime",
          "move",
          "replace",
          "assign",
        ].includes(a)
      )
        return visits(q, one, run, u, x, check);
      if (
        [
          "records",
          "createRecord",
          "editRecord",
          "release",
          "upload",
          "verify",
          "download",
          "audit",
          "agreeRecord",
        ].includes(a)
      )
        return clinical(q, one, u, x, check);
      check(staff);
      if (a === "spatial") {
        check(Object.hasOwn(queries, x.name));
        return {
          [x.name]: await q(
            spatial(x.name),
            queries[x.name].map((k: string) => x[k] || null),
          ),
        };
      }
      if (["groups", "plan", "savePlan", "plans"].includes(a))
        return trips(q, x, uid);
      return dispatch(q, x);
    });
    return Response.json(data, {
      headers: {
        "Cache-Control": "no-store",
        ...(cookie
          ? { "Set-Cookie": cookie + "; HttpOnly; SameSite=Strict; Path=/" }
          : {}),
      },
    });
  } catch (e: any) {
    if (e.code) console.error(e.code, e.message);
    return Response.json(
      {
        error:
          errors[e.code] ||
          (e.code && e.code !== "P0001"
            ? "Check the submitted fields and dates."
            : e.message),
      },
      { status: 400 },
    );
  }
}
