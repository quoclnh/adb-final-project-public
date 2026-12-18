-- graph-population.sql (same as 09-graph-load.sql of the SQL kit, plus Appointment.status)
-- Fills the graph made by graph-setup.sql from the tables. Run it after the data
-- and the locations. The script only adds, so run graph-setup.sql first to start
-- from an empty graph (for example after the data or the locations change):
--   psql -d healthcare_db -f graph-setup.sql
--   psql -d healthcare_db -f graph-population.sql
-- Times are stored as text ('2026-12-02 10:00:00', '09:00:00'), so Cypher can compare them as strings.
--
-- How the graph is filled
-- AGE keeps every label as a table in the schema of the graph: the nodes of Doctor are the rows of
-- healthcare_graph."Doctor" (id, properties) and the edges of works_at are the rows of
-- healthcare_graph.works_at (id, start_id, end_id, properties). The id of a new row comes from the
-- default of its column, so nothing has to be numbered by hand.
-- Part 1 makes the nodes with Cypher CREATE, one statement per label.
-- Part 2 makes the edges with INSERT ... SELECT. An edge only needs the ids of its two nodes, and
-- they are found by the key property of each node (Doctor.doctor_id, Clinic.clinic_id, ...).
-- Part 2 does not use MATCH ... CREATE, because some AGE builds for PostgreSQL 18 stop that
-- statement with "type with OID 0 does not exist". INSERT ... SELECT gives the same graph on
-- every version of AGE and PostgreSQL.
\set ON_ERROR_STOP on
-- AGE must be loaded once per session. Where it is preloaded (shared_preload_libraries, as on Azure)
-- a user who is not a superuser may not run LOAD and does not need it, so that error is skipped.
DO $$
BEGIN
    LOAD 'age';
EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'LOAD skipped (%), AGE must be in shared_preload_libraries', SQLERRM;
END $$;
SET search_path = ag_catalog, "$user", public;

-- cypher_rows(statement, rows) runs one Cypher statement for a list of rows given as JSON.
-- The statement reads the list as $rows and walks it with UNWIND, so one call creates many
-- nodes. pg_temp keeps the function for this session only.
CREATE FUNCTION pg_temp.cypher_rows(statement text, rows jsonb) RETURNS void AS $$
BEGIN
    EXECUTE format('SELECT * FROM ag_catalog.cypher(%L, $cypher$ %s $cypher$, $1) AS (r ag_catalog.agtype)',
                   'healthcare_graph', statement)
    USING jsonb_build_object('rows', COALESCE(rows, '[]'::jsonb))::text::ag_catalog.agtype;
END $$ LANGUAGE plpgsql;

BEGIN;

-- =====================================================================
-- Part 1. Nodes
-- =====================================================================
SELECT pg_temp.cypher_rows(
    'UNWIND $rows AS r
     CREATE (:Patient {patient_id: r.patient_id, full_name: r.full_name, date_of_birth: r.date_of_birth})',
    (SELECT jsonb_agg(jsonb_build_object('patient_id', patient_id, 'full_name', full_name,
                                         'date_of_birth', date_of_birth::text) ORDER BY patient_id)
     FROM public.patient));

SELECT pg_temp.cypher_rows(
    'UNWIND $rows AS r
     CREATE (:Clinic {clinic_id: r.clinic_id, clinic_name: r.clinic_name, clinic_address: r.clinic_address})',
    (SELECT jsonb_agg(jsonb_build_object('clinic_id', clinic_id, 'clinic_name', clinic_name, 'clinic_address', clinic_address)
                      ORDER BY clinic_id)
     FROM public.clinic));

SELECT pg_temp.cypher_rows(
    'UNWIND $rows AS r
     CREATE (:Area {area_id: r.area_id})',
    (SELECT jsonb_agg(jsonb_build_object('area_id', area_id) ORDER BY area_id) FROM public.area));

SELECT pg_temp.cypher_rows(
    'UNWIND $rows AS r
     CREATE (:Doctor {doctor_id: r.doctor_id, full_name: r.full_name, specialty: r.specialty,
                      is_available: r.is_available})',
    (SELECT jsonb_agg(jsonb_build_object('doctor_id', doctor_id, 'full_name', full_name,
                                         'specialty', specialty, 'is_available', is_available)
                      ORDER BY doctor_id)
     FROM public.doctor));

SELECT pg_temp.cypher_rows(
    'UNWIND $rows AS r
     CREATE (:Patrol_Car {patrol_car_id: r.patrol_car_id, is_available: r.is_available})',
    (SELECT jsonb_agg(jsonb_build_object('patrol_car_id', patrol_car_id, 'is_available', is_available)
                      ORDER BY patrol_car_id)
     FROM public.patrol_car));

