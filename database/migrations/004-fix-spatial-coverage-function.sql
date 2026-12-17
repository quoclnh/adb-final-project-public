CREATE OR REPLACE FUNCTION find_covering_patrol_cars(
    p_longitude DOUBLE PRECISION,
    p_latitude DOUBLE PRECISION,
    p_operation_day DATE,
    p_at_time TIME
)
RETURNS TABLE (
    patrol_car_id INTEGER,
    area_id INTEGER,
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
    JOIN operating_schedule AS os
        ON os.patrol_car_id = c.patrol_car_id
       AND os.operation_day = c.operation_day
    JOIN area AS ar
        ON ar.area_id = c.area_id
    WHERE pc.is_available
      AND c.operation_day = p_operation_day
      AND p_at_time >= c.start_hour
      AND p_at_time < c.end_hour
      AND ST_Covers(
            ar.geographical_area,
            ST_SetSRID(ST_MakePoint(p_longitude, p_latitude), 4326)
          )
    ORDER BY pc.patrol_car_id, c.area_id;
$$;
