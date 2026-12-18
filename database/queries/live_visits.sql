BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL search_path=public;
DO $check$
BEGIN
 IF NOT EXISTS (SELECT FROM pg_extension WHERE extname='age') THEN RAISE EXCEPTION 'Apache AGE is required. Ask the team database owner to install and populate healthcare_graph.'; END IF;
 IF NOT EXISTS (SELECT FROM ag_catalog.ag_graph WHERE name='healthcare_graph') THEN RAISE EXCEPTION 'Missing healthcare_graph. Run the team graph setup and population first.'; END IF;
 IF to_regprocedure('public.cw_visits(integer,integer)') IS NULL OR to_regprocedure('public.cw_reserve(integer,integer,date,time without time zone,integer,boolean)') IS NULL THEN RAISE EXCEPTION 'Install the previous availability migration first.'; END IF;
END $check$;
-- Reuse the team functions. Install only missing definitions from quoclnh/adb-final-project-public/database/queries.
DO $install$
BEGIN
 IF to_regprocedure('public.area_containing_patient(integer)') IS NULL THEN
 EXECUTE $definition$CREATE FUNCTION area_containing_patient(p_patient_id int)
RETURNS TABLE (area_id int, area_boundary_geojson text, patient_id int, patient_lat double precision, patient_lon double precision)
LANGUAGE sql STABLE AS $body$
SELECT q.area_id::int AS area_id, q.area_boundary_geojson::text AS area_boundary_geojson, q.patient_id::int AS patient_id, q.patient_lat::double precision AS patient_lat, q.patient_lon::double precision AS patient_lon
FROM (
    SELECT a.area_id,
           ST_AsGeoJSON(ST_Boundary(a.geographical_area)) AS area_boundary_geojson,
           p.patient_id,
           ST_Y(p.current_location) AS patient_lat,
           ST_X(p.current_location) AS patient_lon
    FROM patient p
    JOIN area a ON ST_Covers(a.geographical_area, p.current_location)
    WHERE p.patient_id = $1::int
    ORDER BY a.area_id
) q;
$body$;$definition$;
 END IF;
END $install$;
DO $install$
BEGIN
 IF to_regprocedure('public.distance_patient_car(integer,integer)') IS NULL THEN
 EXECUTE $definition$CREATE FUNCTION distance_patient_car(p_patient_id int, p_patrol_car_id int)
RETURNS TABLE (patient_id int, patrol_car_id int, distance_m double precision)
LANGUAGE sql STABLE AS $body$
SELECT q.patient_id::int AS patient_id, q.patrol_car_id::int AS patrol_car_id, q.distance_m::double precision AS distance_m
FROM (
    SELECT p.patient_id, pc.patrol_car_id,
           ROUND(ST_Distance(p.current_location::geography, pc.current_location::geography)) AS distance_m
    FROM patient p, patrol_car pc
    WHERE p.patient_id = $1::int AND pc.patrol_car_id = $2::int
) q;
$body$;$definition$;
 END IF;
END $install$;
DO $install$
BEGIN
 IF to_regprocedure('public.find_doctor_car_combinations(integer,text,time without time zone)') IS NULL THEN
 EXECUTE $definition$CREATE FUNCTION public.find_doctor_car_combinations(
    p_area_id INTEGER,
    p_operation_day TEXT,
    p_requested_time TIME
)
RETURNS TABLE (
    doctor_id ag_catalog.agtype,
    specialty ag_catalog.agtype,
    patrol_car_id ag_catalog.agtype,
    area_id ag_catalog.agtype
)
LANGUAGE plpgsql
STABLE
SET search_path = ag_catalog, public
AS $function$
DECLARE
v_params ag_catalog.agtype;
BEGIN
    IF p_operation_day NOT IN (
        'MONDAY', 'TUESDAY', 'WEDNESDAY',
        'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'
    ) THEN
        RAISE EXCEPTION 'Invalid operation day: %', p_operation_day;
