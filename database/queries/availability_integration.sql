BEGIN;
SET LOCAL lock_timeout = '4s';
-- Run as table owner during a quiet period. Retain cancelled history.
ALTER TABLE appointment ADD COLUMN IF NOT EXISTS status varchar(24) DEFAULT 'scheduled';
DO $body$
DECLARE c record;
BEGIN
 FOR c IN
   SELECT conname, pg_get_constraintdef(oid) AS def
   FROM pg_constraint WHERE conrelid='appointment'::regclass AND contype='x'
 LOOP
   IF c.def ~ '^EXCLUDE USING gist [(](doctor_id|patient_id|patrol_car_id) WITH =, tsrange[(]scheduled_start, scheduled_end[)] WITH &&[)]$' THEN
     EXECUTE format('ALTER TABLE appointment DROP CONSTRAINT %I, ADD CONSTRAINT %I %s WHERE (coalesce(status,''scheduled'') <> ''cancelled'')', c.conname,c.conname,c.def);
   END IF;
 END LOOP;
END $body$;

CREATE OR REPLACE FUNCTION cw_visits(p_patient int,p_doctor int)
RETURNS TABLE(appointment_id int,patient_id int,patient_name text,doctor_id int,doctor_name text,scheduled_start text,scheduled_end text,patrol_car_id int)
LANGUAGE sql STABLE AS $body$
 SELECT a.appointment_id,a.patient_id,p.full_name::text,a.doctor_id,d.full_name::text,
        to_char(a.scheduled_start,'YYYY-MM-DD HH24:MI'),to_char(a.scheduled_end,'YYYY-MM-DD HH24:MI'),a.patrol_car_id
 FROM appointment a JOIN doctor d USING(doctor_id) JOIN patient p USING(patient_id)
 WHERE ($1::int IS NULL OR a.patient_id=$1) AND ($2::int IS NULL OR a.doctor_id=$2)
 AND a.status IS DISTINCT FROM 'cancelled' ORDER BY a.scheduled_start
$body$;

CREATE OR REPLACE FUNCTION cw_sessions(p_doctor int,p_from date)
RETURNS TABLE(day text,s text,e text,kind text,active boolean)
LANGUAGE sql STABLE AS $body$
 SELECT to_char(a.available_day,'YYYY-MM-DD'),a.start_hour::text,a.end_hour::text,a.availability_type::text,d.is_available
 FROM doctor_availability a JOIN doctor d USING(doctor_id)
 WHERE a.doctor_id=$1::int AND a.available_day BETWEEN $2::date AND $2+6
 ORDER BY a.available_day,a.start_hour
$body$;

CREATE OR REPLACE FUNCTION cw_slots(p_doctor int,p_from date,p_patient int,p_edit int,p_pickup boolean)
RETURNS TABLE(day text,t text,car int)
LANGUAGE sql STABLE AS $body$
 SELECT to_char(x.ts,'YYYY-MM-DD'),to_char(x.ts,'HH24:MI:SS'),vehicle.id
 FROM doctor_availability a JOIN doctor d USING(doctor_id)
 CROSS JOIN LATERAL generate_series(a.available_day+a.start_hour,
   a.available_day+a.end_hour-interval '30 minutes',interval '30 minutes') x(ts)
 LEFT JOIN LATERAL (
   SELECT c.patrol_car_id AS id FROM patrol_car c JOIN operating_schedule o USING(patrol_car_id)
   WHERE $5 AND c.is_available AND o.operation_day=a.available_day AND o.hours_available>=0.5
   AND NOT EXISTS (SELECT FROM appointment b WHERE b.patrol_car_id=c.patrol_car_id
     AND b.appointment_id IS DISTINCT FROM $4 AND b.status IS DISTINCT FROM 'cancelled'
     AND b.scheduled_start<x.ts+interval '30 minutes' AND b.scheduled_end>x.ts)
   ORDER BY c.patrol_car_id LIMIT 1
 ) vehicle ON true
 WHERE a.doctor_id=$1::int AND a.available_day BETWEEN $2::date AND $2+6
 AND d.is_available AND a.availability_type='consultation'
 AND x.ts > (now() AT TIME ZONE 'Asia/Taipei') AND (NOT $5 OR vehicle.id IS NOT NULL)
 AND NOT EXISTS (SELECT FROM appointment b WHERE (b.doctor_id=$1 OR b.patient_id=$3)
   AND b.appointment_id IS DISTINCT FROM $4 AND b.status IS DISTINCT FROM 'cancelled'
   AND b.scheduled_start<x.ts+interval '30 minutes' AND b.scheduled_end>x.ts)
 ORDER BY x.ts
