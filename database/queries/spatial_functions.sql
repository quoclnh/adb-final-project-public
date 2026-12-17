-- =====================================================================
-- Careway - spatial queries as PostgreSQL functions (RETURNS TABLE)
-- Generated from spatial.sql: same SQL, wrapped as LANGUAGE sql STABLE functions.
--
-- Usage:
--   SELECT * FROM nearest_clinics(35, 3);
--   SELECT * FROM get_traffic_conditions(p_at_time => '2026-11-14 09:00:00');   -- named arguments
--   node-pg: SELECT * FROM get_traffic_conditions($1::int, $2::int, $3::timestamp)
--
-- Notes:
--   * Parameters are prefixed p_ (p_patient_id, p_radius_m ...). Nullable ones default to NULL,
--     how_many defaults to 3.
--   * Every output column is cast to a fixed type so the function signature does not depend on
--     the exact column types of the tables.
--   * Each function is dropped first so the file can be run again after a change
--     (CREATE OR REPLACE cannot change a RETURNS TABLE definition).
--   * Requires PostgreSQL 14+ and PostGIS 3+. Indexes: see spatial_indexes.sql.
-- =====================================================================

-- role: patient | SQ-01
DROP FUNCTION IF EXISTS area_containing_patient(int);
CREATE FUNCTION area_containing_patient(p_patient_id int)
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
$body$;


-- role: patient | SQ-02
DROP FUNCTION IF EXISTS clinics_near_patient(int, double precision);
CREATE FUNCTION clinics_near_patient(p_patient_id int, p_radius_m double precision)
RETURNS TABLE (clinic_id int, clinic_name text, clinic_address text, clinic_lat double precision, clinic_lon double precision, distance_m double precision)
LANGUAGE sql STABLE AS $body$
SELECT q.clinic_id::int AS clinic_id, q.clinic_name::text AS clinic_name, q.clinic_address::text AS clinic_address, q.clinic_lat::double precision AS clinic_lat, q.clinic_lon::double precision AS clinic_lon, q.distance_m::double precision AS distance_m
FROM (
    SELECT c.clinic_id, c.clinic_name, c.clinic_address,
           ST_Y(c.clinic_location) AS clinic_lat,
           ST_X(c.clinic_location) AS clinic_lon,
           ROUND(ST_Distance(c.clinic_location::geography, p.current_location::geography)) AS distance_m
    FROM patient p
    JOIN clinic c
      ON ST_DWithin(c.clinic_location::geography, p.current_location::geography, $2::float8)
    WHERE p.patient_id = $1::int
    ORDER BY distance_m, c.clinic_id
) q;
$body$;


-- role: patient | SQ-04 (rank 1 = nearest, the rest are alternatives)
DROP FUNCTION IF EXISTS nearest_clinics(int, int);
CREATE FUNCTION nearest_clinics(p_patient_id int, p_how_many int DEFAULT 3)
RETURNS TABLE (patient_id int, rank bigint, clinic_id int, clinic_name text, clinic_address text, clinic_lat double precision, clinic_lon double precision, distance_m double precision)
LANGUAGE sql STABLE AS $body$
SELECT q.patient_id::int AS patient_id, q.rank::bigint AS rank, q.clinic_id::int AS clinic_id, q.clinic_name::text AS clinic_name, q.clinic_address::text AS clinic_address, q.clinic_lat::double precision AS clinic_lat, q.clinic_lon::double precision AS clinic_lon, q.distance_m::double precision AS distance_m
FROM (
    SELECT p.patient_id,
           ROW_NUMBER() OVER (ORDER BY n.distance_m, n.clinic_id) AS rank,
           n.clinic_id, n.clinic_name, n.clinic_address,
           ST_Y(n.clinic_location) AS clinic_lat,
           ST_X(n.clinic_location) AS clinic_lon,
           n.distance_m
    FROM patient p
    CROSS JOIN LATERAL (
        SELECT c.clinic_id, c.clinic_name, c.clinic_address, c.clinic_location,
               ROUND(ST_Distance(c.clinic_location::geography, p.current_location::geography)) AS distance_m
        FROM clinic c
        ORDER BY c.clinic_location::geography <-> p.current_location::geography
        LIMIT $2::int
    ) n
    WHERE p.patient_id = $1::int
    ORDER BY rank
) q;
$body$;


-- role: patient | SQ-07
-- Service area of a clinic = union of the areas its doctors practise in
-- (doctor -> practices_in -> area).
DROP FUNCTION IF EXISTS patient_in_clinic_service_area(int, int);
CREATE FUNCTION patient_in_clinic_service_area(p_patient_id int, p_clinic_id int)
RETURNS TABLE (patient_id int, clinic_id int, clinic_name text, is_covered boolean, service_area_ids int[], position_vs_boundary text, distance_to_boundary_m double precision, patient_lat double precision, patient_lon double precision)
LANGUAGE sql STABLE AS $body$
SELECT q.patient_id::int AS patient_id, q.clinic_id::int AS clinic_id, q.clinic_name::text AS clinic_name, q.is_covered::boolean AS is_covered, q.service_area_ids::int[] AS service_area_ids, q.position_vs_boundary::text AS position_vs_boundary, q.distance_to_boundary_m::double precision AS distance_to_boundary_m, q.patient_lat::double precision AS patient_lat, q.patient_lon::double precision AS patient_lon
FROM (
    WITH service AS (
        SELECT d.clinic_id,
               array_agg(DISTINCT a.area_id ORDER BY a.area_id) AS service_area_ids,
               ST_Union(a.geographical_area) AS service_geom
        FROM doctor d
        JOIN practices_in pi ON pi.doctor_id = d.doctor_id
        JOIN area a          ON a.area_id = pi.area_id
        WHERE d.clinic_id = $2::int
        GROUP BY d.clinic_id
    )
    SELECT p.patient_id, c.clinic_id, c.clinic_name,
           COALESCE(ST_Covers(s.service_geom, p.current_location), FALSE) AS is_covered,
           s.service_area_ids,
           CASE WHEN s.service_geom IS NULL THEN 'no service area defined'
                WHEN ST_Covers(s.service_geom, p.current_location) THEN 'inside'
                ELSE 'outside' END AS position_vs_boundary,
           ROUND(ST_Distance(ST_Boundary(s.service_geom)::geography,
                             p.current_location::geography)) AS distance_to_boundary_m,
           ST_Y(p.current_location) AS patient_lat,
           ST_X(p.current_location) AS patient_lon
    FROM patient p
    JOIN clinic c ON c.clinic_id = $2::int
    LEFT JOIN service s ON s.clinic_id = c.clinic_id
    WHERE p.patient_id = $1::int
) q;
$body$;


