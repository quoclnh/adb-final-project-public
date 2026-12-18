-- ============================================================================
-- Careway demo flow functions: SPATIAL
-- Requires PostGIS and the Careway schema.
-- Apply database/migrations/005-careway-workflows.sql first.
-- Geometry uses SRID 4326; geography casts are used for metre distances.
-- ============================================================================

-- 1. Return the service area(s) containing the patient's pickup point.
CREATE OR REPLACE FUNCTION public.get_patient_service_area(p_patient_id INTEGER)
RETURNS TABLE (
    patient_id INTEGER,
    area_id INTEGER,
    patient_location_geojson TEXT
)
LANGUAGE sql STABLE
AS $$
SELECT p.patient_id, a.area_id, ST_AsGeoJSON(p.current_location)
FROM public.patient p
         JOIN public.area a ON ST_Covers(a.geographical_area, p.current_location)
WHERE p.patient_id = p_patient_id
ORDER BY a.area_id;
$$;

-- Candidate cars for a specific request, using its requested pickup rather than
-- the patient's potentially stale profile location.
CREATE OR REPLACE FUNCTION public.find_nearby_available_cars_for_appointment(
    p_appointment_id INTEGER,
    p_limit INTEGER DEFAULT 5
)
RETURNS TABLE (
    patrol_car_id INTEGER,
    crew_member_id INTEGER,
    crew_member_name VARCHAR,
    area_id INTEGER,
    distance_to_patient_m DOUBLE PRECISION,
    car_location_geojson TEXT
)
LANGUAGE sql STABLE
AS $$
    WITH request AS (
        SELECT a.appointment_id, a.scheduled_start, a.scheduled_end,
               a.patient_id,
               COALESCE(a.pickup_location, p.current_location) AS pickup_location
        FROM public.appointment a
        JOIN public.patient p ON p.patient_id = a.patient_id
        WHERE a.appointment_id = p_appointment_id
          AND a.status NOT IN ('cancelled', 'completed')
    ),
    patient_area AS (
        SELECT r.*, ar.area_id
        FROM request r
        JOIN public.area ar ON ST_Covers(ar.geographical_area, r.pickup_location)
        ORDER BY ar.area_id
        LIMIT 1
    )
SELECT pc.patrol_car_id, cm.crew_member_id, cm.full_name, pa.area_id,
       ST_Distance(pc.current_location::geography, pa.pickup_location::geography),
       ST_AsGeoJSON(pc.current_location)
FROM patient_area pa
         JOIN public.patrol_car pc ON pc.is_available
         JOIN public.operating_schedule os
              ON os.patrol_car_id = pc.patrol_car_id
                  AND os.operation_day = pa.scheduled_start::DATE
    JOIN public.covers cv
ON cv.patrol_car_id = os.patrol_car_id
    AND cv.operation_day = os.operation_day
    AND cv.area_id = pa.area_id
    AND cv.start_hour <= pa.scheduled_start::TIME
    AND cv.end_hour >= pa.scheduled_end::TIME
    JOIN LATERAL (
    SELECT x.crew_member_id, x.full_name
    FROM public.crew_member x
    WHERE x.patrol_car_id = pc.patrol_car_id AND x.is_available
    ORDER BY x.crew_member_id
    LIMIT 1
    ) cm ON TRUE
WHERE pa.scheduled_end > pa.scheduled_start
  AND pa.scheduled_start::DATE = pa.scheduled_end::DATE
  AND pc.current_location IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM public.appointment a
    WHERE a.patrol_car_id = pc.patrol_car_id
  AND a.appointment_id <> pa.appointment_id
  AND a.status NOT IN ('cancelled', 'completed')
  AND a.scheduled_start < pa.scheduled_end
  AND a.scheduled_end > pa.scheduled_start
    )
ORDER BY pc.current_location::geography <-> pa.pickup_location::geography,
    pc.patrol_car_id
    LIMIT GREATEST(p_limit, 0);
$$;

-- 2. Return patient points inside a service area.
CREATE OR REPLACE FUNCTION public.get_patients_in_area(p_area_id INTEGER)
RETURNS TABLE (
    patient_id INTEGER,
    full_name VARCHAR,
    latitude DOUBLE PRECISION,
    longitude DOUBLE PRECISION,
    location_geojson TEXT
)
LANGUAGE sql STABLE
AS $$
SELECT p.patient_id, p.full_name, ST_Y(p.current_location),
       ST_X(p.current_location), ST_AsGeoJSON(p.current_location)
FROM public.patient p
         JOIN public.area a ON ST_Covers(a.geographical_area, p.current_location)
WHERE a.area_id = p_area_id
ORDER BY p.patient_id;
$$;