$body$;

CREATE OR REPLACE FUNCTION cw_session_change(p_doctor int,p_day date,p_start time,p_end time,p_kind text,p_weeks int,p_remove boolean)
RETURNS void LANGUAGE plpgsql VOLATILE AS $body$
BEGIN
 PERFORM 1 FROM doctor WHERE doctor_id=$1 FOR UPDATE;
 IF NOT FOUND OR $6 NOT BETWEEN 1 AND 12 OR $2+$3 <= (now() AT TIME ZONE 'Asia/Taipei')
 OR $4<=$3 OR ($5='consultation' AND $4-$3<interval '30 minutes' AND NOT $7)
 THEN RAISE EXCEPTION 'Check doctor, future date and session duration.'; END IF;
 IF $7 THEN
   IF EXISTS (SELECT FROM appointment b WHERE b.doctor_id=$1 AND b.status IS DISTINCT FROM 'cancelled'
     AND b.scheduled_start<$2+$4 AND b.scheduled_end>$2+$3)
   THEN RAISE EXCEPTION 'Move or cancel appointments in this session first.'; END IF;
   DELETE FROM doctor_availability WHERE doctor_id=$1 AND available_day=$2 AND start_hour=$3 AND end_hour=$4 AND availability_type=$5;
   IF NOT FOUND THEN RAISE EXCEPTION 'Session changed. Refresh and retry.'; END IF;
 ELSE
   INSERT INTO doctor_availability(doctor_id,available_day,start_hour,end_hour,availability_type)
   SELECT $1,$2+7*i,$3,$4,$5 FROM generate_series(0,$6-1) AS i;
 END IF;
END $body$;

CREATE OR REPLACE FUNCTION cw_reserve(p_doctor int,p_patient int,p_day date,p_time time,p_edit int,p_pickup boolean)
RETURNS int LANGUAGE plpgsql VOLATILE AS $body$
DECLARE vehicle int; result int;
BEGIN
 PERFORM 1 FROM doctor WHERE doctor_id=$1 FOR UPDATE;
 SELECT s.car INTO vehicle FROM cw_slots($1,$3,$2,$5,$6) s WHERE s.day::date=$3 AND s.t::time=$4;
 IF NOT FOUND THEN RAISE EXCEPTION 'Time unavailable. Refresh and select another slot.'; END IF;
 IF $5 IS NULL THEN
   INSERT INTO appointment(doctor_id,patient_id,scheduled_start,scheduled_end,patrol_car_id,appointment_type,status)
   VALUES($1,$2,$3+$4,$3+$4+interval '30 minutes',vehicle,
     CASE WHEN $6 THEN 'Clinic pickup' ELSE 'Online consultation' END,'scheduled')
   RETURNING appointment_id INTO result;
 ELSE
   UPDATE appointment SET doctor_id=$1,scheduled_start=$3+$4,scheduled_end=$3+$4+interval '30 minutes',
     patrol_car_id=vehicle,
     appointment_type=CASE WHEN $6 THEN 'Clinic pickup' ELSE 'Online consultation' END
   WHERE appointment_id=$5 AND patient_id=$2 AND coalesce(status,'scheduled') IN ('init','scheduled','requested')
   AND scheduled_start>(now() AT TIME ZONE 'Asia/Taipei') RETURNING appointment_id INTO result;
   IF NOT FOUND THEN RAISE EXCEPTION 'This visit cannot be rescheduled.'; END IF;
 END IF;
 RETURN result;
END $body$;

CREATE OR REPLACE FUNCTION cw_cancel(p_id int)
RETURNS void LANGUAGE plpgsql VOLATILE AS $body$
BEGIN
 UPDATE appointment SET status='cancelled' WHERE appointment_id=$1 AND coalesce(status,'scheduled') IN ('init','scheduled','requested')
 AND scheduled_start>(now() AT TIME ZONE 'Asia/Taipei');
 IF NOT FOUND THEN RAISE EXCEPTION 'This visit cannot be cancelled.'; END IF;
END $body$;
COMMIT;
