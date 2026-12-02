-- graph-population.sql
-- Run AFTER graph-setup.sql and AFTER relational tables have sample/real data.
-- FULL REFRESH: removes all existing graph vertices/edges, then rebuilds from relational tables.
-- PostgreSQL is the source of truth. Do not run concurrently with graph queries/application use.

LOAD 'age';
SET search_path = ag_catalog, "$user", public;

BEGIN;

-- Delete edges first, then vertices. Labels are created by graph-setup.sql.
DO $do$
DECLARE edge_label TEXT;
BEGIN
    FOREACH edge_label IN ARRAY ARRAY[
        'HAS_APPOINTMENT','ASSIGNED_DOCTOR','ASSIGNED_CAR',
        'SERVES_AREA','PRACTICES_IN','WORKS_AT'
    ] LOOP
        EXECUTE format(
            'SELECT * FROM cypher(''healthcare_graph'', $$MATCH ()-[e:%s]->() DELETE e RETURN 1$$) AS (result agtype)',
            edge_label
        );
END LOOP;
END $do$;

DO $do$
DECLARE vertex_label TEXT;
BEGIN
    FOREACH vertex_label IN ARRAY ARRAY['Patient','Doctor','Appointment','PatrolCar','Area','Clinic'] LOOP
        EXECUTE format(
            'SELECT * FROM cypher(''healthcare_graph'', $$MATCH (n:%s) DELETE n RETURN 1$$) AS (result agtype)',
            vertex_label
        );
END LOOP;
END $do$;

-- Create vertices. Properties are deliberately limited to IDs (and appointment attributes).
DO $do$
DECLARE r RECORD;
BEGIN
FOR r IN SELECT patient_id FROM patient LOOP
    EXECUTE format(
            'SELECT * FROM cypher(''healthcare_graph'', $$CREATE (:Patient {patient_id: %s}) RETURN 1$$) AS (result agtype)',
            r.patient_id
        );
END LOOP;

FOR r IN SELECT doctor_id, specialty FROM doctor LOOP
    EXECUTE format(
            'SELECT * FROM cypher(''healthcare_graph'', $$CREATE (:Doctor {doctor_id: %s, specialty: %L}) RETURN 1$$) AS (result agtype)',
            r.doctor_id, r.specialty
        );
END LOOP;

FOR r IN SELECT appointment_id, scheduled_start, scheduled_end, priority, status FROM appointment LOOP
    EXECUTE format(
            'SELECT * FROM cypher(''healthcare_graph'', $$CREATE (:Appointment {appointment_id: %s, scheduled_start: %L, scheduled_end: %L, priority: %L, status: %L}) RETURN 1$$) AS (result agtype)',
            r.appointment_id, r.scheduled_start, r.scheduled_end, r.priority, r.status
        );
END LOOP;

FOR r IN SELECT patrol_car_id FROM patrol_car LOOP
    EXECUTE format(
            'SELECT * FROM cypher(''healthcare_graph'', $$CREATE (:PatrolCar {patrol_car_id: %s}) RETURN 1$$) AS (result agtype)',
            r.patrol_car_id
        );
END LOOP;

FOR r IN SELECT area_id FROM area LOOP
    EXECUTE format(
            'SELECT * FROM cypher(''healthcare_graph'', $$CREATE (:Area {area_id: %s}) RETURN 1$$) AS (result agtype)',
            r.area_id
        );
END LOOP;

FOR r IN SELECT clinic_id FROM clinic LOOP
    EXECUTE format(
            'SELECT * FROM cypher(''healthcare_graph'', $$CREATE (:Clinic {clinic_id: %s}) RETURN 1$$) AS (result agtype)',
            r.clinic_id
        );
END LOOP;
END $do$;

-- Create appointment-related edges from appointment foreign keys.
DO $do$
DECLARE r RECORD;
BEGIN
FOR r IN SELECT appointment_id, patient_id, doctor_id, patrol_car_id FROM appointment LOOP
    EXECUTE format(
            'SELECT * FROM cypher(''healthcare_graph'', $$MATCH (p:Patient {patient_id: %s}), (a:Appointment {appointment_id: %s}) CREATE (p)-[:HAS_APPOINTMENT]->(a) RETURN 1$$) AS (result agtype)',
            r.patient_id, r.appointment_id
        );
EXECUTE format(
        'SELECT * FROM cypher(''healthcare_graph'', $$MATCH (a:Appointment {appointment_id: %s}), (d:Doctor {doctor_id: %s}) CREATE (a)-[:ASSIGNED_DOCTOR]->(d) RETURN 1$$) AS (result agtype)',
        r.appointment_id, r.doctor_id
        );
IF r.patrol_car_id IS NOT NULL THEN
            EXECUTE format(
                'SELECT * FROM cypher(''healthcare_graph'', $$MATCH (a:Appointment {appointment_id: %s}), (c:PatrolCar {patrol_car_id: %s}) CREATE (a)-[:ASSIGNED_CAR]->(c) RETURN 1$$) AS (result agtype)',
                r.appointment_id, r.patrol_car_id
            );
END IF;
END LOOP;
END $do$;

-- Doctor-to-area relationships.
DO $do$
DECLARE r RECORD;
BEGIN
FOR r IN SELECT doctor_id, area_id FROM practices_in LOOP
    EXECUTE format(
            'SELECT * FROM cypher(''healthcare_graph'', $$MATCH (d:Doctor {doctor_id: %s}), (a:Area {area_id: %s}) CREATE (d)-[:PRACTICES_IN]->(a) RETURN 1$$) AS (result agtype)',
            r.doctor_id, r.area_id
        );
END LOOP;
END $do$;

-- Doctor-to-clinic relationships.
DO $do$
DECLARE r RECORD;
BEGIN
FOR r IN SELECT doctor_id, clinic_id FROM doctor LOOP
    EXECUTE format(
            'SELECT * FROM cypher(''healthcare_graph'', $$MATCH (d:Doctor {doctor_id: %s}), (c:Clinic {clinic_id: %s}) CREATE (d)-[:WORKS_AT]->(c) RETURN 1$$) AS (result agtype)',
            r.doctor_id, r.clinic_id
        );
END LOOP;
END $do$;

-- Patrol-car coverage relationships, including schedule properties.
DO $do$
DECLARE r RECORD;
BEGIN
FOR r IN SELECT patrol_car_id, area_id, operation_day, start_hour, end_hour FROM covers LOOP
    EXECUTE format(
            'SELECT * FROM cypher(''healthcare_graph'', $$MATCH (c:PatrolCar {patrol_car_id: %s}), (a:Area {area_id: %s}) CREATE (c)-[:SERVES_AREA {operation_day: %L, start_hour: %L, end_hour: %L}]->(a) RETURN 1$$) AS (result agtype)',
            r.patrol_car_id, r.area_id, r.operation_day, r.start_hour, r.end_hour
        );
END LOOP;
END $do$;

COMMIT;
