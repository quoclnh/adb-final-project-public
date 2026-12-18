-- ============================================================================
-- Careway demo flow functions: ROUTE
-- Requires PostGIS, relational-functions.sql, and the existing route table.
--
-- The legacy route table stores standalone legs. The appointment_route_plan
-- tables added by migration 005 group full pickup-to-clinic proposals and persist
-- Manager approval. The routing engine still supplies all route geometries.
-- Authorization remains the responsibility of the calling server.
-- ============================================================================

-- 1. Save one calculated route leg. Use a distinct calculated_at for each
--    independent calculation so the original and suggested lines remain available.
CREATE OR REPLACE FUNCTION public.save_route_leg(
    p_patrol_car_id INTEGER,
    p_patient_id INTEGER,
    p_path GEOMETRY(LineString, 4326),
    p_distance_m NUMERIC,
    p_travel_time INTERVAL,
    p_calculated_at TIMESTAMP,
    p_visit_order INTEGER DEFAULT 1
)
RETURNS INTEGER
LANGUAGE plpgsql
AS $$
DECLARE v_route_id INTEGER;
BEGIN
    IF p_distance_m IS NOT NULL AND p_distance_m < 0 THEN
        RAISE EXCEPTION 'Route distance cannot be negative';
    END IF;
    IF p_travel_time IS NOT NULL AND p_travel_time < INTERVAL '0' THEN
        RAISE EXCEPTION 'Route travel time cannot be negative';
    END IF;
    IF p_visit_order IS NULL OR p_visit_order <= 0 THEN
        RAISE EXCEPTION 'Visit order must be positive';
    END IF;

    INSERT INTO public.route (
        patrol_car_id, patient_id, path, distance,
        travel_time, calculated_at, visit_order
    )
    VALUES (
        p_patrol_car_id, p_patient_id, p_path, p_distance_m,
        p_travel_time, p_calculated_at, p_visit_order
    )
    RETURNING route_id INTO v_route_id;
    RETURN v_route_id;
END;
$$;

-- 2. Return original and suggested route geometries for one appointment.
--    Supply the original car id for Flow 2. For Flow 1 pass NULL and the
--    function returns the latest route of the currently assigned car as blue.
--    When there are multiple legs per route calculation, all legs are returned.
CREATE OR REPLACE FUNCTION public.get_appointment_route_comparison(
    p_appointment_id INTEGER,
    p_original_patrol_car_id INTEGER DEFAULT NULL
)
RETURNS TABLE (
    route_role TEXT,
    route_color TEXT,
    route_label TEXT,
    route_id INTEGER,
    patrol_car_id INTEGER,
    patient_id INTEGER,
    visit_order INTEGER,
    distance_m NUMERIC,
    travel_time INTERVAL,
    calculated_at TIMESTAMP,
    path_geojson TEXT
)
LANGUAGE sql STABLE
AS $$
    WITH ap AS (
        SELECT a.appointment_id, a.patient_id, a.patrol_car_id AS current_car_id
        FROM public.appointment a
        WHERE a.appointment_id = p_appointment_id
    ),
    relevant_cars AS (
        SELECT ap.patient_id, ap.current_car_id AS car_id, 'suggested'::TEXT AS role
        FROM ap
        WHERE ap.current_car_id IS NOT NULL
        UNION ALL
        SELECT ap.patient_id, p_original_patrol_car_id, 'original'::TEXT
        FROM ap
        WHERE p_original_patrol_car_id IS NOT NULL
          AND p_original_patrol_car_id IS DISTINCT FROM ap.current_car_id
    ),
    latest_calc AS (
        SELECT rc.patient_id, rc.car_id, rc.role, MAX(r.calculated_at) AS calculated_at
        FROM relevant_cars rc
        JOIN public.route r
          ON r.patient_id = rc.patient_id AND r.patrol_car_id = rc.car_id
        GROUP BY rc.patient_id, rc.car_id, rc.role
    )
    SELECT lc.role,
           CASE lc.role WHEN 'original' THEN 'red' ELSE 'blue' END,
           CASE lc.role WHEN 'original' THEN 'Original route' ELSE 'Suggested route' END,
           r.route_id, r.patrol_car_id, r.patient_id, r.visit_order,
           r.distance, r.travel_time, r.calculated_at, ST_AsGeoJSON(r.path)
    FROM latest_calc lc
    JOIN public.route r
      ON r.patient_id = lc.patient_id
     AND r.patrol_car_id = lc.car_id
     AND r.calculated_at = lc.calculated_at
    ORDER BY CASE lc.role WHEN 'original' THEN 1 ELSE 2 END, r.visit_order;