-- role: patient, admin | SQ-08
DROP FUNCTION IF EXISTS distance_patient_clinic(int, int);
CREATE FUNCTION distance_patient_clinic(p_patient_id int, p_clinic_id int)
RETURNS TABLE (patient_id int, clinic_id int, clinic_name text, distance_m double precision)
LANGUAGE sql STABLE AS $body$
SELECT q.patient_id::int AS patient_id, q.clinic_id::int AS clinic_id, q.clinic_name::text AS clinic_name, q.distance_m::double precision AS distance_m
FROM (
    SELECT p.patient_id, c.clinic_id, c.clinic_name,
           ROUND(ST_Distance(p.current_location::geography, c.clinic_location::geography)) AS distance_m
    FROM patient p, clinic c
    WHERE p.patient_id = $1::int AND c.clinic_id = $2::int
) q;
$body$;


-- role: admin | SQ-08
DROP FUNCTION IF EXISTS distance_patient_car(int, int);
CREATE FUNCTION distance_patient_car(p_patient_id int, p_patrol_car_id int)
RETURNS TABLE (patient_id int, patrol_car_id int, distance_m double precision)
LANGUAGE sql STABLE AS $body$
SELECT q.patient_id::int AS patient_id, q.patrol_car_id::int AS patrol_car_id, q.distance_m::double precision AS distance_m
FROM (
    SELECT p.patient_id, pc.patrol_car_id,
           ROUND(ST_Distance(p.current_location::geography, pc.current_location::geography)) AS distance_m
    FROM patient p, patrol_car pc
    WHERE p.patient_id = $1::int AND pc.patrol_car_id = $2::int
) q;
$body$;


-- role: admin | SQ-08
DROP FUNCTION IF EXISTS distance_patient_patient(int, int);
CREATE FUNCTION distance_patient_patient(p_patient_id int, p_other_patient_id int)
RETURNS TABLE (patient_1 int, patient_2 int, distance_m double precision)
LANGUAGE sql STABLE AS $body$
SELECT q.patient_1::int AS patient_1, q.patient_2::int AS patient_2, q.distance_m::double precision AS distance_m
FROM (
    SELECT p1.patient_id AS patient_1, p2.patient_id AS patient_2,
           ROUND(ST_Distance(p1.current_location::geography, p2.current_location::geography)) AS distance_m
    FROM patient p1, patient p2
    WHERE p1.patient_id = $1::int AND p2.patient_id = $2::int
) q;
$body$;


-- role: any | SQ-08 (two arbitrary coordinates, e.g. picked on the map)
DROP FUNCTION IF EXISTS distance_between_points(double precision, double precision, double precision, double precision);
CREATE FUNCTION distance_between_points(p_lon_a double precision, p_lat_a double precision, p_lon_b double precision, p_lat_b double precision)
RETURNS TABLE (distance_m double precision)
LANGUAGE sql STABLE AS $body$
SELECT q.distance_m::double precision AS distance_m
FROM (
    SELECT ROUND(ST_Distance(
               ST_SetSRID(ST_MakePoint($1::float8, $2::float8), 4326)::geography,
               ST_SetSRID(ST_MakePoint($3::float8, $4::float8), 4326)::geography)) AS distance_m
) q;
$body$;


-- role: admin, doctor | SQ-03
DROP FUNCTION IF EXISTS patients_near_clinic(int, double precision);
CREATE FUNCTION patients_near_clinic(p_clinic_id int, p_radius_m double precision)
RETURNS TABLE (patient_id int, full_name text, patient_lat double precision, patient_lon double precision, distance_m double precision)
LANGUAGE sql STABLE AS $body$
SELECT q.patient_id::int AS patient_id, q.full_name::text AS full_name, q.patient_lat::double precision AS patient_lat, q.patient_lon::double precision AS patient_lon, q.distance_m::double precision AS distance_m
FROM (
    SELECT p.patient_id, p.full_name,
           ST_Y(p.current_location) AS patient_lat,
           ST_X(p.current_location) AS patient_lon,
           ROUND(ST_Distance(p.current_location::geography, c.clinic_location::geography)) AS distance_m
    FROM clinic c
    JOIN patient p
      ON ST_DWithin(p.current_location::geography, c.clinic_location::geography, $2::float8)
    WHERE c.clinic_id = $1::int
    ORDER BY distance_m, p.patient_id
) q;
$body$;


-- role: admin | SQ-05
DROP FUNCTION IF EXISTS nearest_available_cars(int, int);
CREATE FUNCTION nearest_available_cars(p_patient_id int, p_how_many int DEFAULT 3)
RETURNS TABLE (patient_id int, rank bigint, patrol_car_id int, vehicle_lat double precision, vehicle_lon double precision, distance_m double precision)
LANGUAGE sql STABLE AS $body$
SELECT q.patient_id::int AS patient_id, q.rank::bigint AS rank, q.patrol_car_id::int AS patrol_car_id, q.vehicle_lat::double precision AS vehicle_lat, q.vehicle_lon::double precision AS vehicle_lon, q.distance_m::double precision AS distance_m
FROM (
    SELECT p.patient_id,
           ROW_NUMBER() OVER (ORDER BY n.distance_m, n.patrol_car_id) AS rank,
           n.patrol_car_id,
           ST_Y(n.current_location) AS vehicle_lat,
           ST_X(n.current_location) AS vehicle_lon,
           n.distance_m
    FROM patient p
    CROSS JOIN LATERAL (
        SELECT pc.patrol_car_id, pc.current_location,
               ROUND(ST_Distance(pc.current_location::geography, p.current_location::geography)) AS distance_m
        FROM patrol_car pc
        WHERE pc.is_available
        ORDER BY pc.current_location::geography <-> p.current_location::geography
        LIMIT $2::int
    ) n
    WHERE p.patient_id = $1::int
    ORDER BY rank
) q;
$body$;


-- role: admin | SQ-06
DROP FUNCTION IF EXISTS patients_in_car_radius(int, double precision);
CREATE FUNCTION patients_in_car_radius(p_patrol_car_id int, p_radius_m double precision)
RETURNS TABLE (patient_id int, full_name text, patient_lat double precision, patient_lon double precision, distance_m double precision)
LANGUAGE sql STABLE AS $body$
SELECT q.patient_id::int AS patient_id, q.full_name::text AS full_name, q.patient_lat::double precision AS patient_lat, q.patient_lon::double precision AS patient_lon, q.distance_m::double precision AS distance_m
FROM (
    SELECT p.patient_id, p.full_name,
           ST_Y(p.current_location) AS patient_lat,
           ST_X(p.current_location) AS patient_lon,
           ROUND(ST_Distance(p.current_location::geography, pc.current_location::geography)) AS distance_m
    FROM patrol_car pc
    JOIN patient p
      ON ST_DWithin(p.current_location::geography, pc.current_location::geography, $2::float8)
    WHERE pc.patrol_car_id = $1::int
    ORDER BY distance_m, p.patient_id
) q;
$body$;


