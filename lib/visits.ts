import { sql } from "./database";
export async function visits(
  q: any,
  one: any,
  run: any,
  u: any,
  x: any,
  check: any,
) {
  const { action: a, appointment_id: id } = x,
    { doctor_id: d, patient_id: p } = u;
  const patient = p || x.patient_id;
  const staff = !d && !p;
  let visit: any;
  if (
    [
      "assign",
      "cancel",
      "consent",
      "status",
      "alternatives",
      "replace",
      "retime",
      "move",
    ].includes(a)
  ) {
    visit = await one(
      "select * from appointment where appointment_id=$1 for update",
      [id],
    );
    check(
      visit && (!p || visit.patient_id === p) && (!d || visit.doctor_id === d),
    );
    check(
      !["completed", "cancelled"].includes(visit.status?.toLowerCase()),
      "This appointment is closed.",
    );
  }
  if (a === "assign") {
    check(staff);
    check(
      await one(
        `select 1 from patrol_car pc join operating_schedule os using(patrol_car_id) join covers cv using(patrol_car_id,operation_day) join area ar using(area_id) join patient p on ST_Covers(ar.geographical_area,p.current_location) where pc.patrol_car_id=$1 and pc.is_available and p.patient_id=$2 and os.operation_day=$3::timestamp::date and cv.start_hour<=$3::timestamp::time and cv.end_hour>=$4::timestamp::time`,
        [x.car, visit.patient_id, visit.scheduled_start, visit.scheduled_end],
      ),
      "Check coverage and operating schedule for this pickup.",
    );
    await q("update appointment set patrol_car_id=$1 where appointment_id=$2", [
      x.car,
      id,
    ]);
  }
  if (a === "consent") {
    check(p && x.agree === "yes", "Confirm consent before continuing.");
    await q(
      "insert into agreement(appointment_id,kind,signer) select $1,$2,full_name from patient where patient_id=$3",
      [id, x.kind, p],
    );
    await q(
      "insert into consent select m.medical_record_id,g.kind,g.signer,g.agreed from medical_record m join agreement g using(appointment_id) where g.appointment_id=$1 on conflict do nothing",
      [id],
    );
  }
  if (a === "cancel") {
    check(!d);
    check(
      !(await one("select 1 from medical_record where appointment_id=$1", [
        id,
      ])),
      "This consultation already has a medical record.",
    );
    await q(
      "update appointment set status='Cancelled' where appointment_id=$1",
      [id],
    );
  }
  if (a === "status") {
    check(
      !p &&
        ["Requested", "Scheduled", "In progress", "Completed"].includes(
          x.status,
        ),
    );
    await q(
      "update appointment set priority=$2,status=$3 where appointment_id=$1",
      [id, x.priority, x.status],
    );
  }
  if (
    ["slots", "alternatives", "book", "replace", "retime", "move"].includes(a)
  ) {
    check(!d);
    const source = visit?.doctor_id;
    let list;
    if (source && !["retime", "move"].includes(a)) {
      const ids = (
        await q(sql("graph").replace("SOURCE_DOCTOR", String(Number(source))))
      ).map((r: any) => r.doctor_id);
      list = await q(sql("alternatives"), [
        source,
        visit.patient_id,
        x.day,
        ids,
      ]);
    } else
      list = await q(
        `select d.doctor_id,d.full_name,d.specialty,d.clinic_id,t start_at
 from doctor d join doctor_availability av using(doctor_id)
 cross join lateral generate_series(available_day+start_hour,available_day+end_hour-interval '30 minutes', interval '30 minutes') t
 where d.is_available and availability_type='consultation' and available_day=$1::date and ($2::int is null or d.doctor_id=$2)
 and not exists(select from appointment a where (a.doctor_id=d.doctor_id or patient_id=$3) and lower(coalesce(status,''))<>'cancelled' and scheduled_start<t+interval '30 minutes' and scheduled_end>t)
 order by t,d.doctor_id`,
        [x.day, source || x.doctor_id || null, visit?.patient_id || patient],
      );
    if (["slots", "alternatives", "retime"].includes(a)) return { slots: list };
    check(
      list.some((s: any) => s.doctor_id === +x.chosen && s.start_at === x.when),
      "This time is no longer available.",
    );
    if (source) {
      check(
        !(await one("select from medical_record where appointment_id=$1", [
          id,
        ])),
        "This consultation has a record.",
      );
      await q(
        "update appointment set status='Cancelled' where appointment_id=$1",
        [id],
      );
    }
    let car = null;
    if (x.mode === "Pickup") {
      const available = await one(
        `select pc.patrol_car_id from patrol_car pc join operating_schedule os using(patrol_car_id)
 join covers cv using(patrol_car_id,operation_day) join area ar using(area_id) join patient p on ST_Covers(ar.geographical_area,p.current_location)
 where pc.is_available and p.patient_id=$1 and os.operation_day=$2::timestamp::date and cv.start_hour<=$2::timestamp::time and cv.end_hour>=($2::timestamp+interval '30 minutes')::time
 and not exists(select from appointment a where a.patrol_car_id=pc.patrol_car_id and lower(coalesce(status,''))<>'cancelled' and scheduled_start<$2::timestamp+interval '30 minutes' and scheduled_end>$2::timestamp)
 order by pc.current_location <-> p.current_location limit 1`,
        [visit?.patient_id || patient, x.when],
      );
      check(
        available,
        "No car covers this patient at that time. Check the location or choose another slot.",
      );
      car = available.patrol_car_id;
    } else check(x.mode === "Online");
    const row = await one(
      "select create_appointment($1,$2,$3::timestamp,$3::timestamp+interval '30 minutes',$4,$5) id",
      [
        visit?.patient_id || patient,
        x.chosen,
        x.when,
        visit?.priority || 1,
        car,
      ],
    );
    await q(
      "update appointment set status='Scheduled' where appointment_id=$1",
      [row.id],
    );
    return {
      booking: [
        { appointment_id: row.id, mode: x.mode, car, scheduled_start: x.when },
      ],
    };
  }
  const appointments = await q(
    `select a.appointment_id,a.patient_id,p.full_name patient,a.doctor_id,d.full_name doctor,a.scheduled_start,a.scheduled_end,a.priority,coalesce(a.status,'Scheduled') status,a.patrol_car_id,case when a.patrol_car_id is null then 'Online' else 'Pickup' end mode,
 (select string_agg(kind,', ') from agreement where appointment_id=a.appointment_id) consent from appointment a join patient p using(patient_id) join doctor d using(doctor_id)
 where ($1::int is null or a.patient_id=$1) and ($2::int is null or a.doctor_id=$2) order by a.scheduled_start desc`,
    [p || null, d || null],
  );
  return { appointments };
}