$$;

-- 3. Return the latest route legs for an appointment's currently assigned car.
CREATE OR REPLACE FUNCTION public.get_appointment_route(p_appointment_id INTEGER)
RETURNS TABLE (
    route_id INTEGER,
    patrol_car_id INTEGER,
    patient_id INTEGER,
    visit_order INTEGER,
    distance_m NUMERIC,
    travel_time INTERVAL,
    calculated_at TIMESTAMP,
    path_geojson TEXT
)
LANGUAGE sql STABLE
AS $$
    SELECT r.route_id, r.patrol_car_id, r.patient_id, r.visit_order,
           r.distance, r.travel_time, r.calculated_at, ST_AsGeoJSON(r.path)
    FROM public.appointment a
    JOIN public.route r
      ON r.patient_id = a.patient_id
     AND r.patrol_car_id = a.patrol_car_id
     AND r.calculated_at = (
         SELECT MAX(r2.calculated_at)
         FROM public.route r2
         WHERE r2.patient_id = a.patient_id
           AND r2.patrol_car_id = a.patrol_car_id
     )
    WHERE a.appointment_id = p_appointment_id
    ORDER BY r.visit_order;
$$;

-- 4. Get a route by its primary key.
CREATE OR REPLACE FUNCTION public.get_route_by_id(p_route_id INTEGER)
RETURNS TABLE (
    route_id INTEGER,
    patrol_car_id INTEGER,
    patient_id INTEGER,
    visit_order INTEGER,
    distance_m NUMERIC,
    travel_time INTERVAL,
    calculated_at TIMESTAMP,
    path_geojson TEXT
)
LANGUAGE sql STABLE
AS $$
    SELECT r.route_id, r.patrol_car_id, r.patient_id, r.visit_order,
           r.distance, r.travel_time, r.calculated_at, ST_AsGeoJSON(r.path)
    FROM public.route r
    WHERE r.route_id = p_route_id;
$$;

-- 5. Traffic incidents affecting a specific route at a given time.
CREATE OR REPLACE FUNCTION public.get_route_disruptions(
    p_route_id INTEGER,
    p_at_time TIMESTAMP
)
RETURNS TABLE (
    route_id INTEGER,
    condition_id INTEGER,
    condition_type VARCHAR,
    impact TEXT,
    is_closed BOOLEAN,
    incident_travel_time INTERVAL,
    start_time TIMESTAMP,
    end_time TIMESTAMP,
    affected_segment_geojson TEXT,
    distance_to_route_m DOUBLE PRECISION
)
LANGUAGE sql STABLE
AS $$
    SELECT r.route_id, tc.condition_id, tc.condition_type,
           CASE WHEN tc.travel_time IS NULL THEN 'closed' ELSE 'slowed' END,
           (tc.travel_time IS NULL), tc.travel_time, tc.start_time, tc.end_time,
           ST_AsGeoJSON(
               ST_CollectionExtract(
                   ST_Intersection(
                       r.path, ST_Buffer(tc.road_section::geography, 20)::geometry
                   ), 2
               )
           ),
           ST_Distance(r.path::geography, tc.road_section::geography)
    FROM public.route r
    JOIN public.traffic_condition tc
      ON ST_DWithin(r.path::geography, tc.road_section::geography, 20)
    WHERE r.route_id = p_route_id
      AND tc.start_time <= p_at_time
      AND (tc.end_time IS NULL OR tc.end_time > p_at_time)
    ORDER BY tc.start_time DESC, tc.condition_id;
$$;

-- 6. Assign the approved replacement car. Availability is checked against the
--    appointment's service area and excludes the appointment being reassigned.
CREATE OR REPLACE FUNCTION public.assign_route_car_to_appointment(
    p_appointment_id INTEGER,
    p_patrol_car_id INTEGER
)
RETURNS VOID
LANGUAGE plpgsql
AS $$
BEGIN
    PERFORM public.reassign_appointment(
        p_appointment_id, NULL, p_patrol_car_id
    );
END;
$$;

-- 7. Route history for a car/patient pair, newest calculation first.
CREATE OR REPLACE FUNCTION public.get_route_history(
    p_patrol_car_id INTEGER,
    p_patient_id INTEGER
)
RETURNS TABLE (
    route_id INTEGER,
    visit_order INTEGER,
    distance_m NUMERIC,
    travel_time INTERVAL,
    calculated_at TIMESTAMP,
    path_geojson TEXT
)
LANGUAGE sql STABLE
AS $$
    SELECT r.route_id, r.visit_order, r.distance, r.travel_time,
           r.calculated_at, ST_AsGeoJSON(r.path)
    FROM public.route r
    WHERE r.patrol_car_id = p_patrol_car_id
      AND r.patient_id = p_patient_id
    ORDER BY r.calculated_at DESC, r.visit_order;
