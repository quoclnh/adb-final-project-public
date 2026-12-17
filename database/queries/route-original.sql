-- route.sql
-- Retrieve one route plan and its ordered stops.
-- This reads persisted route data; it does not calculate or optimize a route.

CREATE OR REPLACE FUNCTION get_route_plan(
    p_route_plan_id BIGINT
)
RETURNS TABLE (
    route_plan_id BIGINT,
    patrol_car_id BIGINT,
    planned_start_time TIMESTAMPTZ,
    planned_end_time TIMESTAMPTZ,
    route_path_geojson TEXT,
    total_distance DOUBLE PRECISION,
    estimated_travel_time INTEGER,
    route_status VARCHAR,
    calculated_at TIMESTAMPTZ,
    stop_order INTEGER,
    appointment_id BIGINT,
    estimated_arrival TIMESTAMPTZ,
    estimated_departure TIMESTAMPTZ
)
LANGUAGE sql
STABLE
AS $$
    SELECT
        rp.route_plan_id,
        rp.patrol_car_id,
        rp.planned_start_time,
        rp.planned_end_time,
        CASE
            WHEN rp.route_path IS NULL THEN NULL
            ELSE ST_AsGeoJSON(rp.route_path)
        END AS route_path_geojson,
        rp.total_distance,
        rp.estimated_travel_time,
        rp.status AS route_status,
        rp.calculated_at,
        rs.stop_order,
        rs.appointment_id,
        rs.estimated_arrival,
        rs.estimated_departure
    FROM route_plan AS rp
    LEFT JOIN route_stop AS rs
        ON rs.route_plan_id = rp.route_plan_id
    WHERE rp.route_plan_id = p_route_plan_id
    ORDER BY rs.stop_order NULLS LAST;
$$;