-- role: manager | SQ-09 (distance 0 = clinic is inside the area)
DROP FUNCTION IF EXISTS clinics_near_area(int, double precision);
CREATE FUNCTION clinics_near_area(p_area_id int, p_radius_m double precision)
RETURNS TABLE (clinic_id int, clinic_name text, clinic_address text, clinic_lat double precision, clinic_lon double precision, distance_m double precision)
LANGUAGE sql STABLE AS $body$
SELECT q.clinic_id::int AS clinic_id, q.clinic_name::text AS clinic_name, q.clinic_address::text AS clinic_address, q.clinic_lat::double precision AS clinic_lat, q.clinic_lon::double precision AS clinic_lon, q.distance_m::double precision AS distance_m
FROM (
    SELECT c.clinic_id, c.clinic_name, c.clinic_address,
           ST_Y(c.clinic_location) AS clinic_lat,
           ST_X(c.clinic_location) AS clinic_lon,
           ROUND(ST_Distance(c.clinic_location::geography, a.geographical_area::geography)) AS distance_m
    FROM area a
    JOIN clinic c
      ON ST_DWithin(c.clinic_location::geography, a.geographical_area::geography, $2::float8)
    WHERE a.area_id = $1::int
    ORDER BY distance_m, c.clinic_id
) q;
$body$;


-- role: doctor
-- Patients whose current location is inside an area the doctor practises in.
DROP FUNCTION IF EXISTS doctor_area_patients(int);
CREATE FUNCTION doctor_area_patients(p_doctor_id int)
RETURNS TABLE (area_id int, patient_id int, full_name text, patient_lat double precision, patient_lon double precision)
LANGUAGE sql STABLE AS $body$
SELECT q.area_id::int AS area_id, q.patient_id::int AS patient_id, q.full_name::text AS full_name, q.patient_lat::double precision AS patient_lat, q.patient_lon::double precision AS patient_lon
FROM (
    SELECT a.area_id, p.patient_id, p.full_name,
           ST_Y(p.current_location) AS patient_lat,
           ST_X(p.current_location) AS patient_lon
    FROM practices_in pi
    JOIN area a    ON a.area_id = pi.area_id
    JOIN patient p ON ST_Covers(a.geographical_area, p.current_location)
    WHERE pi.doctor_id = $1::int
    ORDER BY a.area_id, p.patient_id
) q;
$body$;


-- role: admin
-- Cars that can take a pickup appointment, nearest first. A car qualifies when
-- it is available, operates that day, covers the patient's area during the
-- appointment window, has an available crew member, carries available
-- equipment of the requested type (NULL = any) and has no overlapping booking.
DROP FUNCTION IF EXISTS dispatch_candidates(int, int, text);
CREATE FUNCTION dispatch_candidates(p_appointment_id int, p_how_many int DEFAULT 3, p_equipment_type text DEFAULT NULL)
RETURNS TABLE (appointment_id int, scheduled_start timestamp, scheduled_end timestamp, patient_id int, rank bigint, patrol_car_id int, vehicle_lat double precision, vehicle_lon double precision, distance_m double precision)
LANGUAGE sql STABLE AS $body$
SELECT q.appointment_id::int AS appointment_id, q.scheduled_start::timestamp AS scheduled_start, q.scheduled_end::timestamp AS scheduled_end, q.patient_id::int AS patient_id, q.rank::bigint AS rank, q.patrol_car_id::int AS patrol_car_id, q.vehicle_lat::double precision AS vehicle_lat, q.vehicle_lon::double precision AS vehicle_lon, q.distance_m::double precision AS distance_m
FROM (
    SELECT a.appointment_id, a.scheduled_start, a.scheduled_end, p.patient_id,
           ROW_NUMBER() OVER (ORDER BY c.distance_m, c.patrol_car_id) AS rank,
           c.patrol_car_id,
           ST_Y(c.current_location) AS vehicle_lat,
           ST_X(c.current_location) AS vehicle_lon,
           c.distance_m
    FROM appointment a
    JOIN patient p ON p.patient_id = a.patient_id
    CROSS JOIN LATERAL (
        SELECT pc.patrol_car_id, pc.current_location,
               ROUND(ST_Distance(pc.current_location::geography, p.current_location::geography)) AS distance_m
        FROM patrol_car pc
        WHERE pc.is_available
          AND EXISTS (SELECT 1 FROM operating_schedule os
                      WHERE os.patrol_car_id = pc.patrol_car_id
                        AND os.operation_day = a.scheduled_start::date)
          AND EXISTS (SELECT 1 FROM covers cv
                      JOIN area ar ON ar.area_id = cv.area_id
                      WHERE cv.patrol_car_id = pc.patrol_car_id
                        AND cv.operation_day = a.scheduled_start::date
                        AND cv.start_hour <= a.scheduled_start::time
                        AND cv.end_hour   >= a.scheduled_end::time
                        AND ST_Covers(ar.geographical_area, p.current_location))
          AND EXISTS (SELECT 1 FROM crew_member cm
                      WHERE cm.patrol_car_id = pc.patrol_car_id AND cm.is_available)
          AND ($3::text IS NULL OR EXISTS (
                      SELECT 1 FROM equipped_with ew
                      JOIN equipment e ON e.equipment_id = ew.equipment_id
                      WHERE ew.patrol_car_id = pc.patrol_car_id
                        AND ew.is_available
                        AND e.equipment_type = $3::text))
          AND NOT EXISTS (SELECT 1 FROM appointment x
                          WHERE x.patrol_car_id = pc.patrol_car_id
                            AND x.appointment_id <> a.appointment_id
                            AND COALESCE(x.status, 'scheduled') <> 'cancelled'
                            AND x.scheduled_start < a.scheduled_end
                            AND x.scheduled_end   > a.scheduled_start)
        ORDER BY pc.current_location::geography <-> p.current_location::geography
        LIMIT $2::int
    ) c
    WHERE a.appointment_id = $1::int
    ORDER BY rank
) q;
$body$;