$$;

-- Create a proposed route plan for the currently assigned car. The first plan
-- is the original; subsequent plans are alternatives. Geometry is supplied by
-- the routing engine and is not calculated by PostgreSQL.
CREATE OR REPLACE FUNCTION public.create_appointment_route_plan(
    p_appointment_id INTEGER
)
RETURNS INTEGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_car_id INTEGER;
    v_status VARCHAR;
    v_plan_type VARCHAR(12);
    v_plan_id INTEGER;
BEGIN
    SELECT a.patrol_car_id, a.status
    INTO v_car_id, v_status
    FROM public.appointment a
    WHERE a.appointment_id = p_appointment_id
    FOR UPDATE;

    IF NOT FOUND OR v_status IN ('cancelled', 'completed') OR v_car_id IS NULL THEN
        RAISE EXCEPTION 'Appointment % must be active and have an assigned patrol car',
            p_appointment_id;
    END IF;

    SELECT CASE WHEN EXISTS (
        SELECT 1 FROM public.appointment_route_plan rp
        WHERE rp.appointment_id = p_appointment_id
    ) THEN 'replacement' ELSE 'original' END
    INTO v_plan_type;

    INSERT INTO public.appointment_route_plan (
        appointment_id, patrol_car_id, plan_type
    )
    VALUES (p_appointment_id, v_car_id, v_plan_type)
    RETURNING route_plan_id INTO v_plan_id;

    RETURN v_plan_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.save_appointment_route_plan_leg(
    p_route_plan_id INTEGER,
    p_leg_order SMALLINT,
    p_from_location GEOMETRY(Point, 4326),
    p_to_location GEOMETRY(Point, 4326),
    p_path GEOMETRY(LineString, 4326),
    p_distance_m NUMERIC,
    p_travel_time INTERVAL
)
RETURNS VOID
LANGUAGE plpgsql
AS $$
DECLARE
    v_leg_type VARCHAR(20);
    v_expected_from GEOMETRY(Point, 4326);
    v_expected_to GEOMETRY(Point, 4326);
BEGIN
    IF p_leg_order IS NULL OR p_leg_order NOT IN (1, 2) THEN
        RAISE EXCEPTION 'Route leg order must be 1 (car to pickup) or 2 (pickup to clinic)';
    END IF;
    IF p_from_location IS NULL OR p_to_location IS NULL OR p_path IS NULL
       OR ST_IsEmpty(p_path) OR ST_SRID(p_path) <> 4326 THEN
        RAISE EXCEPTION 'Route leg locations and SRID 4326 path are required';
    END IF;
    IF p_distance_m IS NOT NULL AND p_distance_m < 0 THEN
        RAISE EXCEPTION 'Route distance cannot be negative';
    END IF;
    IF p_travel_time IS NOT NULL AND p_travel_time < INTERVAL '0' THEN
        RAISE EXCEPTION 'Route travel time cannot be negative';
    END IF;
    v_leg_type := CASE p_leg_order
        WHEN 1 THEN 'car_to_pickup'
        ELSE 'pickup_to_clinic'
    END;

    PERFORM 1
    FROM public.appointment_route_plan rp
    WHERE rp.route_plan_id = p_route_plan_id
      AND rp.status = 'proposed'
    FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Route plan % does not exist or is no longer editable',
            p_route_plan_id;
    END IF;

    SELECT
        CASE p_leg_order
            WHEN 1 THEN pc.current_location
            ELSE COALESCE(a.pickup_location, p.current_location)
        END,
        CASE p_leg_order
            WHEN 1 THEN COALESCE(a.pickup_location, p.current_location)
            ELSE c.clinic_location
        END
    INTO v_expected_from, v_expected_to
    FROM public.appointment_route_plan rp
    JOIN public.appointment a ON a.appointment_id = rp.appointment_id
    JOIN public.patient p ON p.patient_id = a.patient_id
    JOIN public.patrol_car pc ON pc.patrol_car_id = rp.patrol_car_id
    LEFT JOIN public.doctor d ON d.doctor_id = a.doctor_id
    LEFT JOIN public.clinic c ON c.clinic_id = d.clinic_id
    WHERE rp.route_plan_id = p_route_plan_id;

    IF v_expected_from IS NULL OR v_expected_to IS NULL
       OR NOT ST_DWithin(p_from_location::geography, v_expected_from::geography, 20)
       OR NOT ST_DWithin(p_to_location::geography, v_expected_to::geography, 20)
       OR NOT ST_DWithin(ST_StartPoint(p_path)::geography,
                         p_from_location::geography, 20)
       OR NOT ST_DWithin(ST_EndPoint(p_path)::geography,
                         p_to_location::geography, 20) THEN
        RAISE EXCEPTION 'Route leg endpoints do not match the assigned car, pickup, and clinic';
    END IF;

    INSERT INTO public.appointment_route_plan_leg (
        route_plan_id, leg_order, leg_type, from_location, to_location,
        path, distance_m, travel_time
    )
    VALUES (
        p_route_plan_id, p_leg_order, v_leg_type, p_from_location, p_to_location,
        p_path, p_distance_m, p_travel_time
    )
    ON CONFLICT (route_plan_id, leg_order) DO UPDATE
    SET from_location = EXCLUDED.from_location,
        to_location = EXCLUDED.to_location,
        path = EXCLUDED.path,
        distance_m = EXCLUDED.distance_m,
        travel_time = EXCLUDED.travel_time;