SELECT pg_temp.cypher_rows(
    'UNWIND $rows AS r
     CREATE (:Appointment {appointment_id: r.appointment_id, scheduled_start: r.scheduled_start,
                           scheduled_end: r.scheduled_end, priority: r.priority, status: r.status})',
    -- status comes from migration 003. to_jsonb(a) ->> 'status' gives NULL where the column is missing.
    (SELECT jsonb_agg(jsonb_build_object('appointment_id', a.appointment_id, 'priority', a.priority,
                                         'scheduled_start', a.scheduled_start::text,
                                         'scheduled_end', a.scheduled_end::text,
                                         'status', to_jsonb(a) ->> 'status')
                      ORDER BY a.appointment_id)
     FROM public.appointment a));

-- Sessions of the doctors: one node per session on one date.
-- starts_at, ends_at and slots (30 minutes each) make the time questions short in Cypher.
SELECT pg_temp.cypher_rows(
    'UNWIND $rows AS r
     CREATE (:Doctor_Availability {doctor_id: r.doctor_id, available_day: r.available_day,
                                   start_hour: r.start_hour, end_hour: r.end_hour,
                                   availability_type: r.availability_type,
                                   starts_at: r.starts_at, ends_at: r.ends_at, slots: r.slots})',
    (SELECT jsonb_agg(jsonb_build_object(
                'doctor_id', doctor_id, 'available_day', available_day::text,
                'start_hour', start_hour::text, 'end_hour', end_hour::text,
                'availability_type', availability_type,
                'starts_at', (available_day + start_hour)::text, 'ends_at', (available_day + end_hour)::text,
                'slots', (EXTRACT(EPOCH FROM end_hour - start_hour) / 1800)::int)
                ORDER BY doctor_id, available_day, start_hour)
     FROM public.doctor_availability));

-- Days of the patrol cars: one node per car and date.
SELECT pg_temp.cypher_rows(
    'UNWIND $rows AS r
     CREATE (:Operating_Schedule {patrol_car_id: r.patrol_car_id, operation_day: r.operation_day,
                                  hours_available: r.hours_available})',
    (SELECT jsonb_agg(jsonb_build_object('patrol_car_id', patrol_car_id, 'operation_day', operation_day::text,
                                         'hours_available', hours_available)
                      ORDER BY patrol_car_id, operation_day)
     FROM public.operating_schedule));

-- =====================================================================
-- Part 2. Edges
-- =====================================================================
-- First one small table per label: the id of each node next to its key, read from the
-- properties with ->> (text). These tables live until the end of the session.
CREATE TEMP TABLE patient_node AS
    SELECT id, (properties ->> 'patient_id'::text)::int AS patient_id FROM healthcare_graph."Patient";
CREATE TEMP TABLE clinic_node AS
    SELECT id, (properties ->> 'clinic_id'::text)::int AS clinic_id FROM healthcare_graph."Clinic";
CREATE TEMP TABLE area_node AS
    SELECT id, (properties ->> 'area_id'::text)::int AS area_id FROM healthcare_graph."Area";
CREATE TEMP TABLE doctor_node AS
    SELECT id, (properties ->> 'doctor_id'::text)::int AS doctor_id FROM healthcare_graph."Doctor";
CREATE TEMP TABLE car_node AS
    SELECT id, (properties ->> 'patrol_car_id'::text)::int AS patrol_car_id FROM healthcare_graph."Patrol_Car";
CREATE TEMP TABLE appointment_node AS
    SELECT id, (properties ->> 'appointment_id'::text)::int AS appointment_id FROM healthcare_graph."Appointment";
CREATE TEMP TABLE availability_node AS
    SELECT id, (properties ->> 'doctor_id'::text)::int AS doctor_id,
           (properties ->> 'starts_at'::text) AS starts_at
    FROM healthcare_graph."Doctor_Availability";
CREATE TEMP TABLE schedule_node AS
    SELECT id, (properties ->> 'patrol_car_id'::text)::int AS patrol_car_id,
           (properties ->> 'operation_day'::text)::date AS operation_day
    FROM healthcare_graph."Operating_Schedule";

-- Doctor -[works_at]-> Clinic
INSERT INTO healthcare_graph.works_at (start_id, end_id)
SELECT d.id, c.id
FROM public.doctor x
JOIN doctor_node d ON d.doctor_id = x.doctor_id
JOIN clinic_node c ON c.clinic_id = x.clinic_id
ORDER BY x.doctor_id;

-- Doctor -[practices_in]-> Area
INSERT INTO healthcare_graph.practices_in (start_id, end_id)
SELECT d.id, a.id
FROM public.practices_in x
JOIN doctor_node d ON d.doctor_id = x.doctor_id
JOIN area_node a ON a.area_id = x.area_id
ORDER BY x.doctor_id, x.area_id;

