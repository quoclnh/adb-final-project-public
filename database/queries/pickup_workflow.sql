BEGIN;
SET LOCAL lock_timeout='5s';
-- Pending requests precede the mandatory doctor FK in appointment.
CREATE TABLE IF NOT EXISTS cw_pickup_request(
 request_id int primary key, patient_id int not null references patient,
 symptoms text not null, pickup_address text not null, starts timestamp not null,
 ends timestamp not null, step int not null check(step between 1 and 7), priority int,
 appointment_id int unique references appointment, route_id int unique references route,
 medical_record_id int unique references medical_record, updated_at timestamptz default now());
CREATE TABLE IF NOT EXISTS cw_pickup_stop(
 route_id int references route, stop_no int, place text not null, eta timestamp,
 primary key(route_id,stop_no));

-- Validate the existing team rows before accepting a write.
CREATE OR REPLACE FUNCTION cw_flow1_check()
RETURNS text LANGUAGE sql STABLE AS $body$
 SELECT CASE
 WHEN NOT EXISTS(SELECT FROM patient WHERE patient_id=1 AND full_name ILIKE '%Wang%Yi%Ting%' AND current_address IS NOT NULL)
 THEN 'Check patient 1 and pickup address.'
 WHEN NOT EXISTS(SELECT FROM doctor WHERE doctor_id=1 AND license_number='MD-TW-20101' AND clinic_id=11)
 THEN 'Check doctor 1 and clinic 11.'
 WHEN NOT EXISTS(SELECT FROM appointment WHERE appointment_id=9001 AND patient_id=1 AND doctor_id=1 AND patrol_car_id=1
 AND scheduled_start='2027-01-12 10:00' AND scheduled_end='2027-01-12 11:00')
 THEN 'Check appointment 9001, assigned IDs and Jan 12, 2027 10:00–11:00.'
 WHEN NOT EXISTS(SELECT FROM route WHERE route_id=7001 AND patient_id=1 AND patrol_car_id=1)
 THEN 'Check route 7001 and car 1.'
 WHEN EXISTS(SELECT FROM cw_pickup_request WHERE request_id=9001 AND (patient_id<>1 OR appointment_id IS DISTINCT FROM 9001 OR route_id IS DISTINCT FROM 7001))
 THEN 'A different request already owns 9001.'
 WHEN EXISTS(SELECT FROM appointment WHERE appointment_id=9001 AND lower(status)='completed')
 THEN 'Appointment 9001 is already completed.'
 WHEN EXISTS(SELECT FROM medical_record h WHERE (to_jsonb(h)->>'appointment_id'='9001')
 OR (patient_id=1 AND doctor_id=1 AND diagnosis_datetime BETWEEN '2027-01-12 10:00' AND '2027-01-12 11:00'))
 THEN 'An existing medical record may belong to this visit.'
 WHEN EXISTS(SELECT FROM appointment WHERE appointment_id=9001 AND coalesce(lower(status),'scheduled') NOT IN ('scheduled','init','requested'))
 THEN 'This appointment status is protected.'
 END
$body$;

CREATE OR REPLACE FUNCTION cw_pickup_candidates(p_request int)
RETURNS TABLE(doctor_id int, patrol_car_id int)
LANGUAGE sql STABLE AS $body$
 SELECT DISTINCT d.doctor_id::int,c.patrol_car_id::int
 FROM cw_pickup_request q JOIN patient p ON p.patient_id=q.patient_id
 JOIN area a ON a.area_id=12 AND ST_Covers(a.geographical_area,p.current_location)
 JOIN practices_in pr ON pr.area_id=a.area_id
 JOIN doctor d ON d.doctor_id=pr.doctor_id AND d.is_available AND d.clinic_id=11
 JOIN clinic l ON l.clinic_id=d.clinic_id
 JOIN doctor_availability v ON v.doctor_id=d.doctor_id AND v.available_day=q.starts::date
   AND v.availability_type='consultation' AND v.start_hour<=q.starts::time AND v.end_hour>=q.ends::time
 JOIN covers z ON z.area_id=a.area_id AND z.operation_day=q.starts::date
   AND z.start_hour<=(q.starts-interval '40 minutes')::time AND z.end_hour>=q.ends::time
 JOIN operating_schedule o ON o.patrol_car_id=z.patrol_car_id AND o.operation_day=z.operation_day
 JOIN patrol_car c ON c.patrol_car_id=o.patrol_car_id AND c.is_available
 JOIN crew_member m ON m.patrol_car_id=c.patrol_car_id AND m.is_available AND (m.crew_member_id=401 OR m.full_name ILIKE '%Lin%Chih%Wei%')
 WHERE q.request_id=$1::int AND p.current_address=q.pickup_address
 AND NOT EXISTS(SELECT FROM appointment b WHERE b.status IS DISTINCT FROM 'cancelled'
 AND b.appointment_id IS DISTINCT FROM q.appointment_id AND b.scheduled_start<q.ends
 AND (((b.patient_id=p.patient_id OR b.doctor_id=d.doctor_id) AND b.scheduled_end>q.starts)
 OR (b.patrol_car_id=c.patrol_car_id AND b.scheduled_end>q.starts-interval '40 minutes')))