-- role: admin | RQ-01 / RQ-06 (stored route, latest calculation of the car)
-- visit_order 1 = leg from the car's position to the first patient.
DROP FUNCTION IF EXISTS car_trip_route(int);
CREATE FUNCTION car_trip_route(p_patrol_car_id int)
RETURNS TABLE (visit_order int, patient_id int, patient_name text, stop_lat double precision, stop_lon double precision, leg_route_geojson text, leg_distance_m double precision, leg_travel_time interval, total_distance_m double precision, total_travel_time interval, calculated_at timestamp)
LANGUAGE sql STABLE AS $body$
SELECT q.visit_order::int AS visit_order, q.patient_id::int AS patient_id, q.patient_name::text AS patient_name, q.stop_lat::double precision AS stop_lat, q.stop_lon::double precision AS stop_lon, q.leg_route_geojson::text AS leg_route_geojson, q.leg_distance_m::double precision AS leg_distance_m, q.leg_travel_time::interval AS leg_travel_time, q.total_distance_m::double precision AS total_distance_m, q.total_travel_time::interval AS total_travel_time, q.calculated_at::timestamp AS calculated_at
FROM (
    WITH latest AS (
        SELECT MAX(calculated_at) AS ts FROM route WHERE patrol_car_id = $1::int
    )
    SELECT r.visit_order, r.patient_id, p.full_name AS patient_name,
           ST_Y(p.current_location) AS stop_lat,
           ST_X(p.current_location) AS stop_lon,
           ST_AsGeoJSON(r.path)     AS leg_route_geojson,
           ROUND(r.distance)        AS leg_distance_m,
           r.travel_time            AS leg_travel_time,
           ROUND(SUM(r.distance) OVER ()) AS total_distance_m,
           SUM(r.travel_time) OVER ()     AS total_travel_time,
           r.calculated_at
    FROM route r
    JOIN latest l  ON r.calculated_at = l.ts
    JOIN patient p ON p.patient_id = r.patient_id
    WHERE r.patrol_car_id = $1::int
    ORDER BY r.visit_order
) q;
$body$;


-- role: admin | RQ-05
-- Patients close to a car's stored trip who are not already on it.
-- Extra distance is estimated as 2 x distance to the route, travelled at the
-- trip's own average speed.
DROP FUNCTION IF EXISTS pickup_candidates_near_route(int, double precision);
CREATE FUNCTION pickup_candidates_near_route(p_patrol_car_id int, p_max_distance_m double precision)
RETURNS TABLE (patient_id int, full_name text, patient_lat double precision, patient_lon double precision, distance_from_route_m double precision, est_extra_distance_m double precision, est_extra_time interval)
LANGUAGE sql STABLE AS $body$
SELECT q.patient_id::int AS patient_id, q.full_name::text AS full_name, q.patient_lat::double precision AS patient_lat, q.patient_lon::double precision AS patient_lon, q.distance_from_route_m::double precision AS distance_from_route_m, q.est_extra_distance_m::double precision AS est_extra_distance_m, q.est_extra_time::interval AS est_extra_time
FROM (
    WITH trip AS (
        SELECT r.patrol_car_id,
               ST_LineMerge(ST_Collect(r.path ORDER BY r.visit_order)) AS trip_path,
               SUM(r.distance)::float8                        AS dist_m,
               EXTRACT(EPOCH FROM SUM(r.travel_time))::float8 AS time_s,
               array_agg(r.patient_id)                        AS on_board
        FROM route r
        WHERE r.patrol_car_id = $1::int
          AND r.calculated_at = (SELECT MAX(calculated_at) FROM route WHERE patrol_car_id = $1::int)
        GROUP BY r.patrol_car_id
    )
    SELECT p.patient_id, p.full_name,
           ST_Y(p.current_location) AS patient_lat,
           ST_X(p.current_location) AS patient_lon,
           ROUND(d.dist_m)          AS distance_from_route_m,
           ROUND(2 * d.dist_m)      AS est_extra_distance_m,
           make_interval(secs => 2 * d.dist_m / NULLIF(t.dist_m / NULLIF(t.time_s, 0), 0)) AS est_extra_time
    FROM trip t
    JOIN patient p
      ON ST_DWithin(p.current_location::geography, t.trip_path::geography, $2::float8)
    CROSS JOIN LATERAL (
        SELECT ST_Distance(p.current_location::geography, t.trip_path::geography) AS dist_m
    ) d
    WHERE p.patient_id <> ALL (t.on_board)
    ORDER BY distance_from_route_m, p.patient_id
) q;
$body$;


-- role: admin
DROP FUNCTION IF EXISTS active_traffic_incidents(timestamp);
CREATE FUNCTION active_traffic_incidents(p_at_time timestamp)
RETURNS TABLE (condition_id int, condition_type text, road_section_geojson text, travel_time interval, start_time timestamp, end_time timestamp, stored_routes_affected bigint)
LANGUAGE sql STABLE AS $body$
SELECT q.condition_id::int AS condition_id, q.condition_type::text AS condition_type, q.road_section_geojson::text AS road_section_geojson, q.travel_time::interval AS travel_time, q.start_time::timestamp AS start_time, q.end_time::timestamp AS end_time, q.stored_routes_affected::bigint AS stored_routes_affected
FROM (
    SELECT tc.condition_id, tc.condition_type,
           ST_AsGeoJSON(tc.road_section) AS road_section_geojson,
           tc.travel_time, tc.start_time, tc.end_time,
           (SELECT COUNT(*) FROM route r
            WHERE ST_DWithin(r.path::geography, tc.road_section::geography, 20)) AS stored_routes_affected
    FROM traffic_condition tc
    WHERE tc.start_time <= $1::timestamp
      AND (tc.end_time IS NULL OR tc.end_time > $1::timestamp)
    ORDER BY tc.start_time DESC, tc.condition_id
) q;
$body$;