END IF;

    v_params := jsonb_build_object(
        'area_id', p_area_id,
        'operation_day', p_operation_day,
        'requested_time', to_char(p_requested_time, 'HH24:MI:SS')
    )::TEXT::ag_catalog.agtype;

RETURN QUERY
SELECT *
FROM ag_catalog.cypher('healthcare_graph', $cypher$
    MATCH (d:Doctor)-[:PRACTICES_IN]->(area:Area)
    <-[coverage:SERVES_AREA]-(car:PatrolCar)
    WHERE area.area_id = $area_id
    AND coverage.operation_day = $operation_day
    AND coverage.start_hour <= $requested_time
    AND coverage.end_hour > $requested_time
    RETURN DISTINCT
    d.doctor_id,
                       d.specialty,
                       car.patrol_car_id,
                       area.area_id
                           ORDER BY d.doctor_id, car.patrol_car_id
                           $cypher$, v_params)
    AS (
        doctor_id ag_catalog.agtype,
        specialty ag_catalog.agtype,
        patrol_car_id ag_catalog.agtype,
        area_id ag_catalog.agtype
    );
END;
$function$;$definition$;
 END IF;
END $install$;

-- Preserve existing appointment rows. Absence of a car is independent of visit mode.
CREATE TABLE IF NOT EXISTS cw_visit_detail(
 appointment_id int PRIMARY KEY REFERENCES appointment ON DELETE CASCADE,
 pickup boolean NOT NULL, symptoms text NOT NULL DEFAULT '',
 stage text NOT NULL CHECK(stage IN ('waiting','assigned','approved','transport','arrived','online','completed')),
 route_id int REFERENCES route, record_id int UNIQUE REFERENCES medical_record,
 changed_at timestamptz NOT NULL DEFAULT clock_timestamp());
-- Consent is pending until the corresponding consultation creates its record.
CREATE TABLE IF NOT EXISTS cw_visit_consent(
 appointment_id int REFERENCES appointment ON DELETE CASCADE,
 consent_type text CHECK(consent_type IN ('diagnosis','recording')),
 agreed_by text NOT NULL, agreed_at timestamp NOT NULL,
 PRIMARY KEY(appointment_id,consent_type));
CREATE OR REPLACE FUNCTION cw_consent(p_patient int,p_visit int,p_type text)
RETURNS void LANGUAGE plpgsql VOLATILE AS $body$
BEGIN
 PERFORM 1 FROM appointment WHERE appointment_id=$2 AND patient_id=$1
 AND coalesce(lower(status),'scheduled') IN ('scheduled','init','requested') FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Visit is not active.'; END IF;
 INSERT INTO cw_visit_consent SELECT $2,$3,full_name,clock_timestamp() AT TIME ZONE 'Asia/Taipei'
 FROM patient WHERE patient_id=$1 ON CONFLICT DO NOTHING;
END $body$;
CREATE OR REPLACE FUNCTION cw_log_record_view(p_role text,p_actor int,p_record int)
RETURNS void LANGUAGE plpgsql VOLATILE AS $body$
DECLARE uid int;
BEGIN
 SELECT u.user_id INTO uid FROM app_user u JOIN medical_record m ON m.medical_record_id=$3
 WHERE u.is_active AND (($1='Patient' AND m.patient_id=$2 AND u.patient_id=$2 AND NOT m.is_diagnosis_secret)
 OR ($1='Doctor' AND m.doctor_id=$2 AND u.doctor_id=$2));
 IF uid IS NOT NULL THEN
  INSERT INTO access_log(medical_record_id,access_type,user_id) VALUES($3,'viewed',uid);
 END IF;