$body$;

CREATE OR REPLACE FUNCTION cw_pickup_dashboard(p_role text,p_actor int)
RETURNS jsonb LANGUAGE sql STABLE AS $body$
 SELECT jsonb_build_object('step',CASE WHEN lower(a.status)='completed' THEN 7 ELSE coalesce(q.step,0) END,'reason',cw_flow1_check(),'crewId',m.crew_member_id,'symptoms',CASE WHEN $1<>'Admin' THEN q.symptoms END,'address',coalesce(q.pickup_address,p.current_address),
 'patient',p.full_name,'doctor',d.full_name,'crew',m.full_name,'status',a.status,
 'priority',q.priority,'distance',r.distance/1000,'minutes',extract(epoch from r.travel_time)/60,
 'stops',(SELECT jsonb_agg(s.place ORDER BY s.stop_no) FROM cw_pickup_stop s WHERE s.route_id=q.route_id),
 'match',CASE WHEN q.step=2 AND $1='Manager' THEN EXISTS(SELECT FROM cw_pickup_candidates(q.request_id) WHERE doctor_id=1 AND patrol_car_id=1) END,
 'record',CASE WHEN $1 IN ('Doctor','Patient') AND h.medical_record_id IS NOT NULL AND ($1='Doctor' OR NOT h.is_diagnosis_secret)
 THEN jsonb_build_object('diagnosis',h.diagnosis,'treatment',h.treatment_provided) END)
 FROM (SELECT 1) base
 LEFT JOIN patient p ON p.patient_id=1 AND p.full_name ILIKE '%Wang%Yi%Ting%'
 LEFT JOIN cw_pickup_request q ON q.request_id=9001 AND q.patient_id=p.patient_id
 LEFT JOIN doctor d ON d.doctor_id=1 AND d.license_number='MD-TW-20101'
 LEFT JOIN LATERAL (SELECT * FROM crew_member WHERE patrol_car_id=1 AND (crew_member_id=401 OR full_name ILIKE '%Lin%Chih%Wei%') ORDER BY is_available DESC,crew_member_id=401 DESC LIMIT 1) m ON true
 LEFT JOIN appointment a ON a.appointment_id=9001 AND a.patient_id=p.patient_id AND a.doctor_id=d.doctor_id AND a.patrol_car_id=1
 LEFT JOIN route r ON r.route_id=7001 AND r.patient_id=p.patient_id AND r.patrol_car_id=1
 LEFT JOIN medical_record h ON h.medical_record_id=q.medical_record_id AND h.patient_id=p.patient_id AND h.doctor_id=d.doctor_id
 WHERE ($1 IN ('Patient','Doctor') AND $2=1) OR $1 IN ('Manager','Admin')
$body$;