-- role: admin | RQ-08
-- travel_time IS NULL on the incident = road closed.
-- Estimated delay = incident travel time minus normal time for that section
-- (section length / route average speed). Null when closed.
DROP FUNCTION IF EXISTS routes_affected_by_incident(int);
CREATE FUNCTION routes_affected_by_incident(p_condition_id int)
RETURNS TABLE (condition_id int, condition_type text, route_id int, patrol_car_id int, patient_id int, visit_order int, affected_segment_geojson text, affected_length_m double precision, impact text, est_delay interval, appointment_id int, scheduled_start timestamp, overlaps_incident_time boolean)
LANGUAGE sql STABLE AS $body$
SELECT q.condition_id::int AS condition_id, q.condition_type::text AS condition_type, q.route_id::int AS route_id, q.patrol_car_id::int AS patrol_car_id, q.patient_id::int AS patient_id, q.visit_order::int AS visit_order, q.affected_segment_geojson::text AS affected_segment_geojson, q.affected_length_m::double precision AS affected_length_m, q.impact::text AS impact, q.est_delay::interval AS est_delay, q.appointment_id::int AS appointment_id, q.scheduled_start::timestamp AS scheduled_start, q.overlaps_incident_time::boolean AS overlaps_incident_time
FROM (
    SELECT tc.condition_id, tc.condition_type,
           r.route_id, r.patrol_car_id, r.patient_id, r.visit_order,
           ST_AsGeoJSON(seg.geom)                  AS affected_segment_geojson,
           ROUND(ST_Length(seg.geom::geography))   AS affected_length_m,
           CASE WHEN tc.travel_time IS NULL THEN 'closed' ELSE 'slowed' END AS impact,
           CASE WHEN tc.travel_time IS NULL THEN NULL
                ELSE GREATEST(
                       tc.travel_time - make_interval(secs =>
                           ST_Length(tc.road_section::geography)
                           / NULLIF(r.distance::float8
                                    / NULLIF(EXTRACT(EPOCH FROM r.travel_time)::float8, 0), 0)),
                       INTERVAL '0') END           AS est_delay,
           ap.appointment_id, ap.scheduled_start,
           (ap.scheduled_start IS NOT NULL
            AND tsrange(ap.scheduled_start - INTERVAL '1 hour', ap.scheduled_end)
                && tsrange(tc.start_time, COALESCE(tc.end_time, 'infinity'))) AS overlaps_incident_time
    FROM traffic_condition tc
    JOIN route r
      ON ST_DWithin(r.path::geography, tc.road_section::geography, 20)
    CROSS JOIN LATERAL (
        SELECT ST_CollectionExtract(
                 ST_Intersection(r.path, ST_Buffer(tc.road_section::geography, 20)::geometry), 2) AS geom
    ) seg
    LEFT JOIN LATERAL (
        SELECT x.appointment_id, x.scheduled_start, x.scheduled_end
        FROM appointment x
        WHERE x.patrol_car_id = r.patrol_car_id
          AND x.patient_id    = r.patient_id
          AND COALESCE(x.status, 'scheduled') <> 'cancelled'
        ORDER BY x.scheduled_start DESC
        LIMIT 1
    ) ap ON TRUE
    WHERE tc.condition_id = $1::int
    ORDER BY r.patrol_car_id, r.visit_order
) q;
$body$;


-- role: admin | RQ-04
-- Pickup patients (appointments with a car) who go to the same clinic in the
-- same time slot and live close together. Slots are fixed windows, so two
-- visits just either side of a slot boundary are not grouped.
DROP FUNCTION IF EXISTS pickup_groups(timestamp, timestamp, double precision, int);
CREATE FUNCTION pickup_groups(p_from_time timestamp, p_to_time timestamp, p_eps_m double precision, p_slot_minutes int)
RETURNS TABLE (clinic_id int, clinic_name text, slot double precision, group_no int, patients int[], window_start timestamp, window_end timestamp, max_distance_between_patients_m double precision, pickup_locations_geojson text)
LANGUAGE sql STABLE AS $body$
SELECT q.clinic_id::int AS clinic_id, q.clinic_name::text AS clinic_name, q.slot::double precision AS slot, q.group_no::int AS group_no, q.patients::int[] AS patients, q.window_start::timestamp AS window_start, q.window_end::timestamp AS window_end, q.max_distance_between_patients_m::double precision AS max_distance_between_patients_m, q.pickup_locations_geojson::text AS pickup_locations_geojson
FROM (
    WITH appt AS (
        SELECT a.appointment_id, a.patient_id, d.clinic_id,
               a.scheduled_start, a.scheduled_end,
               p.current_location AS pickup_loc,
               floor(EXTRACT(EPOCH FROM a.scheduled_start) / ($4::int * 60)) AS slot
        FROM appointment a
        JOIN doctor  d ON d.doctor_id  = a.doctor_id
        JOIN patient p ON p.patient_id = a.patient_id
        WHERE a.scheduled_start >= $1::timestamp
          AND a.scheduled_start <  $2::timestamp
          AND a.patrol_car_id IS NOT NULL
          AND COALESCE(a.status, 'scheduled') <> 'cancelled'
          AND p.current_location IS NOT NULL
    ),
    clustered AS (
        SELECT appt.*,
               ST_ClusterDBSCAN(ST_Transform(pickup_loc, 3826), eps := $3::float8, minpoints := 2)
                   OVER (PARTITION BY clinic_id, slot) AS grp
        FROM appt
    )
    SELECT cl.clinic_id, c.clinic_name, cl.slot, cl.grp AS group_no,
           array_agg(cl.patient_id ORDER BY cl.scheduled_start) AS patients,
           MIN(cl.scheduled_start) AS window_start,
           MAX(cl.scheduled_end)   AS window_end,
           ROUND(ST_MaxDistance(ST_Collect(ST_Transform(cl.pickup_loc, 3826)),
                                ST_Collect(ST_Transform(cl.pickup_loc, 3826)))) AS max_distance_between_patients_m,
           ST_AsGeoJSON(ST_Collect(cl.pickup_loc)) AS pickup_locations_geojson
    FROM clustered cl
    JOIN clinic c ON c.clinic_id = cl.clinic_id
    WHERE cl.grp IS NOT NULL
    GROUP BY cl.clinic_id, c.clinic_name, cl.slot, cl.grp
    ORDER BY cl.clinic_id, window_start
) q;
$body$;