END $body$;
CREATE OR REPLACE FUNCTION cw_log_list()
RETURNS TABLE(record_id int,actor text,action text,viewed_at text)
LANGUAGE sql STABLE AS $body$
 SELECT l.medical_record_id,u.username::text,l.access_type::text,
        to_char(l.accessed_at AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Taipei','YYYY-MM-DD HH24:MI:SS')
 FROM access_log l JOIN app_user u USING(user_id) ORDER BY l.accessed_at DESC LIMIT 300
$body$;

-- Keep existing assignments. Never create fake bookings or overwrite a completed visit.
INSERT INTO cw_visit_detail(appointment_id,pickup,stage)
 SELECT appointment_id,patrol_car_id IS NOT NULL,CASE WHEN patrol_car_id IS NULL THEN 'online' ELSE 'assigned' END
 FROM appointment WHERE coalesce(lower(status),'scheduled') IN ('init','requested','scheduled')
 AND scheduled_end > now() AT TIME ZONE 'Asia/Taipei' ON CONFLICT DO NOTHING;
DO $body$
BEGIN
 IF to_regclass('public.cw_pickup_request') IS NOT NULL THEN
  INSERT INTO cw_visit_detail(appointment_id,pickup,stage,route_id,record_id,symptoms)
  SELECT q.appointment_id,true,CASE q.step WHEN 7 THEN 'completed' WHEN 6 THEN 'arrived' WHEN 5 THEN 'transport'
    WHEN 4 THEN 'approved' ELSE 'assigned' END,q.route_id,q.medical_record_id,q.symptoms
  FROM cw_pickup_request q JOIN appointment a USING(appointment_id) WHERE q.step>=3 AND q.patient_id=a.patient_id AND (q.step=7 OR lower(a.status)='scheduled')
  ON CONFLICT(appointment_id) DO UPDATE SET route_id=excluded.route_id,record_id=excluded.record_id,
   stage=excluded.stage,symptoms=excluded.symptoms WHERE cw_visit_detail.stage='assigned' AND cw_visit_detail.route_id IS NULL;
 END IF;
END $body$;

CREATE OR REPLACE FUNCTION cw_live_calendar(p_patient int,p_doctor int)
RETURNS TABLE(appointment_id int,patient_id int,patient_name text,doctor_id int,doctor_name text,scheduled_start text,scheduled_end text,patrol_car_id int,status text,pickup boolean,stage text,priority int,address text,clinic text,route_id int,symptoms text,changed_at text,consents text[])
LANGUAGE sql STABLE AS $body$
 SELECT v.*,a.status::text,coalesce(x.pickup,a.patrol_car_id IS NOT NULL),
 CASE WHEN lower(a.status)='completed' THEN 'completed' ELSE x.stage END,a.priority,
 CASE WHEN coalesce(x.pickup,a.patrol_car_id IS NOT NULL) THEN p.current_address END,l.clinic_address,x.route_id,
 CASE WHEN $2=a.doctor_id OR $1=a.patient_id THEN x.symptoms END,x.changed_at::text,ARRAY(SELECT t.consent_type FROM cw_visit_consent t WHERE t.appointment_id=v.appointment_id)
 FROM cw_visits($1::int,$2::int) v JOIN appointment a USING(appointment_id)
 JOIN patient p ON p.patient_id=a.patient_id JOIN doctor d ON d.doctor_id=a.doctor_id
 JOIN clinic l ON l.clinic_id=d.clinic_id LEFT JOIN cw_visit_detail x ON x.appointment_id=a.appointment_id
 ORDER BY x.changed_at DESC NULLS LAST,a.scheduled_start DESC
$body$;

CREATE OR REPLACE FUNCTION cw_book_visit(p_doctor int,p_patient int,p_day date,p_start time,p_edit int,p_pickup boolean,p_minutes int,p_symptoms text)
RETURNS int LANGUAGE plpgsql VOLATILE AS $body$
DECLARE result int;
BEGIN
 IF $7 NOT IN (30,60) OR $7 IS NULL OR length($8)>2000 OR $6 IS NULL THEN RAISE EXCEPTION 'Invalid duration or symptoms.'; END IF;
 PERFORM 1 FROM doctor WHERE doctor_id=$1 FOR UPDATE;
 IF $5 IS NOT NULL THEN
   PERFORM 1 FROM appointment WHERE appointment_id=$5 AND patient_id=$2 FOR UPDATE;
   IF NOT FOUND OR EXISTS(SELECT FROM cw_visit_detail WHERE appointment_id=$5 AND stage IN ('transport','arrived','completed'))
   THEN RAISE EXCEPTION 'Visit cannot be rescheduled.'; END IF;
 END IF;
 IF $6 AND NOT EXISTS(SELECT FROM patient WHERE patient_id=$2 AND current_location IS NOT NULL AND nullif(trim(current_address),'') IS NOT NULL)
 THEN RAISE EXCEPTION 'Save the patient pickup address and location first.'; END IF;
 -- Reuse the availability checks with automatic vehicle selection disabled.
 IF $5 IS NOT NULL THEN DELETE FROM cw_visit_consent WHERE appointment_id=$5; END IF;
 result:=cw_reserve($1,$2,$3,$4,$5,false);
 IF $7=60 THEN
   IF NOT EXISTS(SELECT FROM doctor_availability WHERE doctor_id=$1 AND available_day=$3 AND start_hour<=$4
      AND $3+end_hour >= $3+$4+interval '1 hour' AND availability_type='consultation')
   THEN RAISE EXCEPTION 'Choose a full hour within one consultation session.'; END IF;
   UPDATE appointment SET scheduled_end=scheduled_start+interval '1 hour' WHERE appointment_id=result;
 END IF;
 INSERT INTO cw_visit_detail(appointment_id,pickup,symptoms,stage)
 VALUES(result,$6,coalesce($8,''),CASE WHEN $6 THEN 'waiting' ELSE 'online' END)
 ON CONFLICT(appointment_id) DO UPDATE SET pickup=excluded.pickup,stage=excluded.stage,symptoms=excluded.symptoms,
 route_id=NULL,changed_at=clock_timestamp();
 RETURN result;
END $body$;

CREATE OR REPLACE FUNCTION cw_eligible_cars(p_visit int)
RETURNS TABLE(car_id int,area_id int,metres double precision,crew text)
LANGUAGE sql STABLE AS $body$
 SELECT c.patrol_car_id,min(z.area_id)::int,dist.distance_m,string_agg(DISTINCT m.full_name,', ' ORDER BY m.full_name)
 FROM appointment a JOIN cw_visit_detail x USING(appointment_id)
 JOIN doctor d ON d.doctor_id=a.doctor_id AND d.is_available
 CROSS JOIN LATERAL public.area_containing_patient(a.patient_id) z
 CROSS JOIN LATERAL public.find_doctor_car_combinations(z.area_id,
   (ARRAY['MONDAY','TUESDAY','WEDNESDAY','THURSDAY','FRIDAY','SATURDAY','SUNDAY'])[extract(isodow from a.scheduled_start)::int],
   a.scheduled_start::time) g
 JOIN patrol_car c ON c.patrol_car_id=trim(both '"' from g.patrol_car_id::text)::int AND c.is_available
 JOIN operating_schedule o ON o.patrol_car_id=c.patrol_car_id AND o.operation_day=a.scheduled_start::date
 JOIN covers cov ON cov.patrol_car_id=c.patrol_car_id AND cov.operation_day=o.operation_day AND cov.area_id=z.area_id
 JOIN crew_member m ON m.patrol_car_id=c.patrol_car_id AND m.is_available
 CROSS JOIN LATERAL public.distance_patient_car(a.patient_id,c.patrol_car_id) dist
 WHERE a.appointment_id=$1::int AND x.pickup AND x.stage IN ('waiting','assigned','approved')
 AND trim(both '"' from g.doctor_id::text)::int=a.doctor_id AND trim(both '"' from g.area_id::text)::int=z.area_id
 AND a.status IS DISTINCT FROM 'cancelled' AND dist.distance_m IS NOT NULL
 AND cov.operation_day+cov.start_hour<=a.scheduled_start AND cov.operation_day+cov.end_hour>=a.scheduled_end
 AND EXISTS(SELECT FROM doctor_availability av WHERE av.doctor_id=a.doctor_id AND av.availability_type='consultation'
 AND av.available_day=a.scheduled_start::date AND av.available_day+av.start_hour<=a.scheduled_start AND av.available_day+av.end_hour>=a.scheduled_end)
 AND NOT EXISTS(SELECT FROM appointment b WHERE b.appointment_id<>a.appointment_id AND b.patrol_car_id=c.patrol_car_id
 AND b.status IS DISTINCT FROM 'cancelled' AND b.scheduled_start<a.scheduled_end AND b.scheduled_end>a.scheduled_start)
 GROUP BY c.patrol_car_id,dist.distance_m ORDER BY dist.distance_m,c.patrol_car_id
$body$;

CREATE OR REPLACE FUNCTION cw_fleet()
RETURNS TABLE(car_id int,available boolean,crew text,longitude float8,latitude float8)
LANGUAGE sql STABLE AS $body$
 SELECT c.patrol_car_id,c.is_available,string_agg(m.full_name,', ' ORDER BY m.full_name) FILTER(WHERE m.is_available),
 ST_X(c.current_location),ST_Y(c.current_location) FROM patrol_car c LEFT JOIN crew_member m USING(patrol_car_id)
 GROUP BY c.patrol_car_id ORDER BY c.patrol_car_id
$body$;

CREATE OR REPLACE FUNCTION cw_visit_action(p_visit int,p_role text,p_actor int,p_action text,p_data jsonb)
RETURNS void LANGUAGE plpgsql VOLATILE AS $body$
DECLARE a appointment%rowtype; x cw_visit_detail%rowtype; car int; pr int; rid int; rec int; at_time timestamp; secret boolean;
BEGIN
 SELECT * INTO a FROM appointment WHERE appointment_id=$1 FOR UPDATE;
 IF NOT FOUND OR coalesce(lower(a.status),'scheduled') NOT IN ('scheduled','init','requested')
 THEN RAISE EXCEPTION 'Visit is no longer active.'; END IF;
 SELECT * INTO x FROM cw_visit_detail WHERE appointment_id=$1 FOR UPDATE;
 IF $4='cancel' AND ($2 IN ('Manager','Admin') OR ($2='Patient' AND $3=a.patient_id))
 AND coalesce(x.stage,'') NOT IN ('transport','arrived','completed') THEN PERFORM cw_cancel($1);RETURN; END IF;
 IF x.appointment_id IS NULL THEN RAISE EXCEPTION 'Missing visit details.'; END IF;
 IF $5 ? 'version' AND ($5->>'version')::timestamptz IS DISTINCT FROM x.changed_at THEN
  RAISE EXCEPTION 'This visit has changed. Refresh before continuing.';
 END IF;
 IF $4='assign' AND $2='Manager' AND x.pickup AND x.stage IN ('waiting','assigned','approved') THEN
  car:=($5->>'car')::int;pr:=($5->>'priority')::int;
  IF pr IS NULL OR pr NOT BETWEEN 1 AND 5 THEN RAISE EXCEPTION 'Choose a priority.'; END IF;
  PERFORM 1 FROM patrol_car WHERE patrol_car_id=car FOR UPDATE;
  IF NOT EXISTS(SELECT FROM cw_eligible_cars($1) c WHERE c.car_id=car) THEN RAISE EXCEPTION 'Car no longer eligible. Refresh the list.'; END IF;
  UPDATE appointment SET patrol_car_id=car,priority=pr,status='scheduled' WHERE appointment_id=$1;
  UPDATE cw_visit_detail SET stage='assigned',route_id=NULL WHERE appointment_id=$1;
 ELSIF $4='approve' AND $2='Manager' AND x.stage='assigned' THEN
  IF NOT EXISTS(SELECT FROM cw_eligible_cars($1) e WHERE e.car_id=a.patrol_car_id) THEN RAISE EXCEPTION 'Assigned car unavailable. Choose another car.'; END IF;
  INSERT INTO route(patrol_car_id,patient_id,path,distance,calculated_at,visit_order)
  SELECT c.patrol_car_id,p.patient_id,ST_MakeLine(ARRAY[c.current_location,p.current_location,l.clinic_location]),
   ST_Distance(c.current_location::geography,p.current_location::geography)+ST_Distance(p.current_location::geography,l.clinic_location::geography),
   clock_timestamp() AT TIME ZONE 'Asia/Taipei',1 FROM patrol_car c,patient p,doctor d JOIN clinic l USING(clinic_id)
   WHERE p.patient_id=a.patient_id AND c.patrol_car_id=a.patrol_car_id AND d.doctor_id=a.doctor_id AND l.clinic_location IS NOT NULL RETURNING route_id INTO rid;
  IF rid IS NULL THEN RAISE EXCEPTION 'Missing clinic location.'; END IF;
  UPDATE cw_visit_detail SET stage='approved',route_id=rid WHERE appointment_id=$1;
 ELSIF $4='pickup' AND $2='Admin' AND x.stage='approved' THEN
  IF NOT EXISTS(SELECT FROM patrol_car WHERE patrol_car_id=a.patrol_car_id AND is_available)
  THEN RAISE EXCEPTION 'Car unavailable. Ask the manager to reassign.'; END IF;
  UPDATE cw_visit_detail SET stage='transport' WHERE appointment_id=$1;
 ELSIF $4='arrive' AND $2='Admin' AND x.stage='transport' THEN
  UPDATE cw_visit_detail SET stage='arrived' WHERE appointment_id=$1;
 ELSIF $4='finish' AND $2='Doctor' AND $3=a.doctor_id AND x.stage IN ('arrived','online') THEN
  IF coalesce(trim($5->>'diagnosis'),'')='' OR coalesce(trim($5->>'treatment'),'')='' THEN RAISE EXCEPTION 'Enter diagnosis and treatment.'; END IF;
  IF EXISTS(SELECT FROM medical_record h WHERE to_jsonb(h)->>'appointment_id'=$1::text OR
    (h.patient_id=a.patient_id AND h.doctor_id=a.doctor_id AND h.diagnosis_datetime BETWEEN a.scheduled_start AND a.scheduled_end))
  THEN RAISE EXCEPTION 'A medical record already exists for this visit.'; END IF;
  at_time:=clock_timestamp() AT TIME ZONE 'Asia/Taipei';
  secret:=coalesce($5->>'secret','')='on';
  IF secret AND coalesce(trim($5->>'reason'),'')='' THEN RAISE EXCEPTION 'Provide a private reason.'; END IF;
  IF NOT x.pickup AND coalesce($5->>'verified','')<>'on' THEN RAISE EXCEPTION 'Confirm identity verification.'; END IF;
  IF EXISTS(SELECT FROM pg_attribute WHERE attrelid='medical_record'::regclass AND attname='appointment_id' AND NOT attisdropped) THEN
   EXECUTE 'INSERT INTO medical_record(appointment_id,patient_id,doctor_id,symptoms,diagnosis,treatment_provided,diagnosis_datetime,is_remote,patient_verified_at,is_diagnosis_secret,secret_reason)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING medical_record_id'
   INTO rec USING $1,a.patient_id,a.doctor_id,$5->>'symptoms',$5->>'diagnosis',$5->>'treatment',at_time,NOT x.pickup,
    CASE WHEN NOT x.pickup THEN at_time END,secret,CASE WHEN secret THEN $5->>'reason' END;
  ELSE
  INSERT INTO medical_record(patient_id,doctor_id,symptoms,diagnosis,treatment_provided,diagnosis_datetime,is_remote,patient_verified_at,is_diagnosis_secret,secret_reason)
  VALUES(a.patient_id,a.doctor_id,$5->>'symptoms',$5->>'diagnosis',$5->>'treatment',at_time,NOT x.pickup,
  CASE WHEN NOT x.pickup THEN at_time END,secret,CASE WHEN secret THEN $5->>'reason' END) RETURNING medical_record_id INTO rec;
  END IF;
  INSERT INTO consent(medical_record_id,consent_type,agreed_by,agreed_at)
  SELECT rec,consent_type,agreed_by,agreed_at FROM cw_visit_consent WHERE appointment_id=$1;
  INSERT INTO access_log(medical_record_id,access_type,user_id)
  SELECT rec,'changed',user_id FROM app_user WHERE doctor_id=a.doctor_id AND is_active;
  UPDATE cw_visit_detail SET record_id=rec,stage='completed' WHERE appointment_id=$1;
  UPDATE appointment SET status='completed' WHERE appointment_id=$1;
 ELSE RAISE EXCEPTION 'Action unavailable for this role or stage.'; END IF;
 UPDATE cw_visit_detail SET changed_at=clock_timestamp() WHERE appointment_id=$1;
END $body$;

CREATE OR REPLACE FUNCTION cw_clinical_history(p_role text,p_actor int)
RETURNS TABLE(id int,patient text,doctor text,day text,symptoms text,diagnosis text,treatment text,secret boolean,reason text,agreements jsonb,files jsonb)
LANGUAGE sql STABLE AS $body$
 SELECT h.medical_record_id,p.full_name::text,d.full_name::text,to_char(h.diagnosis_datetime,'YYYY-MM-DD HH24:MI'),
 h.symptoms,h.diagnosis,h.treatment_provided,h.is_diagnosis_secret,
 CASE WHEN $1='Doctor' THEN h.secret_reason END,
 (SELECT jsonb_agg(jsonb_build_object('kind',c.consent_type,'by',c.agreed_by,'date',c.agreed_at)) FROM consent c WHERE c.medical_record_id=h.medical_record_id),
 (SELECT jsonb_agg(jsonb_build_object('number',e.evidence_no,'kind',e.evidence_type,'size',e.file_size,'date',e.recorded_at)) FROM evidence e WHERE e.medical_record_id=h.medical_record_id)
 FROM medical_record h
 JOIN patient p USING(patient_id) JOIN doctor d USING(doctor_id)
 WHERE ($1='Doctor' AND h.doctor_id=$2) OR ($1='Patient' AND h.patient_id=$2 AND NOT h.is_diagnosis_secret)
 OR ($1='Manager' AND NOT h.is_diagnosis_secret)
 ORDER BY h.diagnosis_datetime DESC,h.medical_record_id DESC
$body$;
CREATE OR REPLACE FUNCTION cw_release_record(p_doctor int,p_record int)
RETURNS void LANGUAGE plpgsql VOLATILE AS $body$
DECLARE uid int;
BEGIN
 SELECT user_id INTO uid FROM app_user WHERE doctor_id=$1 AND is_active;
 IF uid IS NULL THEN RAISE EXCEPTION 'Active doctor account required for the audit log.'; END IF;
 PERFORM set_config('app.user_id',uid::text,true);
 UPDATE medical_record SET is_diagnosis_secret=false,secret_reason=NULL WHERE doctor_id=$1 AND medical_record_id=$2 AND is_diagnosis_secret;
 IF NOT FOUND THEN RAISE EXCEPTION 'Restricted record unavailable.'; END IF;
END $body$;
COMMIT;
