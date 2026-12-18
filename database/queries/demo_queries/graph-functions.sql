-- ============================================================================
-- Careway demo flow functions: GRAPH (Apache AGE)
-- Run after graph-setup.sql and graph-population.sql.
-- Relational tables remain the source of truth for date/time availability.
-- The graph discovers structural candidates; SQL validates availability,
-- service coverage, crew availability, and appointment conflicts.
-- ============================================================================
LOAD 'age';
SET search_path = ag_catalog, "$user", public;

-- 1. Structural doctor/car combinations for a service area.
--    Graph relationships:
--      Doctor -[:practices_in]-> Area
--      Patrol_Car -[:has]-> Operating_Schedule -[:covers {start_hour,end_hour}]-> Area
--    No specialty is returned because the Careway flow does not use specialties.
CREATE OR REPLACE FUNCTION public.find_doctor_car_combinations(
    p_area_id INTEGER,
    p_operation_day DATE,
    p_start TIMESTAMP,
    p_end TIMESTAMP
)
RETURNS TABLE (
    doctor_id INTEGER,
    doctor_name VARCHAR,
    patrol_car_id INTEGER,
    area_id INTEGER
)
LANGUAGE plpgsql STABLE
SET search_path = ag_catalog, public
AS $function$
DECLARE
    v_params ag_catalog.agtype;
BEGIN
    IF p_end <= p_start OR p_start::DATE <> p_end::DATE
       OR p_operation_day <> p_start::DATE THEN
        RAISE EXCEPTION 'Requested slot and operation day must be the same date';
    END IF;

    v_params := jsonb_build_object('area_id', p_area_id)::TEXT::ag_catalog.agtype;

    RETURN QUERY
    WITH graph_pairs AS (
        SELECT
            (q.doctor_id::text)::INTEGER AS doctor_id,
            (q.patrol_car_id::text)::INTEGER AS patrol_car_id,
            (q.area_id::text)::INTEGER AS area_id
        FROM ag_catalog.cypher('healthcare_graph', $cypher$
            MATCH (d:Doctor)-[:practices_in]->(area:Area)
                  <-[:covers]-(:Operating_Schedule)<-[:has]-(car:Patrol_Car)
            WHERE area.area_id = $area_id
            RETURN DISTINCT d.doctor_id, car.patrol_car_id, area.area_id
            ORDER BY d.doctor_id, car.patrol_car_id
        $cypher$, v_params)
        AS q (doctor_id ag_catalog.agtype,
            patrol_car_id ag_catalog.agtype,
            area_id ag_catalog.agtype)
    )
    SELECT gp.doctor_id, d.full_name, gp.patrol_car_id, gp.area_id
    FROM graph_pairs gp
    JOIN public.doctor d ON d.doctor_id = gp.doctor_id
    JOIN public.patrol_car pc ON pc.patrol_car_id = gp.patrol_car_id
    WHERE d.is_available
      AND EXISTS (
          SELECT 1 FROM public.doctor_availability da
          WHERE da.doctor_id = d.doctor_id
            AND da.available_day = p_operation_day
            AND da.start_hour <= p_start::TIME
            AND da.end_hour >= p_end::TIME
      )
      AND NOT EXISTS (
          SELECT 1 FROM public.appointment a
          WHERE a.doctor_id = d.doctor_id
            AND a.status NOT IN ('cancelled', 'completed')
            AND a.scheduled_start < p_end
            AND a.scheduled_end > p_start
      )
      AND pc.is_available
      AND EXISTS (
          SELECT 1
          FROM public.operating_schedule os
          JOIN public.covers cv
            ON cv.patrol_car_id = os.patrol_car_id
           AND cv.operation_day = os.operation_day
          WHERE os.patrol_car_id = pc.patrol_car_id
            AND os.operation_day = p_operation_day
            AND cv.area_id = p_area_id
            AND cv.start_hour <= p_start::TIME
            AND cv.end_hour >= p_end::TIME
      )
      AND EXISTS (
          SELECT 1 FROM public.crew_member cm
          WHERE cm.patrol_car_id = pc.patrol_car_id AND cm.is_available
      )
      AND NOT EXISTS (
          SELECT 1 FROM public.appointment a
          WHERE a.patrol_car_id = pc.patrol_car_id
            AND a.status NOT IN ('cancelled', 'completed')
            AND a.scheduled_start < p_end
            AND a.scheduled_end > p_start
      )
    ORDER BY gp.doctor_id, gp.patrol_car_id;