-- role: admin | RQ-11
-- Pairs of pickup appointments on different cars, same clinic, start times
-- close together, pick-up points close together. If car X also collects Y,
-- car Y is freed:  saving = d(X, clinic) + d(car Y, Y) - d(X, Y)
-- (straight-line estimate; ~30 km/h for the time saving; vehicle capacity is
-- not modelled).
DROP FUNCTION IF EXISTS combinable_pickup_trips(timestamp, timestamp, double precision, int);
CREATE FUNCTION combinable_pickup_trips(p_from_time timestamp, p_to_time timestamp, p_max_gap_m double precision, p_max_minutes int)
RETURNS TABLE (clinic_id int, first_pickup int, second_pickup int, vehicle_kept int, vehicle_freed int, first_appointment timestamp, second_appointment timestamp, distance_between_patients_m double precision, est_distance_saving_m double precision, est_time_saving_min numeric)
LANGUAGE sql STABLE AS $body$
SELECT q.clinic_id::int AS clinic_id, q.first_pickup::int AS first_pickup, q.second_pickup::int AS second_pickup, q.vehicle_kept::int AS vehicle_kept, q.vehicle_freed::int AS vehicle_freed, q.first_appointment::timestamp AS first_appointment, q.second_appointment::timestamp AS second_appointment, q.distance_between_patients_m::double precision AS distance_between_patients_m, q.est_distance_saving_m::double precision AS est_distance_saving_m, q.est_time_saving_min::numeric AS est_time_saving_min
FROM (
    WITH appt AS (
        SELECT a.patient_id, a.patrol_car_id, a.scheduled_start, d.clinic_id,
               p.current_location AS pickup_loc,
               pc.current_location AS car_loc,
               c.clinic_location
        FROM appointment a
        JOIN doctor     d  ON d.doctor_id = a.doctor_id
        JOIN clinic     c  ON c.clinic_id = d.clinic_id
        JOIN patient    p  ON p.patient_id = a.patient_id
        JOIN patrol_car pc ON pc.patrol_car_id = a.patrol_car_id
        WHERE a.scheduled_start >= $1::timestamp
          AND a.scheduled_start <  $2::timestamp
          AND COALESCE(a.status, 'scheduled') <> 'cancelled'
    )
    SELECT x.clinic_id,
           x.patient_id AS first_pickup, y.patient_id AS second_pickup,
           x.patrol_car_id AS vehicle_kept, y.patrol_car_id AS vehicle_freed,
           x.scheduled_start AS first_appointment, y.scheduled_start AS second_appointment,
           ROUND(ST_Distance(x.pickup_loc::geography, y.pickup_loc::geography)) AS distance_between_patients_m,
           ROUND(s.saving_m)                          AS est_distance_saving_m,
           ROUND((s.saving_m / 8.33 / 60)::numeric, 1) AS est_time_saving_min
    FROM appt x
    JOIN appt y
      ON y.clinic_id = x.clinic_id
     AND y.patrol_car_id <> x.patrol_car_id
     AND y.patient_id    <> x.patient_id
     AND ABS(EXTRACT(EPOCH FROM (x.scheduled_start - y.scheduled_start))) <= $4::int * 60
     AND ST_DWithin(x.pickup_loc::geography, y.pickup_loc::geography, $3::float8)
    CROSS JOIN LATERAL (
        SELECT ST_Distance(x.pickup_loc::geography, x.clinic_location::geography)
             + ST_Distance(y.car_loc::geography,    y.pickup_loc::geography)
             - ST_Distance(x.pickup_loc::geography, y.pickup_loc::geography) AS saving_m
    ) s
    WHERE s.saving_m > 0
    ORDER BY s.saving_m DESC
    LIMIT 50
) q;
$body$;


-- role: manager
-- Areas that contain patients but have no patrol car covering them on the
-- given day, or no doctor practising in them.
DROP FUNCTION IF EXISTS areas_coverage_gaps(date);
CREATE FUNCTION areas_coverage_gaps(p_day date)
RETURNS TABLE (area_id int, patients bigint, cars_covering bigint, doctors_practicing bigint, gap text)
LANGUAGE sql STABLE AS $body$
SELECT q.area_id::int AS area_id, q.patients::bigint AS patients, q.cars_covering::bigint AS cars_covering, q.doctors_practicing::bigint AS doctors_practicing, q.gap::text AS gap
FROM (
    SELECT g.area_id, g.patients, g.cars_covering, g.doctors_practicing,
           CASE WHEN g.cars_covering = 0 AND g.doctors_practicing = 0 THEN 'no car and no doctor'
                WHEN g.cars_covering = 0 THEN 'no car'
                ELSE 'no doctor' END AS gap
    FROM (
        SELECT a.area_id,
               (SELECT COUNT(*) FROM patient p
                WHERE ST_Covers(a.geographical_area, p.current_location)) AS patients,
               (SELECT COUNT(DISTINCT cv.patrol_car_id) FROM covers cv
                WHERE cv.area_id = a.area_id AND cv.operation_day = $1::date) AS cars_covering,
               (SELECT COUNT(*) FROM practices_in pi
                WHERE pi.area_id = a.area_id) AS doctors_practicing
        FROM area a
    ) g
    WHERE g.patients > 0 AND (g.cars_covering = 0 OR g.doctors_practicing = 0)
    ORDER BY g.patients DESC, g.area_id
) q;
$body$;


-- role: manager (data quality / coverage hole)
DROP FUNCTION IF EXISTS patients_outside_areas();
CREATE FUNCTION patients_outside_areas()
RETURNS TABLE (patient_id int, full_name text, patient_lat double precision, patient_lon double precision)
LANGUAGE sql STABLE AS $body$
SELECT q.patient_id::int AS patient_id, q.full_name::text AS full_name, q.patient_lat::double precision AS patient_lat, q.patient_lon::double precision AS patient_lon
FROM (
    SELECT p.patient_id, p.full_name,
           ST_Y(p.current_location) AS patient_lat,
           ST_X(p.current_location) AS patient_lon
    FROM patient p
    WHERE p.current_location IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM area a
                      WHERE ST_Covers(a.geographical_area, p.current_location))
    ORDER BY p.patient_id
) q;
$body$;


-- role: manager (data quality: overlapping areas)
DROP FUNCTION IF EXISTS patients_in_multiple_areas();
CREATE FUNCTION patients_in_multiple_areas()
RETURNS TABLE (patient_id int, full_name text, area_count bigint, area_ids int[], patient_lat double precision, patient_lon double precision)
LANGUAGE sql STABLE AS $body$
SELECT q.patient_id::int AS patient_id, q.full_name::text AS full_name, q.area_count::bigint AS area_count, q.area_ids::int[] AS area_ids, q.patient_lat::double precision AS patient_lat, q.patient_lon::double precision AS patient_lon
FROM (
    SELECT p.patient_id, p.full_name,
           COUNT(a.area_id)                        AS area_count,
           array_agg(a.area_id ORDER BY a.area_id) AS area_ids,
           ST_Y(p.current_location)                AS patient_lat,
           ST_X(p.current_location)                AS patient_lon
    FROM patient p
    JOIN area a ON ST_Covers(a.geographical_area, p.current_location)
    GROUP BY p.patient_id, p.full_name, p.current_location
    HAVING COUNT(a.area_id) > 1
    ORDER BY area_count DESC, p.patient_id
) q;
$body$;