END;
$$;

CREATE OR REPLACE FUNCTION public.approve_appointment_route_plan(p_route_plan_id INTEGER)
RETURNS BOOLEAN
LANGUAGE plpgsql
AS $$
DECLARE
    v_appointment_id INTEGER;
    v_plan_car_id INTEGER;
    v_current_car_id INTEGER;
BEGIN
    SELECT rp.appointment_id, rp.patrol_car_id, a.patrol_car_id
    INTO v_appointment_id, v_plan_car_id, v_current_car_id
    FROM public.appointment_route_plan rp
    JOIN public.appointment a ON a.appointment_id = rp.appointment_id
    WHERE rp.route_plan_id = p_route_plan_id
      AND rp.status = 'proposed'
      AND a.status NOT IN ('cancelled', 'completed')
    FOR UPDATE OF a, rp;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Route plan % does not exist or cannot be approved',
            p_route_plan_id;
    END IF;
    IF v_plan_car_id IS DISTINCT FROM v_current_car_id THEN
        RAISE EXCEPTION 'Route plan car no longer matches the appointment assignment';
    END IF;
    IF EXISTS (
        SELECT 1
        FROM public.appointment_route_plan_leg l
        JOIN public.appointment_route_plan rp ON rp.route_plan_id = l.route_plan_id
        JOIN public.appointment a ON a.appointment_id = rp.appointment_id
        JOIN public.traffic_condition tc
          ON tc.travel_time IS NULL
         AND tc.start_time <= a.scheduled_start
         AND (tc.end_time IS NULL OR tc.end_time > a.scheduled_start)
         AND ST_DWithin(
             l.path::geography, tc.road_section::geography, 20
         )
        WHERE l.route_plan_id = p_route_plan_id
    ) THEN
        RAISE EXCEPTION 'Route plan crosses an active road closure at the appointment time';
    END IF;
    IF (SELECT count(*) FROM public.appointment_route_plan_leg l
        WHERE l.route_plan_id = p_route_plan_id) <> 2 THEN
        RAISE EXCEPTION 'Both car-to-pickup and pickup-to-clinic legs are required';
    END IF;
    IF NOT EXISTS (
        SELECT 1
        FROM public.appointment_route_plan_leg pickup
        JOIN public.appointment_route_plan_leg clinic
          ON clinic.route_plan_id = pickup.route_plan_id
         AND clinic.leg_order = 2
        WHERE pickup.route_plan_id = p_route_plan_id
          AND pickup.leg_order = 1
          AND ST_DWithin(
              pickup.to_location::geography,
              clinic.from_location::geography,
              1
          )
    ) THEN
        RAISE EXCEPTION 'Route legs must connect at the patient pickup location';
    END IF;
    IF NOT EXISTS (
        SELECT 1
        FROM public.appointment_route_plan rp
        JOIN public.appointment a ON a.appointment_id = rp.appointment_id
        JOIN public.patient p ON p.patient_id = a.patient_id
        JOIN public.patrol_car pc ON pc.patrol_car_id = rp.patrol_car_id
        LEFT JOIN public.doctor d ON d.doctor_id = a.doctor_id
        LEFT JOIN public.clinic c ON c.clinic_id = d.clinic_id
        JOIN public.appointment_route_plan_leg pickup
          ON pickup.route_plan_id = rp.route_plan_id AND pickup.leg_order = 1
        JOIN public.appointment_route_plan_leg clinic
          ON clinic.route_plan_id = rp.route_plan_id AND clinic.leg_order = 2
        WHERE rp.route_plan_id = p_route_plan_id
          AND a.patrol_car_id = rp.patrol_car_id
          AND a.status NOT IN ('cancelled', 'completed')
          AND pc.current_location IS NOT NULL
          AND COALESCE(a.pickup_location, p.current_location) IS NOT NULL
          AND c.clinic_location IS NOT NULL
          AND ST_DWithin(
              pickup.from_location::geography, pc.current_location::geography, 20
          )
          AND ST_DWithin(
              pickup.to_location::geography,
              COALESCE(a.pickup_location, p.current_location)::geography, 20
          )
          AND ST_DWithin(
              clinic.from_location::geography,
              COALESCE(a.pickup_location, p.current_location)::geography, 20
          )
          AND ST_DWithin(
              clinic.to_location::geography, c.clinic_location::geography, 20
          )
    ) THEN
        RAISE EXCEPTION 'Route plan endpoints no longer match the current appointment locations';
    END IF;

    UPDATE public.appointment_route_plan
    SET status = 'superseded'
    WHERE appointment_id = v_appointment_id
      AND status = 'approved';

    UPDATE public.appointment_route_plan
    SET status = 'approved', approved_at = LOCALTIMESTAMP
    WHERE route_plan_id = p_route_plan_id;

    RETURN TRUE;