-- 3. Map context for an appointment: pickup, clinic, and assigned car locations.
CREATE OR REPLACE FUNCTION public.get_appointment_map_points(p_appointment_id INTEGER)
RETURNS TABLE (
    point_role TEXT,
    entity_id INTEGER,
    display_name TEXT,
    location_geojson TEXT
)
LANGUAGE sql STABLE
AS $$
SELECT 'patient_pickup', p.patient_id, p.full_name::TEXT,
    ST_AsGeoJSON(COALESCE(a.pickup_location, p.current_location))
FROM public.appointment a
         JOIN public.patient p ON p.patient_id = a.patient_id
WHERE a.appointment_id = p_appointment_id
  AND COALESCE(a.pickup_location, p.current_location) IS NOT NULL
UNION ALL
SELECT 'clinic', c.clinic_id, ('Clinic ' || c.clinic_id)::TEXT,
    ST_AsGeoJSON(c.clinic_location)
FROM public.appointment a
         JOIN public.doctor d ON d.doctor_id = a.doctor_id
         JOIN public.clinic c ON c.clinic_id = d.clinic_id
WHERE a.appointment_id = p_appointment_id AND c.clinic_location IS NOT NULL
UNION ALL
SELECT 'patrol_car', pc.patrol_car_id,
       ('Patrol car ' || pc.patrol_car_id)::TEXT,
    ST_AsGeoJSON(pc.current_location)
FROM public.appointment a
         JOIN public.patrol_car pc ON pc.patrol_car_id = a.patrol_car_id
WHERE a.appointment_id = p_appointment_id AND pc.current_location IS NOT NULL;
$$;

-- 4. Candidate cars for the patient's area and appointment window.
--    This query reads covers directly, so deleting Car 302's coverage row
--    automatically removes it from the candidates.
CREATE OR REPLACE FUNCTION public.find_nearby_available_cars(
    p_patient_id INTEGER,
    p_start TIMESTAMP,
    p_end TIMESTAMP,
    p_limit INTEGER DEFAULT 5,
    p_exclude_appointment_id INTEGER DEFAULT NULL
)
RETURNS TABLE (
    patrol_car_id INTEGER,
    crew_member_id INTEGER,
    crew_member_name VARCHAR,
    area_id INTEGER,
    distance_to_patient_m DOUBLE PRECISION,
    car_location_geojson TEXT
)
LANGUAGE sql STABLE
AS $$
    WITH patient_area AS (
        SELECT p.current_location, a.area_id
        FROM public.patient p
        JOIN public.area a ON ST_Covers(a.geographical_area, p.current_location)
        WHERE p.patient_id = p_patient_id
        ORDER BY a.area_id LIMIT 1
    )
SELECT pc.patrol_car_id, cm.crew_member_id, cm.full_name, pa.area_id,
       ST_Distance(pc.current_location::geography, pa.current_location::geography),
       ST_AsGeoJSON(pc.current_location)
FROM public.patrol_car pc
         CROSS JOIN patient_area pa
         JOIN public.operating_schedule os
              ON os.patrol_car_id = pc.patrol_car_id
                  AND os.operation_day = p_start::DATE
    JOIN public.covers cv
ON cv.patrol_car_id = os.patrol_car_id
    AND cv.operation_day = os.operation_day
    AND cv.area_id = pa.area_id
    JOIN LATERAL (
    SELECT x.crew_member_id, x.full_name
    FROM public.crew_member x
    WHERE x.patrol_car_id = pc.patrol_car_id AND x.is_available
    ORDER BY x.crew_member_id LIMIT 1
    ) cm ON TRUE
WHERE pc.is_available
  AND pc.current_location IS NOT NULL
  AND p_end > p_start
  AND p_start::DATE = p_end::DATE
  AND cv.start_hour <= p_start::TIME
  AND cv.end_hour >= p_end::TIME
  AND NOT EXISTS (
    SELECT 1 FROM public.appointment a
    WHERE a.patrol_car_id = pc.patrol_car_id
  AND a.appointment_id IS DISTINCT FROM p_exclude_appointment_id
  AND a.status NOT IN ('cancelled', 'completed')
  AND a.scheduled_start < p_end
  AND a.scheduled_end > p_start
    )
ORDER BY pc.current_location::geography <-> pa.current_location::geography
    LIMIT GREATEST(p_limit, 0);
$$;

-- 5. Find traffic incidents intersecting/near a stored route leg.
--    A NULL traffic_condition.travel_time means the road section is closed.
CREATE OR REPLACE FUNCTION public.get_incidents_near_route(
    p_route_id INTEGER,
    p_at_time TIMESTAMP DEFAULT NULL,
    p_tolerance_m DOUBLE PRECISION DEFAULT 20
)
RETURNS TABLE (
    condition_id INTEGER,
    condition_type VARCHAR,
    is_closed BOOLEAN,
    travel_time INTERVAL,
    start_time TIMESTAMP,
    end_time TIMESTAMP,
    affected_segment_geojson TEXT,
    distance_to_route_m DOUBLE PRECISION
)
LANGUAGE sql STABLE
AS $$
SELECT tc.condition_id, tc.condition_type, (tc.travel_time IS NULL),
       tc.travel_time, tc.start_time, tc.end_time,
       ST_AsGeoJSON(
               ST_CollectionExtract(
                       ST_Intersection(r.path, ST_Buffer(tc.road_section::geography,
                                                         p_tolerance_m)::geometry), 2
               )
       ),
       ST_Distance(r.path::geography, tc.road_section::geography)