-- role: manager
-- Appointments per km2 and per doctor for each area (patients are assigned to
-- the area containing their current location).
DROP FUNCTION IF EXISTS area_workload(timestamp, timestamp);
CREATE FUNCTION area_workload(p_from_time timestamp, p_to_time timestamp)
RETURNS TABLE (area_id int, area_km2 numeric, patients bigint, appointments bigint, doctors bigint, appointments_per_km2 numeric, appointments_per_doctor numeric)
LANGUAGE sql STABLE AS $body$
SELECT q.area_id::int AS area_id, q.area_km2::numeric AS area_km2, q.patients::bigint AS patients, q.appointments::bigint AS appointments, q.doctors::bigint AS doctors, q.appointments_per_km2::numeric AS appointments_per_km2, q.appointments_per_doctor::numeric AS appointments_per_doctor
FROM (
    SELECT a.area_id,
           ROUND((ST_Area(a.geographical_area::geography) / 1000000.0)::numeric, 2) AS area_km2,
           COUNT(DISTINCT p.patient_id)      AS patients,
           COUNT(DISTINCT ap.appointment_id) AS appointments,
           (SELECT COUNT(*) FROM practices_in pi WHERE pi.area_id = a.area_id) AS doctors,
           ROUND((COUNT(DISTINCT ap.appointment_id)
                  / NULLIF(ST_Area(a.geographical_area::geography) / 1000000.0, 0))::numeric, 2) AS appointments_per_km2,
           ROUND(COUNT(DISTINCT ap.appointment_id)::numeric
                 / NULLIF((SELECT COUNT(*) FROM practices_in pi WHERE pi.area_id = a.area_id), 0), 2) AS appointments_per_doctor
    FROM area a
    LEFT JOIN patient p ON ST_Covers(a.geographical_area, p.current_location)
    LEFT JOIN appointment ap
           ON ap.patient_id = p.patient_id
          AND ap.scheduled_start >= $1::timestamp
          AND ap.scheduled_start <  $2::timestamp
          AND COALESCE(ap.status, 'scheduled') <> 'cancelled'
    GROUP BY a.area_id
    ORDER BY appointments_per_km2 DESC NULLS LAST, a.area_id
) q;
$body$;


-- role: manager | RQ-12
-- Patients with an ongoing treatment and at least $3 appointments in the
-- window whose nearest clinic is farther than $4 metres, grouped into
-- clusters (DBSCAN, eps $5 metres, at least $6 patients).
-- Travel burden = round trip to the nearest clinic x visits per month
-- (straight-line distance).
DROP FUNCTION IF EXISTS underserved_recurring_patients(timestamp, timestamp, int, double precision, double precision, int);
CREATE FUNCTION underserved_recurring_patients(p_from_time timestamp, p_to_time timestamp, p_min_visits int, p_min_distance_m double precision, p_eps_m double precision, p_min_patients int)
RETURNS TABLE (cluster_id int, patients bigint, patient_ids int[], avg_visits_per_month numeric, nearest_clinic_id int, avg_distance_to_clinic_m double precision, est_monthly_round_trip_km numeric, potential_pickups_per_month numeric, center_lat double precision, center_lon double precision)
LANGUAGE sql STABLE AS $body$
SELECT q.cluster_id::int AS cluster_id, q.patients::bigint AS patients, q.patient_ids::int[] AS patient_ids, q.avg_visits_per_month::numeric AS avg_visits_per_month, q.nearest_clinic_id::int AS nearest_clinic_id, q.avg_distance_to_clinic_m::double precision AS avg_distance_to_clinic_m, q.est_monthly_round_trip_km::numeric AS est_monthly_round_trip_km, q.potential_pickups_per_month::numeric AS potential_pickups_per_month, q.center_lat::double precision AS center_lat, q.center_lon::double precision AS center_lon
FROM (
    WITH recurring AS (
        SELECT p.patient_id, p.current_location AS loc,
               COUNT(a.appointment_id) AS visits,
               GREATEST(EXTRACT(EPOCH FROM ($2::timestamp - $1::timestamp))::float8 / 2592000.0, 1.0) AS months
        FROM patient p
        JOIN appointment a
          ON a.patient_id = p.patient_id
         AND a.scheduled_start >= $1::timestamp
         AND a.scheduled_start <  $2::timestamp
         AND COALESCE(a.status, 'scheduled') <> 'cancelled'
        WHERE p.current_location IS NOT NULL
          AND EXISTS (SELECT 1 FROM treatment t
                      WHERE t.patient_id = p.patient_id AND t.is_ongoing)
        GROUP BY p.patient_id, p.current_location
        HAVING COUNT(a.appointment_id) >= $3::int
    ),
    nearest AS (
        SELECT r.*, n.clinic_id, n.dist_m
        FROM recurring r
        CROSS JOIN LATERAL (
            SELECT c.clinic_id,
                   ST_Distance(c.clinic_location::geography, r.loc::geography) AS dist_m
            FROM clinic c
            ORDER BY c.clinic_location::geography <-> r.loc::geography
            LIMIT 1
        ) n
        WHERE n.dist_m > $4::float8
    ),
    clustered AS (
        SELECT n.*,
               ST_ClusterDBSCAN(ST_Transform(n.loc, 3826), eps := $5::float8, minpoints := $6::int) OVER () AS cluster_id
        FROM nearest n
    )
    SELECT cluster_id,
           COUNT(*)                                          AS patients,
           array_agg(patient_id ORDER BY patient_id)         AS patient_ids,
           ROUND(AVG(visits / months)::numeric, 1)           AS avg_visits_per_month,
           mode() WITHIN GROUP (ORDER BY clinic_id)          AS nearest_clinic_id,
           ROUND(AVG(dist_m))                                AS avg_distance_to_clinic_m,
           ROUND((SUM(dist_m * 2 * visits / months) / 1000.0)::numeric) AS est_monthly_round_trip_km,
           ROUND(SUM(visits / months)::numeric)              AS potential_pickups_per_month,
           ST_Y(ST_Centroid(ST_Collect(loc)))                AS center_lat,
           ST_X(ST_Centroid(ST_Collect(loc)))                AS center_lon
    FROM clustered
    WHERE cluster_id IS NOT NULL
    GROUP BY cluster_id
    ORDER BY est_monthly_round_trip_km DESC
) q;
$body$;


