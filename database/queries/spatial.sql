
-- =====================================================================
-- FROM THE FEATURES BRIEF (names match the "Suggested function" column)
-- =====================================================================

-- name: find_covering_patrol_cars
-- role: admin | feature: patrol-car coverage at a time
-- Operational cars (is_available) whose coverage area contains the point and
-- whose coverage window on that day includes the requested time
-- (start_hour <= time < end_hour). Nearest first.
-- params: $1 lon float8, $2 lat float8, $3 at_time timestamp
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
ORDER BY distance_m, pc.patrol_car_id;


-- name: find_nearest_available_car
-- role: admin | feature: nearest available car
-- Operational = is_available and has an operating_schedule row for that day.
-- Unassigned = no non-cancelled appointment overlapping [from_time, to_time).
-- params: $1 lon float8, $2 lat float8, $3 from_time timestamp,
--         $4 to_time timestamp, $5 how_many int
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
ORDER BY rank;


-- name: get_patients_in_area
-- role: admin, manager | feature: patients in an area
-- params: $1 area_id int
SELECT p.patient_id, p.full_name,
       ST_Y(p.current_location) AS patient_lat,
       ST_X(p.current_location) AS patient_lon
FROM area a
JOIN patient p ON ST_Covers(a.geographical_area, p.current_location)
WHERE a.area_id = $1::int
ORDER BY p.patient_id;


-- name: get_traffic_conditions
-- role: admin | feature: traffic near a route
-- Traffic sections that touch a stored route (within 20 m) OR a search area.
-- Pass route_id, area_id, or both; leave the other NULL. at_time NULL = any time;
-- otherwise only incidents active at that time (end_time NULL = still active).
-- params: $1 route_id int (nullable), $2 area_id int (nullable), $3 at_time timestamp (nullable)
SELECT tc.condition_id, tc.condition_type,
       ST_AsGeoJSON(tc.road_section) AS road_section_geojson,
       tc.travel_time,
       (tc.travel_time IS NULL) AS is_closed,
       tc.start_time, tc.end_time
