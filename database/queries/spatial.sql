-- spatial.sql
-- Find operational patrol cars covering a longitude/latitude at a given
-- local day and time. Coverage is determined by the COVERS polygon and
-- its configured time window. This query does not check appointment conflicts.

CREATE OR REPLACE FUNCTION find_covering_patrol_cars(
    p_longitude DOUBLE PRECISION,
    p_latitude DOUBLE PRECISION,
    p_operation_day VARCHAR,
    p_at_time TIME
)
RETURNS TABLE (
    patrol_car_id BIGINT,
    area_id BIGINT,
    coverage_start TIME,
    coverage_end TIME
)
LANGUAGE sql
STABLE
AS $$
    SELECT
        pc.patrol_car_id,
        c.area_id,
        c.start_hour AS coverage_start,
        c.end_hour AS coverage_end
    FROM patrol_car AS pc
    JOIN covers AS c
        ON c.patrol_car_id = pc.patrol_car_id
    JOIN area AS ar
        ON ar.area_id = c.area_id
    WHERE pc.operational_status = 'OPERATIONAL'
      AND c.operation_day = UPPER(p_operation_day)
      AND p_at_time >= c.start_hour
      AND p_at_time < c.end_hour
      AND ST_Covers(
            ar.geographical_area,
            ST_SetSRID(ST_MakePoint(p_longitude, p_latitude), 4326)
          )
    ORDER BY pc.patrol_car_id, c.area_id;
$$;
