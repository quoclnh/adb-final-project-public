-- graph-queries.sql
-- Run after graph-setup.sql and graph-population.sql.
LOAD 'age';
SET search_path = ag_catalog, "$user", public;

-- 1. Patient's appointments, doctors, and assigned cars.
SELECT *
FROM cypher('healthcare_graph', $$
    MATCH (p:Patient {patient_id: 1})-[:HAS_APPOINTMENT]->(a:Appointment)
    OPTIONAL MATCH (a)-[:ASSIGNED_DOCTOR]->(d:Doctor)
    OPTIONAL MATCH (a)-[:ASSIGNED_CAR]->(c:PatrolCar)
    RETURN p.patient_id, a.appointment_id, a.status, a.scheduled_start, d.doctor_id, c.patrol_car_id
                ORDER BY a.scheduled_start
$$) AS (
    patient_id agtype,
    appointment_id agtype,
    status agtype,
    scheduled_start agtype,
    doctor_id agtype,
    patrol_car_id agtype
);

-- 2. Doctors who practice in areas also served by cars.
SELECT *
FROM cypher('healthcare_graph', $$
    MATCH (d:Doctor)-[:PRACTICES_IN]->(area:Area)<-[:SERVES_AREA]-(c:PatrolCar)
    RETURN DISTINCT d.doctor_id, area.area_id, c.patrol_car_id
                ORDER BY area.area_id, d.doctor_id, c.patrol_car_id
                $$) AS (doctor_id agtype, area_id agtype, patrol_car_id agtype);

-- 3. Find alternative doctors sharing an area with a patient's prior doctor.
-- This is a candidate-discovery query only; check availability and conflicts in SQL.
SELECT *
FROM cypher('healthcare_graph', $$
    MATCH (p:Patient {patient_id: 1})-[:HAS_APPOINTMENT]->(:Appointment)
    -[:ASSIGNED_DOCTOR]->(:Doctor)-[:PRACTICES_IN]->(area:Area)
    MATCH (candidate:Doctor)-[:PRACTICES_IN]->(area)
    WHERE NOT EXISTS {
    MATCH (p)-[:HAS_APPOINTMENT]->(:Appointment)-[:ASSIGNED_DOCTOR]->(candidate)
    }
    RETURN DISTINCT candidate.doctor_id, area.area_id
    ORDER BY candidate.doctor_id
$$) AS (candidate_doctor_id agtype, area_id agtype);

-- 4. Find other patrol cars covering the same area as car 1.
SELECT *
FROM cypher('healthcare_graph', $$
    MATCH (car1:PatrolCar {patrol_car_id: 1})-[:SERVES_AREA]->(area:Area)
    <-[:SERVES_AREA]-(car2:PatrolCar)
    WHERE car1.patrol_car_id <> car2.patrol_car_id
    RETURN DISTINCT car2.patrol_car_id, area.area_id
                ORDER BY car2.patrol_car_id, area.area_id
                $$) AS (alternative_car_id agtype, area_id agtype);

-- 5. Patient's service network: appointments, doctors, cars.
SELECT *
FROM cypher('healthcare_graph', $$
    MATCH (p:Patient)-[:HAS_APPOINTMENT]->(a:Appointment)
    -[:ASSIGNED_DOCTOR]->(d:Doctor)
    OPTIONAL MATCH (a)-[:ASSIGNED_CAR]->(c:PatrolCar)
    RETURN p.patient_id, a.appointment_id, d.doctor_id, c.patrol_car_id
                ORDER BY p.patient_id, a.appointment_id
                $$) AS (patient_id agtype, appointment_id agtype, doctor_id agtype, patrol_car_id agtype);

-- 6. Graph size by relationship type (run each count separately).
SELECT * FROM cypher('healthcare_graph', $$MATCH ()-[r:HAS_APPOINTMENT]->() RETURN count(r)$$) AS (has_appointment_count agtype);
SELECT * FROM cypher('healthcare_graph', $$MATCH ()-[r:ASSIGNED_DOCTOR]->() RETURN count(r)$$) AS (assigned_doctor_count agtype);
SELECT * FROM cypher('healthcare_graph', $$MATCH ()-[r:ASSIGNED_CAR]->() RETURN count(r)$$) AS (assigned_car_count agtype);
SELECT * FROM cypher('healthcare_graph', $$MATCH ()-[r:SERVES_AREA]->() RETURN count(r)$$) AS (serves_area_count agtype);
SELECT * FROM cypher('healthcare_graph', $$MATCH ()-[r:PRACTICES_IN]->() RETURN count(r)$$) AS (practices_in_count agtype);
SELECT * FROM cypher('healthcare_graph', $$MATCH ()-[r:WORKS_AT]->() RETURN count(r)$$) AS (works_at_count agtype);