FROM traffic_condition tc
WHERE (   ($1::int IS NOT NULL AND EXISTS (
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
ORDER BY tc.start_time DESC, tc.condition_id;

----------------------------------------------------------------------------------------------

-- name: area_containing_patient
-- role: patient | SQ-01
-- params: $1 patient_id int
SELECT a.area_id,
       ST_AsGeoJSON(ST_Boundary(a.geographical_area)) AS area_boundary_geojson,
       p.patient_id,
       ST_Y(p.current_location) AS patient_lat,
       ST_X(p.current_location) AS patient_lon
FROM patient p
JOIN area a ON ST_Covers(a.geographical_area, p.current_location)
WHERE p.patient_id = $1::int
ORDER BY a.area_id;


-- name: clinics_near_patient
-- role: patient | SQ-02
-- params: $1 patient_id int, $2 radius_m float8
SELECT c.clinic_id, c.clinic_name, c.clinic_address,
       ST_Y(c.clinic_location) AS clinic_lat,
       ST_X(c.clinic_location) AS clinic_lon,
       ROUND(ST_Distance(c.clinic_location::geography, p.current_location::geography)) AS distance_m
FROM patient p
JOIN clinic c
  ON ST_DWithin(c.clinic_location::geography, p.current_location::geography, $2::float8)
WHERE p.patient_id = $1::int
ORDER BY distance_m, c.clinic_id;


-- name: nearest_clinics
-- role: patient | SQ-04 (rank 1 = nearest, the rest are alternatives)
-- params: $1 patient_id int, $2 how_many int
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
ORDER BY rank;


-- name: patient_in_clinic_service_area
-- role: patient | SQ-07
-- Service area of a clinic = union of the areas its doctors practise in
-- (doctor -> practices_in -> area).
-- params: $1 patient_id int, $2 clinic_id int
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
WHERE p.patient_id = $1::int;


-- =====================================================================
-- DISTANCES (SQ-08)
-- =====================================================================

-- name: distance_patient_clinic
-- role: patient, admin | SQ-08
-- params: $1 patient_id int, $2 clinic_id int
SELECT p.patient_id, c.clinic_id, c.clinic_name,
       ROUND(ST_Distance(p.current_location::geography, c.clinic_location::geography)) AS distance_m
FROM patient p, clinic c
WHERE p.patient_id = $1::int AND c.clinic_id = $2::int;


-- name: distance_patient_car
-- role: admin | SQ-08
-- params: $1 patient_id int, $2 patrol_car_id int
SELECT p.patient_id, pc.patrol_car_id,
       ROUND(ST_Distance(p.current_location::geography, pc.current_location::geography)) AS distance_m
FROM patient p, patrol_car pc
WHERE p.patient_id = $1::int AND pc.patrol_car_id = $2::int;


-- name: distance_patient_patient
-- role: admin | SQ-08
-- params: $1 patient_id int, $2 other_patient_id int
SELECT p1.patient_id AS patient_1, p2.patient_id AS patient_2,
       ROUND(ST_Distance(p1.current_location::geography, p2.current_location::geography)) AS distance_m
FROM patient p1, patient p2
WHERE p1.patient_id = $1::int AND p2.patient_id = $2::int;


-- name: distance_between_points
-- role: any | SQ-08 (two arbitrary coordinates, e.g. picked on the map)
-- params: $1 lon_a float8, $2 lat_a float8, $3 lon_b float8, $4 lat_b float8
SELECT ROUND(ST_Distance(
           ST_SetSRID(ST_MakePoint($1::float8, $2::float8), 4326)::geography,
           ST_SetSRID(ST_MakePoint($3::float8, $4::float8), 4326)::geography)) AS distance_m;


-- =====================================================================
-- ADMIN / DOCTOR: patients, cars, areas
-- =====================================================================

-- name: patients_near_clinic
-- role: admin, doctor | SQ-03
-- params: $1 clinic_id int, $2 radius_m float8
SELECT p.patient_id, p.full_name,
       ST_Y(p.current_location) AS patient_lat,
       ST_X(p.current_location) AS patient_lon,
       ROUND(ST_Distance(p.current_location::geography, c.clinic_location::geography)) AS distance_m
FROM clinic c
JOIN patient p
  ON ST_DWithin(p.current_location::geography, c.clinic_location::geography, $2::float8)
WHERE c.clinic_id = $1::int
ORDER BY distance_m, p.patient_id;


-- name: nearest_available_cars
-- role: admin | SQ-05
-- params: $1 patient_id int, $2 how_many int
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
ORDER BY rank;


-- name: patients_in_car_radius
-- role: admin | SQ-06
-- params: $1 patrol_car_id int, $2 radius_m float8
SELECT p.patient_id, p.full_name,
       ST_Y(p.current_location) AS patient_lat,
       ST_X(p.current_location) AS patient_lon,
       ROUND(ST_Distance(p.current_location::geography, pc.current_location::geography)) AS distance_m
FROM patrol_car pc
JOIN patient p
  ON ST_DWithin(p.current_location::geography, pc.current_location::geography, $2::float8)
WHERE pc.patrol_car_id = $1::int
ORDER BY distance_m, p.patient_id;


-- name: clinics_near_area
-- role: manager | SQ-09 (distance 0 = clinic is inside the area)
-- params: $1 area_id int, $2 radius_m float8
SELECT c.clinic_id, c.clinic_name, c.clinic_address,
       ST_Y(c.clinic_location) AS clinic_lat,
       ST_X(c.clinic_location) AS clinic_lon,
       ROUND(ST_Distance(c.clinic_location::geography, a.geographical_area::geography)) AS distance_m
FROM area a
JOIN clinic c
  ON ST_DWithin(c.clinic_location::geography, a.geographical_area::geography, $2::float8)
WHERE a.area_id = $1::int
ORDER BY distance_m, c.clinic_id;


-- name: doctor_area_patients
-- role: doctor
-- Patients whose current location is inside an area the doctor practises in.
-- params: $1 doctor_id int
SELECT a.area_id, p.patient_id, p.full_name,
       ST_Y(p.current_location) AS patient_lat,
       ST_X(p.current_location) AS patient_lon
FROM practices_in pi
JOIN area a    ON a.area_id = pi.area_id
JOIN patient p ON ST_Covers(a.geographical_area, p.current_location)
WHERE pi.doctor_id = $1::int
ORDER BY a.area_id, p.patient_id;


-- =====================================================================
-- ADMIN: dispatch and transport (stored routes only)
-- =====================================================================

-- name: dispatch_candidates
-- role: admin
-- Cars that can take a pickup appointment, nearest first. A car qualifies when
-- it is available, operates that day, covers the patient's area during the
-- appointment window, has an available crew member, carries available
-- equipment of the requested type (NULL = any) and has no overlapping booking.
-- params: $1 appointment_id int, $2 how_many int, $3 equipment_type text (nullable)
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
ORDER BY rank;


-- name: car_trip_route
-- role: admin | RQ-01 / RQ-06 (stored route, latest calculation of the car)
-- visit_order 1 = leg from the car's position to the first patient.
-- params: $1 patrol_car_id int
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
ORDER BY r.visit_order;


-- name: pickup_candidates_near_route
-- role: admin | RQ-05
-- Patients close to a car's stored trip who are not already on it.
-- Extra distance is estimated as 2 x distance to the route, travelled at the
-- trip's own average speed.
-- params: $1 patrol_car_id int, $2 max_distance_m float8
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
ORDER BY distance_from_route_m, p.patient_id;


-- name: active_traffic_incidents
-- role: admin
-- params: $1 at_time timestamp
SELECT tc.condition_id, tc.condition_type,
       ST_AsGeoJSON(tc.road_section) AS road_section_geojson,
       tc.travel_time, tc.start_time, tc.end_time,
       (SELECT COUNT(*) FROM route r
        WHERE ST_DWithin(r.path::geography, tc.road_section::geography, 20)) AS stored_routes_affected
FROM traffic_condition tc
WHERE tc.start_time <= $1::timestamp
  AND (tc.end_time IS NULL OR tc.end_time > $1::timestamp)
ORDER BY tc.start_time DESC, tc.condition_id;


-- name: routes_affected_by_incident
-- role: admin | RQ-08
-- travel_time IS NULL on the incident = road closed.
-- Estimated delay = incident travel time minus normal time for that section
-- (section length / route average speed). Null when closed.
-- params: $1 condition_id int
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
ORDER BY r.patrol_car_id, r.visit_order;


-- name: pickup_groups
-- role: admin | RQ-04
-- Pickup patients (appointments with a car) who go to the same clinic in the
-- same time slot and live close together. Slots are fixed windows, so two
-- visits just either side of a slot boundary are not grouped.
-- params: $1 from_time timestamp, $2 to_time timestamp, $3 eps_m float8, $4 slot_minutes int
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
ORDER BY cl.clinic_id, window_start;


-- name: combinable_pickup_trips
-- role: admin | RQ-11
-- Pairs of pickup appointments on different cars, same clinic, start times
-- close together, pick-up points close together. If car X also collects Y,
-- car Y is freed:  saving = d(X, clinic) + d(car Y, Y) - d(X, Y)
-- (straight-line estimate; ~30 km/h for the time saving; vehicle capacity is
-- not modelled).
-- params: $1 from_time timestamp, $2 to_time timestamp, $3 max_gap_m float8, $4 max_minutes int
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
LIMIT 50;


-- =====================================================================
-- MANAGER: coverage, data quality, planning
-- =====================================================================

-- name: areas_coverage_gaps
-- role: manager
-- Areas that contain patients but have no patrol car covering them on the
-- given day, or no doctor practising in them.
-- params: $1 day date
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
ORDER BY g.patients DESC, g.area_id;


-- name: patients_outside_areas
-- role: manager (data quality / coverage hole)
-- params: (none)
SELECT p.patient_id, p.full_name,
       ST_Y(p.current_location) AS patient_lat,
       ST_X(p.current_location) AS patient_lon
FROM patient p
WHERE p.current_location IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM area a
                  WHERE ST_Covers(a.geographical_area, p.current_location))
ORDER BY p.patient_id;


-- name: patients_in_multiple_areas
-- role: manager (data quality: overlapping areas)
-- params: (none)
SELECT p.patient_id, p.full_name,
       COUNT(a.area_id)                        AS area_count,
       array_agg(a.area_id ORDER BY a.area_id) AS area_ids,
       ST_Y(p.current_location)                AS patient_lat,
       ST_X(p.current_location)                AS patient_lon
FROM patient p
JOIN area a ON ST_Covers(a.geographical_area, p.current_location)
GROUP BY p.patient_id, p.full_name, p.current_location
HAVING COUNT(a.area_id) > 1
ORDER BY area_count DESC, p.patient_id;


-- name: area_workload
-- role: manager
-- Appointments per km2 and per doctor for each area (patients are assigned to
-- the area containing their current location).
-- params: $1 from_time timestamp, $2 to_time timestamp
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
ORDER BY appointments_per_km2 DESC NULLS LAST, a.area_id;


-- name: underserved_recurring_patients
-- role: manager | RQ-12
-- Patients with an ongoing treatment and at least $3 appointments in the
-- window whose nearest clinic is farther than $4 metres, grouped into
-- clusters (DBSCAN, eps $5 metres, at least $6 patients).
-- Travel burden = round trip to the nearest clinic x visits per month
-- (straight-line distance).
-- params: $1 from_time timestamp, $2 to_time timestamp, $3 min_visits int,
--         $4 min_distance_m float8, $5 eps_m float8, $6 min_patients int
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
ORDER BY est_monthly_round_trip_km DESC;
