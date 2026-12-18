-- graph_functions.sql
-- Run after graph-setup.sql and graph-population.sql.
LOAD 'age';
SET search_path = ag_catalog, "$user", public;

-- =========================================================
-- 1. Find doctor-car combinations for a new appointment
-- =========================================================

CREATE OR REPLACE FUNCTION public.find_doctor_car_combinations(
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
$function$;


-- =========================================================
-- 2. Find alternative doctors for a patient
-- =========================================================

CREATE OR REPLACE FUNCTION public.find_alternative_doctors(
    p_patient_id INTEGER
)
RETURNS TABLE (
    candidate_doctor_id ag_catalog.agtype,
    area_id ag_catalog.agtype
)
LANGUAGE plpgsql
STABLE
SET search_path = ag_catalog, public
AS $function$
DECLARE
v_params ag_catalog.agtype;
BEGIN
    v_params := jsonb_build_object(
        'patient_id', p_patient_id
    )::TEXT::ag_catalog.agtype;

RETURN QUERY
SELECT *
FROM ag_catalog.cypher('healthcare_graph', $cypher$
    MATCH (p:Patient {patient_id: $patient_id})
                                               -[:HAS_APPOINTMENT]->(:Appointment)
    -[:ASSIGNED_DOCTOR]->(:Doctor)
    -[:PRACTICES_IN]->(area:Area)

    MATCH (candidate:Doctor)-[:PRACTICES_IN]->(area)

    WHERE NOT EXISTS {
    MATCH (p)-[:HAS_APPOINTMENT]->(:Appointment)
    -[:ASSIGNED_DOCTOR]->(candidate)
    }

        RETURN DISTINCT
            candidate.doctor_id,
            area.area_id
        ORDER BY candidate.doctor_id
    $cypher$, v_params)
    AS (
        candidate_doctor_id ag_catalog.agtype,
        area_id ag_catalog.agtype
    );
END;
$function$;


-- =========================================================
-- 3. Find alternative patrol cars for an existing car
-- =========================================================

CREATE OR REPLACE FUNCTION public.find_alternative_patrol_cars(
    p_patrol_car_id INTEGER
)
RETURNS TABLE (
    alternative_car_id ag_catalog.agtype,
    area_id ag_catalog.agtype
)
LANGUAGE plpgsql
STABLE
SET search_path = ag_catalog, public
AS $function$
DECLARE
v_params ag_catalog.agtype;
BEGIN
    v_params := jsonb_build_object(
        'patrol_car_id', p_patrol_car_id
    )::TEXT::ag_catalog.agtype;

RETURN QUERY
SELECT *
FROM ag_catalog.cypher('healthcare_graph', $cypher$
    MATCH (original:PatrolCar {patrol_car_id: $patrol_car_id})
                                               -[:SERVES_AREA]->(area:Area)
    <-[:SERVES_AREA]-(alternative:PatrolCar)

    WHERE alternative.patrol_car_id <> $patrol_car_id

    RETURN DISTINCT
    alternative.patrol_car_id,
                       area.area_id
                           ORDER BY alternative.patrol_car_id, area.area_id
                           $cypher$, v_params)
    AS (
        alternative_car_id ag_catalog.agtype,
        area_id ag_catalog.agtype
    );
END;
$function$;