-- role: admin | feature: patrol-car coverage at a time
-- Operational cars (is_available) whose coverage area contains the point and
-- whose coverage window on that day includes the requested time
-- (start_hour <= time < end_hour). Nearest first.
DROP FUNCTION IF EXISTS find_covering_patrol_cars(double precision, double precision, timestamp);
CREATE FUNCTION find_covering_patrol_cars(p_lon double precision, p_lat double precision, p_at_time timestamp)
RETURNS TABLE (patrol_car_id int, area_id int, operation_day date, start_hour time, end_hour time, vehicle_lat double precision, vehicle_lon double precision, distance_m double precision)
LANGUAGE sql STABLE AS $body$
SELECT q.patrol_car_id::int AS patrol_car_id, q.area_id::int AS area_id, q.operation_day::date AS operation_day, q.start_hour::time AS start_hour, q.end_hour::time AS end_hour, q.vehicle_lat::double precision AS vehicle_lat, q.vehicle_lon::double precision AS vehicle_lon, q.distance_m::double precision AS distance_m
FROM (
    SELECT pc.patrol_car_id, cv.area_id, cv.operation_day, cv.start_hour, cv.end_hour,
           ST_Y(pc.current_location) AS vehicle_lat,
           ST_X(pc.current_location) AS vehicle_lon,
           ROUND(ST_Distance(pc.current_location::geography, pt.geom::geography)) AS distance_m
    FROM (SELECT ST_SetSRID(ST_MakePoint($1::float8, $2::float8), 4326) AS geom) pt
    JOIN area ar       ON ST_Covers(ar.geographical_area, pt.geom)
    JOIN covers cv     ON cv.area_id = ar.area_id
                      AND cv.operation_day = $3::timestamp::date
                      AND cv.start_hour <= $3::timestamp::time
                      AND cv.end_hour   >  $3::timestamp::time
    JOIN patrol_car pc ON pc.patrol_car_id = cv.patrol_car_id
    WHERE pc.is_available
    ORDER BY distance_m, pc.patrol_car_id
) q;
$body$;


-- role: admin | feature: nearest available car
-- Operational = is_available and has an operating_schedule row for that day.
-- Unassigned = no non-cancelled appointment overlapping [from_time, to_time).
DROP FUNCTION IF EXISTS find_nearest_available_car(double precision, double precision, timestamp, timestamp, int);
CREATE FUNCTION find_nearest_available_car(p_lon double precision, p_lat double precision, p_from_time timestamp, p_to_time timestamp, p_how_many int DEFAULT 3)
RETURNS TABLE (rank bigint, patrol_car_id int, vehicle_lat double precision, vehicle_lon double precision, distance_m double precision)
LANGUAGE sql STABLE AS $body$
SELECT q.rank::bigint AS rank, q.patrol_car_id::int AS patrol_car_id, q.vehicle_lat::double precision AS vehicle_lat, q.vehicle_lon::double precision AS vehicle_lon, q.distance_m::double precision AS distance_m
FROM (
    SELECT ROW_NUMBER() OVER (ORDER BY n.distance_m, n.patrol_car_id) AS rank,
           n.patrol_car_id,
           ST_Y(n.current_location) AS vehicle_lat,
           ST_X(n.current_location) AS vehicle_lon,
           n.distance_m
    FROM (SELECT ST_SetSRID(ST_MakePoint($1::float8, $2::float8), 4326) AS geom) pt
    CROSS JOIN LATERAL (
        SELECT pc.patrol_car_id, pc.current_location,
               ROUND(ST_Distance(pc.current_location::geography, pt.geom::geography)) AS distance_m
        FROM patrol_car pc
        WHERE pc.is_available
          AND EXISTS (SELECT 1 FROM operating_schedule os
                      WHERE os.patrol_car_id = pc.patrol_car_id
                        AND os.operation_day = $3::timestamp::date)
          AND NOT EXISTS (SELECT 1 FROM appointment x
                          WHERE x.patrol_car_id = pc.patrol_car_id
                            AND COALESCE(x.status, 'scheduled') <> 'cancelled'
                            AND x.scheduled_start < $4::timestamp
                            AND x.scheduled_end   > $3::timestamp)
        ORDER BY pc.current_location::geography <-> pt.geom::geography
        LIMIT $5::int
    ) n
    ORDER BY rank
) q;
$body$;


-- role: admin, manager | feature: patients in an area
DROP FUNCTION IF EXISTS get_patients_in_area(int);
CREATE FUNCTION get_patients_in_area(p_area_id int)
RETURNS TABLE (patient_id int, full_name text, patient_lat double precision, patient_lon double precision)
LANGUAGE sql STABLE AS $body$
SELECT q.patient_id::int AS patient_id, q.full_name::text AS full_name, q.patient_lat::double precision AS patient_lat, q.patient_lon::double precision AS patient_lon
FROM (
    SELECT p.patient_id, p.full_name,
           ST_Y(p.current_location) AS patient_lat,
           ST_X(p.current_location) AS patient_lon
    FROM area a
    JOIN patient p ON ST_Covers(a.geographical_area, p.current_location)
    WHERE a.area_id = $1::int
    ORDER BY p.patient_id
) q;
$body$;


-- role: admin | feature: traffic near a route
-- Traffic sections active at a time, optionally limited to the ones that touch a
-- stored route (within 20 m) and/or intersect a search area.
--   route_id and area_id both NULL -> every traffic section on the map
--   route_id and/or area_id given   -> only sections touching that route OR area
-- at_time NULL = any time; otherwise only incidents active at that time
-- (start_time <= at_time, end_time NULL = still active).
DROP FUNCTION IF EXISTS get_traffic_conditions(int, int, timestamp);
CREATE FUNCTION get_traffic_conditions(p_route_id int DEFAULT NULL, p_area_id int DEFAULT NULL, p_at_time timestamp DEFAULT NULL)
RETURNS TABLE (condition_id int, condition_type text, road_section_geojson text, travel_time interval, is_closed boolean, start_time timestamp, end_time timestamp)
LANGUAGE sql STABLE AS $body$
SELECT q.condition_id::int AS condition_id, q.condition_type::text AS condition_type, q.road_section_geojson::text AS road_section_geojson, q.travel_time::interval AS travel_time, q.is_closed::boolean AS is_closed, q.start_time::timestamp AS start_time, q.end_time::timestamp AS end_time
FROM (
    SELECT tc.condition_id, tc.condition_type,
           ST_AsGeoJSON(tc.road_section) AS road_section_geojson,
           tc.travel_time,
           (tc.travel_time IS NULL) AS is_closed,
           tc.start_time, tc.end_time
    FROM traffic_condition tc
    WHERE (   ($1::int IS NULL AND $2::int IS NULL)
           OR ($1::int IS NOT NULL AND EXISTS (
                  SELECT 1 FROM route r
                  WHERE r.route_id = $1::int
                    AND ST_DWithin(r.path::geography, tc.road_section::geography, 20)))
           OR ($2::int IS NOT NULL AND EXISTS (
                  SELECT 1 FROM area a
                  WHERE a.area_id = $2::int
                    AND ST_Intersects(a.geographical_area, tc.road_section))))
      AND ($3::timestamp IS NULL
           OR (tc.start_time <= $3::timestamp
               AND (tc.end_time IS NULL OR tc.end_time > $3::timestamp)))
    ORDER BY tc.start_time DESC, tc.condition_id
) q;
$body$;