END;
$function$;

-- 2. Graph-based alternative doctors: same service area and same clinic as
--    the currently assigned doctor. Relational checks remove unavailable doctors.
CREATE OR REPLACE FUNCTION public.find_alternative_doctors(
    p_appointment_id INTEGER
)
RETURNS TABLE (
    candidate_doctor_id INTEGER,
    candidate_doctor_name VARCHAR,
    clinic_id INTEGER,
    area_id INTEGER
)
LANGUAGE plpgsql STABLE
SET search_path = ag_catalog, public
AS $function$
DECLARE
    v_patient_id INTEGER;
    v_original_doctor_id INTEGER;
    v_start TIMESTAMP;
    v_end TIMESTAMP;
    v_params ag_catalog.agtype;
BEGIN
    SELECT a.patient_id, a.doctor_id, a.scheduled_start, a.scheduled_end
    INTO v_patient_id, v_original_doctor_id, v_start, v_end
    FROM public.appointment a
    WHERE a.appointment_id = p_appointment_id
      AND a.status NOT IN ('cancelled', 'completed');

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Appointment % does not exist or is not active', p_appointment_id;
    END IF;

    v_params := jsonb_build_object(
        'patient_id', v_patient_id,
        'original_doctor_id', v_original_doctor_id
    )::TEXT::ag_catalog.agtype;

    RETURN QUERY
    WITH graph_candidates AS (
        SELECT (q.candidate_doctor_id::text)::INTEGER AS doctor_id,
               (q.area_id::text)::INTEGER AS area_id
        FROM ag_catalog.cypher('healthcare_graph', $cypher$
            MATCH (p:Patient {patient_id: $patient_id})
                  -[:schedules]->(a:Appointment)
                  -[:assigned_to]->(original:Doctor)
                  -[:practices_in]->(area:Area)
            MATCH (candidate:Doctor)-[:practices_in]->(area)
            MATCH (candidate)-[:works_at]->(clinic:Clinic)
                  <-[:works_at]-(original)
            WHERE original.doctor_id = $original_doctor_id
              AND candidate.doctor_id <> $original_doctor_id
            RETURN DISTINCT candidate.doctor_id, area.area_id
            ORDER BY candidate.doctor_id
        $cypher$, v_params)
        AS q (candidate_doctor_id ag_catalog.agtype,
            area_id ag_catalog.agtype)
    )
    SELECT d.doctor_id, d.full_name, d.clinic_id, gc.area_id
    FROM graph_candidates gc
    JOIN public.doctor d ON d.doctor_id = gc.doctor_id
    WHERE d.is_available
      AND EXISTS (
          SELECT 1 FROM public.doctor_availability da
          WHERE da.doctor_id = d.doctor_id
            AND da.available_day = v_start::DATE
            AND da.start_hour <= v_start::TIME
            AND da.end_hour >= v_end::TIME
      )
      AND NOT EXISTS (
          SELECT 1 FROM public.appointment x
          WHERE x.doctor_id = d.doctor_id
            AND x.appointment_id <> p_appointment_id
            AND x.status NOT IN ('cancelled', 'completed')
            AND x.scheduled_start < v_end
            AND x.scheduled_end > v_start
      )
    ORDER BY d.doctor_id;
END;
$function$;

-- 3. Graph-based alternative cars: cars that share a service area with the
--    original car. Current relational covers rows and car/crew state are authoritative.
CREATE OR REPLACE FUNCTION public.find_alternative_patrol_cars(
    p_appointment_id INTEGER
)
RETURNS TABLE (
    alternative_car_id INTEGER,
    crew_member_id INTEGER,
    crew_member_name VARCHAR,
    area_id INTEGER,
    distance_to_patient_m DOUBLE PRECISION
)
LANGUAGE plpgsql STABLE
SET search_path = ag_catalog, public
AS $function$
DECLARE
    v_patient_id INTEGER;
    v_original_car_id INTEGER;
    v_start TIMESTAMP;
    v_end TIMESTAMP;
    v_area_id INTEGER;
    v_pickup_location GEOMETRY(Point, 4326);
    v_params ag_catalog.agtype;