FROM public.route r
         JOIN public.traffic_condition tc
              ON ST_DWithin(r.path::geography, tc.road_section::geography, p_tolerance_m)
WHERE r.route_id = p_route_id
  AND (p_at_time IS NULL OR (
    tc.start_time <= p_at_time
        AND (tc.end_time IS NULL OR tc.end_time > p_at_time)
    ))
ORDER BY tc.start_time DESC, tc.condition_id;
$$;

-- Traffic conditions affecting either leg in a proposed/approved appointment
-- route plan (the legacy route_id query does not include these new plan legs).
CREATE OR REPLACE FUNCTION public.get_incidents_near_route_plan(
    p_route_plan_id INTEGER,
    p_at_time TIMESTAMP,
    p_tolerance_m DOUBLE PRECISION DEFAULT 20
)
RETURNS TABLE (
    leg_order SMALLINT,
    condition_id INTEGER,
    condition_type VARCHAR,
    is_closed BOOLEAN,
    travel_time INTERVAL,
    start_time TIMESTAMP,
    end_time TIMESTAMP,
    affected_segment_geojson TEXT,
    distance_to_route_m DOUBLE PRECISION
)
LANGUAGE sql STABLE
AS $$
SELECT l.leg_order, tc.condition_id, tc.condition_type,
       tc.travel_time IS NULL, tc.travel_time, tc.start_time, tc.end_time,
       ST_AsGeoJSON(
               ST_CollectionExtract(
                       ST_Intersection(
                               l.path,
                               ST_Buffer(tc.road_section::geography, p_tolerance_m)::geometry
                       ), 2
               )
       ),
       ST_Distance(l.path::geography, tc.road_section::geography)
FROM public.appointment_route_plan_leg l
         JOIN public.traffic_condition tc
              ON ST_DWithin(l.path::geography, tc.road_section::geography, p_tolerance_m)
WHERE l.route_plan_id = p_route_plan_id
  AND tc.start_time <= p_at_time
  AND (tc.end_time IS NULL OR tc.end_time > p_at_time)
ORDER BY tc.start_time DESC, l.leg_order, tc.condition_id;
$$;

-- 6. Find active incidents near an arbitrary map point (e.g. pickup or clinic).
CREATE OR REPLACE FUNCTION public.get_incidents_near_point(
    p_location GEOMETRY(Point, 4326),
    p_radius_m DOUBLE PRECISION DEFAULT 500,
    p_at_time TIMESTAMP DEFAULT NULL
)
RETURNS TABLE (
    condition_id INTEGER,
    condition_type VARCHAR,
    is_closed BOOLEAN,
    travel_time INTERVAL,
    distance_m DOUBLE PRECISION,
    road_section_geojson TEXT
)
LANGUAGE sql STABLE
AS $$
SELECT tc.condition_id, tc.condition_type, (tc.travel_time IS NULL) is_closed,
       tc.travel_time,
       ST_Distance(tc.road_section::geography, p_location::geography) distance_m,
       ST_AsGeoJSON(tc.road_section) road_section_geojson
FROM public.traffic_condition tc
WHERE ST_DWithin(tc.road_section::geography, p_location::geography, p_radius_m)
  AND (p_at_time IS NULL OR (
    tc.start_time <= p_at_time
        AND (tc.end_time IS NULL OR tc.end_time > p_at_time)
    ))
ORDER BY distance_m, tc.condition_id;
$$;

-- 7. Return all active traffic conditions for the manager's map.
CREATE OR REPLACE FUNCTION public.get_active_traffic_conditions(p_at_time TIMESTAMP)
RETURNS TABLE (
    condition_id INTEGER,
    condition_type VARCHAR,
    road_section_geojson TEXT,
    is_closed BOOLEAN,
    travel_time INTERVAL,
    start_time TIMESTAMP,
    end_time TIMESTAMP
)
LANGUAGE sql STABLE
AS $$
SELECT tc.condition_id, tc.condition_type, ST_AsGeoJSON(tc.road_section),
       (tc.travel_time IS NULL), tc.travel_time, tc.start_time, tc.end_time
FROM public.traffic_condition tc
WHERE tc.start_time <= p_at_time
  AND (tc.end_time IS NULL OR tc.end_time > p_at_time)
ORDER BY tc.start_time DESC, tc.condition_id;
$$;