CREATE OR REPLACE FUNCTION cw_pickup_action(p_role text,p_actor int,p_action text,p_data jsonb)
RETURNS void LANGUAGE plpgsql VOLATILE AS $body$
DECLARE q cw_pickup_request%rowtype; rec int; problem text;
BEGIN
 PERFORM 1 FROM patient WHERE patient_id=1 FOR UPDATE;
 PERFORM 1 FROM appointment WHERE appointment_id=9001 FOR UPDATE;
 PERFORM 1 FROM route WHERE route_id=7001 FOR SHARE;
 problem:=cw_flow1_check();
 IF problem IS NOT NULL THEN RAISE EXCEPTION '%',problem; END IF;
 SELECT * INTO q FROM cw_pickup_request WHERE request_id=9001 FOR UPDATE;
 IF $1='Patient' AND $2=1 AND $3='request' AND q.step IS NULL AND $4->>'slot'='2027-01-12T10:00' AND length(btrim($4->>'symptoms')) BETWEEN 1 AND 500 THEN
   INSERT INTO cw_pickup_request(request_id,patient_id,symptoms,pickup_address,starts,ends,step,appointment_id,route_id)
   SELECT 9001,1,trim($4->>'symptoms'),current_address,'2027-01-12 10:00','2027-01-12 11:00',1,9001,7001
   FROM patient WHERE patient_id=1 AND current_address=$4->>'address';
   IF NOT FOUND THEN RAISE EXCEPTION 'Check the patient pickup address.'; END IF;
   RETURN;
 END IF;
 IF q.step>=3 THEN
   PERFORM 1 FROM appointment WHERE appointment_id=q.appointment_id AND patient_id=1 AND doctor_id=1
   AND patrol_car_id=1 AND scheduled_start=q.starts AND scheduled_end=q.ends AND lower(status)='scheduled' FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'Appointment changed or is no longer scheduled.'; END IF;
 END IF;
 IF $1='Manager' AND $3='review' AND q.step=1 AND $4->>'priority'='NORMAL' THEN
   UPDATE cw_pickup_request SET priority=1 WHERE request_id=9001;
 ELSIF $1='Manager' AND $3='assign' AND q.step=2 THEN
   PERFORM 1 FROM doctor WHERE doctor_id=1 FOR UPDATE;
   PERFORM 1 FROM patrol_car WHERE patrol_car_id=1 FOR UPDATE;
   IF NOT EXISTS(SELECT FROM cw_pickup_candidates(9001) WHERE doctor_id=1 AND patrol_car_id=1)
   THEN RAISE EXCEPTION 'Assignment unavailable. Check coverage, staff and bookings.'; END IF;
   UPDATE appointment SET priority=q.priority,status='scheduled' WHERE appointment_id=9001;
   INSERT INTO cw_pickup_stop VALUES(7001,1,q.pickup_address,'2027-01-12 09:45'),(7001,2,'Da''an Community Clinic',NULL)
   ON CONFLICT DO NOTHING;
 ELSIF ($1='Manager' AND $3='approve' AND q.step=3) OR ($1='Admin' AND $3='pickup' AND q.step=4)
 OR ($1='Admin' AND $3='arrive' AND q.step=5) THEN NULL;
 ELSIF $1='Doctor' AND $2=1 AND $3='finish' AND q.step=6
 AND length(trim($4->>'diagnosis')) BETWEEN 1 AND 500 AND length(trim($4->>'treatment')) BETWEEN 1 AND 500 THEN
   IF EXISTS(SELECT FROM pg_attribute WHERE attrelid='medical_record'::regclass AND attname='appointment_id' AND NOT attisdropped) THEN
     EXECUTE 'INSERT INTO medical_record(appointment_id,patient_id,doctor_id,symptoms,diagnosis,treatment_provided,diagnosis_datetime,is_remote,retention_end_date)
     VALUES(9001,1,1,$1,$2,$3,$4,false,($4+interval ''7 years'')::date) RETURNING medical_record_id'
     INTO rec USING q.symptoms,trim($4->>'diagnosis'),trim($4->>'treatment'),q.ends;
   ELSE
   INSERT INTO medical_record(patient_id,doctor_id,symptoms,diagnosis,treatment_provided,diagnosis_datetime,is_remote,retention_end_date)
   VALUES(1,1,q.symptoms,trim($4->>'diagnosis'),trim($4->>'treatment'),q.ends,false,(q.ends+interval '7 years')::date)
   RETURNING medical_record_id INTO rec;
   END IF;
   UPDATE cw_pickup_request SET medical_record_id=rec WHERE request_id=9001;
   UPDATE appointment SET status='completed' WHERE appointment_id=9001;
 ELSE RAISE EXCEPTION 'Check role, current step and required fields.'; END IF;
 UPDATE cw_pickup_request SET step=step+1,updated_at=now() WHERE request_id=9001;
END $body$;
CREATE OR REPLACE FUNCTION cw_visit_status(p_patient int,p_doctor int)
RETURNS TABLE(appointment_id int,patient_id int,patient_name text,doctor_id int,doctor_name text,scheduled_start text,scheduled_end text,patrol_car_id int,status text)
LANGUAGE sql STABLE AS $body$
 SELECT v.*,a.status::text FROM cw_visits($1::int,$2::int) v JOIN appointment a USING(appointment_id)
 WHERE v.appointment_id<>9001 OR lower(a.status)='completed' OR cw_flow1_check() IS NOT NULL OR EXISTS(SELECT FROM cw_pickup_request q WHERE q.appointment_id=9001 AND step>=3)
 ORDER BY v.scheduled_start
$body$;
COMMIT;