END;
$$;

-- Latest original route is red; the latest replacement proposal/approval is blue.
CREATE OR REPLACE FUNCTION public.get_appointment_route_plan_comparison(
    p_appointment_id INTEGER
)
RETURNS TABLE (
    route_plan_id INTEGER,
    plan_type VARCHAR,
    plan_status VARCHAR,
    route_color TEXT,
    leg_order SMALLINT,
    leg_type VARCHAR,
    distance_m NUMERIC,
    travel_time INTERVAL,
    path_geojson TEXT
)
LANGUAGE sql STABLE
AS $$
    WITH selected_plans AS (
        SELECT DISTINCT ON (rp.plan_type)
               rp.route_plan_id, rp.plan_type, rp.status, rp.created_at
        FROM public.appointment_route_plan rp
        WHERE rp.appointment_id = p_appointment_id
          AND rp.plan_type IN ('original', 'replacement')
        ORDER BY rp.plan_type,
                 CASE
                     WHEN rp.status = 'proposed' THEN 0
                     WHEN rp.status = 'approved' THEN 1
                     ELSE 2
                 END,
                 rp.created_at DESC, rp.route_plan_id DESC
    )
    SELECT sp.route_plan_id, sp.plan_type, sp.status,
           CASE sp.plan_type WHEN 'original' THEN 'red' ELSE 'blue' END,
           l.leg_order, l.leg_type, l.distance_m, l.travel_time,
           ST_AsGeoJSON(l.path)
    FROM selected_plans sp
    JOIN public.appointment_route_plan_leg l
      ON l.route_plan_id = sp.route_plan_id
    ORDER BY CASE sp.plan_type WHEN 'original' THEN 1 ELSE 2 END,
             l.leg_order;
$$;

-- Patient-facing route read: only the currently approved plan is returned.
CREATE OR REPLACE FUNCTION public.get_approved_appointment_route_plan(
    p_appointment_id INTEGER
)
RETURNS TABLE (
    leg_order SMALLINT,
    leg_type VARCHAR,
    distance_m NUMERIC,
    travel_time INTERVAL,
    path_geojson TEXT
)
LANGUAGE sql STABLE
AS $$
    SELECT l.leg_order, l.leg_type, l.distance_m, l.travel_time,
           ST_AsGeoJSON(l.path)
    FROM public.appointment_route_plan rp
    JOIN public.appointment_route_plan_leg l
      ON l.route_plan_id = rp.route_plan_id
    WHERE rp.appointment_id = p_appointment_id
      AND rp.status = 'approved'
    ORDER BY l.leg_order;
$$;

-- Legacy route-table comparison (use get_appointment_route_plan_comparison for
-- approval-tracked car-to-pickup-to-clinic plans).
-- Flow 2 comparison:
-- SELECT * FROM get_appointment_route_comparison(9002, 2);
-- The frontend draws route_color='red' and route_color='blue'.
-- Flow 1:
-- SELECT * FROM get_appointment_route_comparison(9001, NULL);
--
-- The legacy route table's documented model is one leg ending at a patient.
