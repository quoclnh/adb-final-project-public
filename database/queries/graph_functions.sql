-- graph_functions.sql
-- The three graph functions of the app, written for the graph that 05-graph-setup.sql and
-- 09-graph-load.sql build. Run after 09. Names, parameters and result columns are the same
-- as before, so the API needs no change.
--
-- Labels of the graph (the same names as the ER):
--   (Patient)-[:schedules]->(Appointment)-[:assigned_to]->(Doctor)
--   (Appointment)-[:allocated_to]->(Patrol_Car)
--   (Doctor)-[:works_at]->(Clinic)          (Doctor)-[:practices_in]->(Area)
--   (Patient)-[:located_in]->(Area)
--   (Doctor)-[:has]->(Doctor_Availability)
--   (Patrol_Car)-[:has]->(Operating_Schedule)-[:covers {start_hour, end_hour}]->(Area)
-- An Operating_Schedule node is one car on one date (operation_day 'YYYY-MM-DD').
LOAD 'age';
SET search_path = ag_catalog, "$user", public;

-- =========================================================
-- 1. Find doctor-car combinations for a new appointment
-- p_operation_day is a date 'YYYY-MM-DD', or a weekday name such as 'MONDAY'.
-- A weekday name means every coming date on that weekday on which a car operates.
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
    v_days   JSONB;
    v_params ag_catalog.agtype;
BEGIN
    IF upper(p_operation_day) IN ('MONDAY', 'TUESDAY', 'WEDNESDAY',
                                  'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY') THEN
        SELECT COALESCE(jsonb_agg(DISTINCT o.operation_day::text), '[]'::jsonb)
          INTO v_days
          FROM public.operating_schedule o
         WHERE o.operation_day >= CURRENT_DATE
           AND trim(to_char(o.operation_day, 'FMDAY')) = upper(p_operation_day);
    ELSIF p_operation_day ~ '^\d{4}-\d{2}-\d{2}$' THEN
        v_days := jsonb_build_array(p_operation_day::date::text);
    ELSE
        RAISE EXCEPTION 'Invalid operation day: % (use YYYY-MM-DD or a weekday name)', p_operation_day;
    END IF;

    v_params := jsonb_build_object(
        'area_id', p_area_id,
        'days', v_days,
        'requested_time', to_char(p_requested_time, 'HH24:MI:SS')
    )::TEXT::ag_catalog.agtype;

    RETURN QUERY
    SELECT *
    FROM ag_catalog.cypher('healthcare_graph', $cypher$
        MATCH (d:Doctor)-[:practices_in]->(area:Area)
              <-[coverage:covers]-(day:Operating_Schedule)<-[:has]-(car:Patrol_Car)
        WHERE area.area_id = $area_id
          AND day.operation_day IN $days
          AND coverage.start_hour <= $requested_time
          AND coverage.end_hour > $requested_time
        RETURN DISTINCT d.doctor_id, d.specialty, car.patrol_car_id, area.area_id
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
-- Doctors who practise in an area of the patient's doctors and have no appointment with the patient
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
    v_params := jsonb_build_object('patient_id', p_patient_id)::TEXT::ag_catalog.agtype;

    RETURN QUERY
    SELECT *
    FROM ag_catalog.cypher('healthcare_graph', $cypher$
        MATCH (p:Patient {patient_id: $patient_id})-[:schedules]->(:Appointment)
              -[:assigned_to]->(:Doctor)-[:practices_in]->(area:Area)
        MATCH (candidate:Doctor)-[:practices_in]->(area)
        WHERE NOT EXISTS {
            MATCH (p)-[:schedules]->(:Appointment)-[:assigned_to]->(candidate)
        }
        RETURN DISTINCT candidate.doctor_id, area.area_id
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
-- Other cars that cover, on some date, an area that this car covers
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
    v_params := jsonb_build_object('patrol_car_id', p_patrol_car_id)::TEXT::ag_catalog.agtype;

    RETURN QUERY
    SELECT *
    FROM ag_catalog.cypher('healthcare_graph', $cypher$
        MATCH (original:Patrol_Car {patrol_car_id: $patrol_car_id})-[:has]->(:Operating_Schedule)
              -[:covers]->(area:Area)<-[:covers]-(:Operating_Schedule)<-[:has]-(alternative:Patrol_Car)
        WHERE alternative.patrol_car_id <> $patrol_car_id
        RETURN DISTINCT alternative.patrol_car_id, area.area_id
        ORDER BY alternative.patrol_car_id, area.area_id
    $cypher$, v_params)
    AS (
        alternative_car_id ag_catalog.agtype,
        area_id ag_catalog.agtype
    );
END;
$function$;