-- Patient -[located_in]-> Area
-- the area of a patient is not stored in the tables, it is found from the point (as in Assignment 1)
INSERT INTO healthcare_graph.located_in (start_id, end_id)
SELECT pn.id, an.id
FROM public.patient p
JOIN public.area a ON ST_Contains(a.geographical_area, p.current_location)
JOIN patient_node pn ON pn.patient_id = p.patient_id
JOIN area_node an ON an.area_id = a.area_id
ORDER BY p.patient_id, a.area_id;

-- Patient -[schedules]-> Appointment -[assigned_to]-> Doctor
INSERT INTO healthcare_graph.schedules (start_id, end_id)
SELECT p.id, ap.id
FROM public.appointment x
JOIN patient_node p ON p.patient_id = x.patient_id
JOIN appointment_node ap ON ap.appointment_id = x.appointment_id
ORDER BY x.appointment_id;

INSERT INTO healthcare_graph.assigned_to (start_id, end_id)
SELECT ap.id, d.id
FROM public.appointment x
JOIN appointment_node ap ON ap.appointment_id = x.appointment_id
JOIN doctor_node d ON d.doctor_id = x.doctor_id
ORDER BY x.appointment_id;

-- Appointment -[allocated_to]-> Patrol_Car (only the appointments that have a car)
INSERT INTO healthcare_graph.allocated_to (start_id, end_id)
SELECT ap.id, c.id
FROM public.appointment x
JOIN appointment_node ap ON ap.appointment_id = x.appointment_id
JOIN car_node c ON c.patrol_car_id = x.patrol_car_id
ORDER BY x.appointment_id;

-- Doctor -[has]-> Doctor_Availability (each session to its own doctor)
INSERT INTO healthcare_graph.has (start_id, end_id)
SELECT d.id, s.id
FROM availability_node s
JOIN doctor_node d ON d.doctor_id = s.doctor_id
ORDER BY s.doctor_id, s.starts_at;

-- Patrol_Car -[has]-> Operating_Schedule (each day to its own car)
INSERT INTO healthcare_graph.has (start_id, end_id)
SELECT c.id, o.id
FROM schedule_node o
JOIN car_node c ON c.patrol_car_id = o.patrol_car_id
ORDER BY o.patrol_car_id, o.operation_day;

-- Operating_Schedule -[covers {start_hour, end_hour}]-> Area
INSERT INTO healthcare_graph.covers (start_id, end_id, properties)
SELECT o.id, a.id,
       jsonb_build_object('start_hour', x.start_hour::text, 'end_hour', x.end_hour::text)::text::ag_catalog.agtype
FROM public.covers x
JOIN schedule_node o ON o.patrol_car_id = x.patrol_car_id AND o.operation_day = x.operation_day
JOIN area_node a ON a.area_id = x.area_id
ORDER BY x.patrol_car_id, x.operation_day, x.area_id, x.start_hour;

COMMIT;

-- ---------------------------------------------------------------------
-- What is in the graph now. The counts are read from the label tables with plain SQL, so they
-- work on every AGE build. Each count must equal the rows of its table.
-- ---------------------------------------------------------------------
CREATE FUNCTION pg_temp.label_counts() RETURNS TABLE (kind text, label name, total bigint) AS $$
DECLARE
    l record;
BEGIN
    FOR l IN SELECT x.kind, x.name, x.relation
             FROM ag_catalog.ag_label x
             JOIN ag_catalog.ag_graph g ON g.graphid = x.graph
             WHERE g.name = 'healthcare_graph' AND x.name NOT IN ('_ag_label_vertex', '_ag_label_edge')
             ORDER BY x.kind DESC, x.name
    LOOP
        kind := CASE l.kind WHEN 'v' THEN 'node' ELSE 'edge' END;
        label := l.name;
        EXECUTE format('SELECT count(*) FROM %s', l.relation) INTO total;
        RETURN NEXT;
    END LOOP;
END $$ LANGUAGE plpgsql;

\echo '=== Nodes and edges in healthcare_graph'
SELECT * FROM pg_temp.label_counts();

-- One pattern read with Cypher MATCH, to show that Cypher can walk the new edges.
-- The graph is already saved (COMMIT above), so an error here does not stop the script.
\set ON_ERROR_STOP off
\echo '=== Cypher check: doctors who work at a clinic (must equal the rows of doctor)'
SELECT * FROM cypher('healthcare_graph', $$
    MATCH (d:Doctor)-[:works_at]->(c:Clinic) RETURN count(*)
$$) AS (doctors_with_clinic agtype);