BEGIN
    SELECT a.patient_id, a.patrol_car_id, a.scheduled_start, a.scheduled_end,
           COALESCE(a.pickup_location, p.current_location)
    INTO v_patient_id, v_original_car_id, v_start, v_end, v_pickup_location
    FROM public.appointment a
    JOIN public.patient p ON p.patient_id = a.patient_id
    WHERE a.appointment_id = p_appointment_id
      AND a.status NOT IN ('cancelled', 'completed');

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Appointment % does not exist or is not active', p_appointment_id;
    END IF;

    SELECT ar.area_id INTO v_area_id
    FROM public.area ar
    WHERE ST_Covers(ar.geographical_area, v_pickup_location)
    ORDER BY ar.area_id LIMIT 1;

    IF v_area_id IS NULL THEN
        RAISE EXCEPTION 'Patient % is not inside a configured service area', v_patient_id;
    END IF;

    -- Search the patient's service-area vertex rather than traversing from the
    -- original car. That still works if the original car's covers edge was
    -- removed when its coverage row was deleted.
    v_params := jsonb_build_object('area_id', v_area_id)::TEXT::ag_catalog.agtype;

    RETURN QUERY
    WITH graph_candidates AS (
        SELECT (q.alternative_car_id::text)::INTEGER AS car_id,
               (q.area_id::text)::INTEGER AS area_id
        FROM ag_catalog.cypher('healthcare_graph', $cypher$
            MATCH (candidate:Patrol_Car)-[:has]->(:Operating_Schedule)
                  -[:covers]->(area:Area {area_id: $area_id})
            RETURN DISTINCT candidate.patrol_car_id, area.area_id
            ORDER BY candidate.patrol_car_id
        $cypher$, v_params)
        AS q (alternative_car_id ag_catalog.agtype,
            area_id ag_catalog.agtype)
    )
    SELECT pc.patrol_car_id, cm.crew_member_id, cm.full_name,
           gc.area_id,
           ST_Distance(pc.current_location::geography, v_pickup_location::geography)
    FROM graph_candidates gc
    JOIN public.patrol_car pc ON pc.patrol_car_id = gc.car_id
    JOIN public.covers cv
      ON cv.patrol_car_id = pc.patrol_car_id
     AND cv.operation_day = v_start::DATE
     AND cv.area_id = v_area_id
     AND cv.start_hour <= v_start::TIME
     AND cv.end_hour >= v_end::TIME
    JOIN public.operating_schedule os
      ON os.patrol_car_id = cv.patrol_car_id
     AND os.operation_day = cv.operation_day
    JOIN LATERAL (
        SELECT x.crew_member_id, x.full_name
        FROM public.crew_member x
        WHERE x.patrol_car_id = pc.patrol_car_id AND x.is_available
        ORDER BY x.crew_member_id LIMIT 1
    ) cm ON TRUE
    WHERE gc.area_id = v_area_id
      AND pc.is_available
      AND pc.current_location IS NOT NULL
      AND NOT EXISTS (
          SELECT 1 FROM public.appointment a
          WHERE a.patrol_car_id = pc.patrol_car_id
            AND a.appointment_id <> p_appointment_id
            AND a.status NOT IN ('cancelled', 'completed')
            AND a.scheduled_start < v_end
            AND a.scheduled_end > v_start
      )
    ORDER BY ST_Distance(pc.current_location::geography, v_pickup_location::geography),
             pc.patrol_car_id;
END;
$function$;

-- 4. Get the clinic linked to a doctor through the graph.
CREATE OR REPLACE FUNCTION public.get_doctor_clinic_from_graph(p_doctor_id INTEGER)
RETURNS TABLE (doctor_id INTEGER, clinic_id INTEGER)
LANGUAGE plpgsql STABLE
SET search_path = ag_catalog, public
AS $function$
DECLARE v_params ag_catalog.agtype;
BEGIN
    v_params := jsonb_build_object('doctor_id', p_doctor_id)::TEXT::ag_catalog.agtype;

    RETURN QUERY
    SELECT (q.doctor_id::text)::INTEGER, (q.clinic_id::text)::INTEGER
    FROM ag_catalog.cypher('healthcare_graph', $cypher$
        MATCH (d:Doctor {doctor_id: $doctor_id})-[:works_at]->(c:Clinic)
        RETURN d.doctor_id, c.clinic_id
    $cypher$, v_params)
    AS q (doctor_id ag_catalog.agtype, clinic_id ag_catalog.agtype);
END;
$function$;

-- Note: graph labels/relationships must be populated and kept synchronized with
-- relational assignments/coverage. The functions intentionally re-check current
-- relational rows, so deleting a doctor_availability/covers row invalidates a
-- stale graph suggestion rather than accidentally recommending it.
