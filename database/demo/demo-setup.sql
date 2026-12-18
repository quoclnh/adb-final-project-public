-- demo-setup.sql
-- Synthetic live demo for 21 December 2026, 13:00 to 17:00, in the districts of Taipei City.
-- Everything is static data. A demo clock (demo.now) decides which minute the app shows,
-- so cars move and traffic events appear as if they were live.
--
-- Run with psql on healthcare_db (needs PostGIS, pgRouting and the road tables ways and
-- ways_vertices_pgr):
--     psql -f demo-setup.sql
-- It can run again: it first removes the demo data it made before.
-- Remove all demo data (tables and graph):    SELECT demo.remove();
--
-- Rows it adds to the tables of the app, all removed again by demo.remove():
--   appointment          ids from 900001 (status 'scheduled', type 'Clinic pickup')
--   route                ids from 900001 (one row per leg of each trip)
--   traffic_condition    ids from 900001
--   doctor_availability  afternoon sessions on the demo day (listed in demo.added_session)
--   operating_schedule   and covers for the demo cars (listed in demo.added_schedule / added_cover)
-- Rows only for the demo live in the schema demo: clock, car_position, event, trip_stop.

\set ON_ERROR_STOP on
CREATE SCHEMA IF NOT EXISTS demo;

-- =====================================================================
-- 1. The demo clock
-- =====================================================================
CREATE TABLE IF NOT EXISTS demo.clock (
    id         INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    sim_start  TIMESTAMP NOT NULL,          -- 13:00 of the demo day
    sim_end    TIMESTAMP NOT NULL,          -- 17:00 of the demo day
    base_sim   TIMESTAMP NOT NULL,          -- demo time at the last start, resume or jump
    base_real  TIMESTAMPTZ NOT NULL,        -- real time at that moment
    running    BOOLEAN NOT NULL DEFAULT FALSE,
    speed      NUMERIC NOT NULL DEFAULT 60  -- demo seconds per real second (60 = 1 minute per second)
);

-- demo time now: frozen while paused, never past the end of the demo
CREATE OR REPLACE FUNCTION demo.now() RETURNS TIMESTAMP AS $$
    SELECT CASE WHEN c.running
                THEN LEAST(c.sim_end, c.base_sim + (clock_timestamp() - c.base_real) * c.speed)
                ELSE c.base_sim END
    FROM demo.clock c WHERE c.id = 1
$$ LANGUAGE sql VOLATILE;

CREATE OR REPLACE FUNCTION demo.start() RETURNS TIMESTAMP AS $$
    UPDATE demo.clock SET base_sim = sim_start, base_real = clock_timestamp(), running = TRUE WHERE id = 1;
    SELECT demo.now();
$$ LANGUAGE sql;

CREATE OR REPLACE FUNCTION demo.pause() RETURNS TIMESTAMP AS $$
    UPDATE demo.clock SET base_sim = demo.now(), base_real = clock_timestamp(), running = FALSE WHERE id = 1;
    SELECT demo.now();
$$ LANGUAGE sql;

CREATE OR REPLACE FUNCTION demo.resume() RETURNS TIMESTAMP AS $$
    UPDATE demo.clock SET base_real = clock_timestamp(), running = TRUE WHERE id = 1 AND NOT running;
    SELECT demo.now();
$$ LANGUAGE sql;

-- jump to a time of the demo day, for example demo.jump('14:20')
CREATE OR REPLACE FUNCTION demo.jump(p_time TIME) RETURNS TIMESTAMP AS $$
    UPDATE demo.clock
       SET base_sim = LEAST(sim_end, GREATEST(sim_start, sim_start::date + p_time)),
           base_real = clock_timestamp()
     WHERE id = 1;
    SELECT demo.now();
$$ LANGUAGE sql;

CREATE OR REPLACE FUNCTION demo.set_speed(p_speed NUMERIC) RETURNS TIMESTAMP AS $$
    UPDATE demo.clock SET base_sim = demo.now(), base_real = clock_timestamp(), speed = p_speed WHERE id = 1;
    SELECT demo.now();
$$ LANGUAGE sql;

-- =====================================================================
-- 2. Tables of the demo
-- =====================================================================
CREATE TABLE IF NOT EXISTS demo.added_session  (doctor_id INTEGER, available_day DATE, start_hour TIME);
CREATE TABLE IF NOT EXISTS demo.added_schedule (patrol_car_id INTEGER, operation_day DATE, old_hours NUMERIC);
CREATE TABLE IF NOT EXISTS demo.added_cover    (patrol_car_id INTEGER, operation_day DATE, area_id INTEGER);
-- afternoon covers of a borrowed car, taken away during the demo and put back by demo.remove()
CREATE TABLE IF NOT EXISTS demo.removed_cover  (LIKE public.covers);

-- one stop of a car trip: the clinic at the start, the patients, the clinic at the end
CREATE TABLE IF NOT EXISTS demo.trip_stop (
    patrol_car_id  INTEGER,
    stop_no        INTEGER,
    kind           TEXT,            -- 'clinic' or 'patient'
    patient_id     INTEGER,
    appointment_id INTEGER,
    clinic_id      INTEGER,
    vertex_id      BIGINT,
    location       geometry(Point, 4326),
    arrive_at      TIMESTAMP,
    leave_at       TIMESTAMP,
    PRIMARY KEY (patrol_car_id, stop_no)
);

-- one leg of a trip, between two stops. A leg can be planned again after an accident.
CREATE TABLE IF NOT EXISTS demo.leg (
    patrol_car_id INTEGER,
    leg_no        INTEGER,
    version       INTEGER,          -- 1 = plan of 13:00, 2 = new plan after an event
    route_id      INTEGER,
    depart_at     TIMESTAMP,
    arrive_at     TIMESTAMP,
    path          geometry(LineString, 4326),
    PRIMARY KEY (patrol_car_id, leg_no, version)
);

-- where each car is, minute by minute
CREATE TABLE IF NOT EXISTS demo.car_position (
    patrol_car_id INTEGER,
    at_minute     TIMESTAMP,
    location      geometry(Point, 4326),
    state         TEXT,             -- 'at clinic', 'driving', 'at patient', 'rerouted'
    heading_to    TEXT,
    PRIMARY KEY (patrol_car_id, at_minute)
);

-- events that the app shows as alerts at their time
CREATE TABLE IF NOT EXISTS demo.event (
    event_id       SERIAL PRIMARY KEY,
    at_time        TIMESTAMP,
    kind           TEXT,            -- 'traffic', 'accident', 'roadblock', 'priority', 'doctor', 'car'
    title          TEXT,
    detail         TEXT,
    patrol_car_id  INTEGER,
    appointment_id INTEGER,
    condition_id   INTEGER,
    location       geometry(Point, 4326)
);

-- =====================================================================
-- 2b. Keep the AGE graph in step with the demo rows
-- =====================================================================
-- graph_add puts the demo appointments, sessions and car days into healthcare_graph with the
-- same labels and properties as graph-population.sql. Every node and edge it adds is listed
-- here, so graph_remove takes away exactly those and the graph is as before.
CREATE TABLE IF NOT EXISTS demo.graph_node (label TEXT, id ag_catalog.graphid);
CREATE TABLE IF NOT EXISTS demo.graph_edge (label TEXT, id ag_catalog.graphid);
-- covers edges of borrowed cars, taken out of the graph during the demo
CREATE TABLE IF NOT EXISTS demo.graph_removed_edge (start_id ag_catalog.graphid, end_id ag_catalog.graphid, properties TEXT);
-- hours of car days that existed before, as they were in the graph
CREATE TABLE IF NOT EXISTS demo.graph_old_hours (id ag_catalog.graphid, properties TEXT);

CREATE OR REPLACE FUNCTION demo.graph_ready() RETURNS BOOLEAN AS $$
    SELECT to_regclass('healthcare_graph."Appointment"') IS NOT NULL
       AND to_regclass('healthcare_graph."Operating_Schedule"') IS NOT NULL
       AND to_regclass('healthcare_graph.covers') IS NOT NULL
$$ LANGUAGE sql STABLE;

CREATE OR REPLACE FUNCTION demo.graph_remove() RETURNS VOID AS $$
DECLARE l TEXT;
BEGIN
    IF NOT demo.graph_ready() THEN RETURN; END IF;
    FOR l IN SELECT DISTINCT label FROM demo.graph_edge LOOP
        EXECUTE format('DELETE FROM healthcare_graph.%I WHERE id IN (SELECT id FROM demo.graph_edge WHERE label = %L)', l, l);
    END LOOP;
    FOR l IN SELECT DISTINCT label FROM demo.graph_node LOOP
        EXECUTE format('DELETE FROM healthcare_graph.%I WHERE id IN (SELECT id FROM demo.graph_node WHERE label = %L)', l, l);
    END LOOP;
    INSERT INTO healthcare_graph.covers (start_id, end_id, properties)
    SELECT start_id, end_id, properties::ag_catalog.agtype FROM demo.graph_removed_edge;
    UPDATE healthcare_graph."Operating_Schedule" o SET properties = h.properties::ag_catalog.agtype
      FROM demo.graph_old_hours h WHERE o.id = h.id;
    TRUNCATE demo.graph_node, demo.graph_edge, demo.graph_removed_edge, demo.graph_old_hours;
END $$ LANGUAGE plpgsql SET search_path = ag_catalog, public, pg_temp;

CREATE OR REPLACE FUNCTION demo.graph_add() RETURNS TEXT AS $$
BEGIN
    IF NOT demo.graph_ready() THEN RETURN 'graph not found, skipped'; END IF;
    PERFORM demo.graph_remove();

    -- small maps from table keys to node ids
    CREATE TEMP TABLE g_patient ON COMMIT DROP AS
        SELECT id, (properties::text::jsonb ->> 'patient_id')::int AS k FROM healthcare_graph."Patient";
    CREATE TEMP TABLE g_doctor ON COMMIT DROP AS
        SELECT id, (properties::text::jsonb ->> 'doctor_id')::int AS k FROM healthcare_graph."Doctor";
    CREATE TEMP TABLE g_car ON COMMIT DROP AS
        SELECT id, (properties::text::jsonb ->> 'patrol_car_id')::int AS k FROM healthcare_graph."Patrol_Car";
    CREATE TEMP TABLE g_area ON COMMIT DROP AS
        SELECT id, (properties::text::jsonb ->> 'area_id')::int AS k FROM healthcare_graph."Area";

    -- Appointment nodes, then schedules, assigned_to, allocated_to
    WITH n AS (
        INSERT INTO healthcare_graph."Appointment" (properties)
        SELECT jsonb_build_object('appointment_id', appointment_id, 'priority', priority,
                                  'scheduled_start', scheduled_start::text, 'scheduled_end', scheduled_end::text,
                                  'status', status)::text::ag_catalog.agtype
        FROM public.appointment WHERE appointment_id >= 900001 ORDER BY appointment_id
        RETURNING id)
    INSERT INTO demo.graph_node SELECT 'Appointment', id FROM n;

    CREATE TEMP TABLE g_appt ON COMMIT DROP AS
        SELECT g.id, (g.properties::text::jsonb ->> 'appointment_id')::int AS k
        FROM healthcare_graph."Appointment" g WHERE g.id IN (SELECT id FROM demo.graph_node WHERE label = 'Appointment');

    WITH e AS (INSERT INTO healthcare_graph.schedules (start_id, end_id)
               SELECT p.id, ga.id FROM public.appointment a JOIN g_appt ga ON ga.k = a.appointment_id
               JOIN g_patient p ON p.k = a.patient_id RETURNING id)
    INSERT INTO demo.graph_edge SELECT 'schedules', id FROM e;
    WITH e AS (INSERT INTO healthcare_graph.assigned_to (start_id, end_id)
               SELECT ga.id, d.id FROM public.appointment a JOIN g_appt ga ON ga.k = a.appointment_id
               JOIN g_doctor d ON d.k = a.doctor_id RETURNING id)
    INSERT INTO demo.graph_edge SELECT 'assigned_to', id FROM e;
    WITH e AS (INSERT INTO healthcare_graph.allocated_to (start_id, end_id)
               SELECT ga.id, c.id FROM public.appointment a JOIN g_appt ga ON ga.k = a.appointment_id
               JOIN g_car c ON c.k = a.patrol_car_id RETURNING id)
    INSERT INTO demo.graph_edge SELECT 'allocated_to', id FROM e;

    -- Doctor_Availability nodes of the afternoon sessions, with Doctor -[has]->
    CREATE TEMP TABLE g_session ON COMMIT DROP AS
    WITH n AS (
        INSERT INTO healthcare_graph."Doctor_Availability" (properties)
        SELECT jsonb_build_object(
                 'doctor_id', da.doctor_id, 'available_day', da.available_day::text,
                 'start_hour', da.start_hour::text, 'end_hour', da.end_hour::text,
                 'availability_type', da.availability_type,
                 'starts_at', (da.available_day + da.start_hour)::text, 'ends_at', (da.available_day + da.end_hour)::text,
                 'slots', (EXTRACT(EPOCH FROM da.end_hour - da.start_hour) / 1800)::int)::text::ag_catalog.agtype
        FROM public.doctor_availability da JOIN demo.added_session s
          ON s.doctor_id = da.doctor_id AND s.available_day = da.available_day AND s.start_hour = da.start_hour
        RETURNING id, properties)
    SELECT id, (properties::text::jsonb ->> 'doctor_id')::int AS k FROM n;
    INSERT INTO demo.graph_node SELECT 'Doctor_Availability', id FROM g_session;
    WITH e AS (INSERT INTO healthcare_graph.has (start_id, end_id)
               SELECT d.id, s.id FROM g_session s JOIN g_doctor d ON d.k = s.k RETURNING id)
    INSERT INTO demo.graph_edge SELECT 'has', id FROM e;

    -- Operating_Schedule: new car days get a node and Patrol_Car -[has]->, days that existed get their new hours
    CREATE TEMP TABLE g_day ON COMMIT DROP AS
        SELECT id, (properties::text::jsonb ->> 'patrol_car_id')::int AS k,
               (properties::text::jsonb ->> 'operation_day')::date AS d
        FROM healthcare_graph."Operating_Schedule";
    INSERT INTO demo.graph_old_hours
    SELECT g.id, o.properties::text FROM g_day g JOIN demo.added_schedule a ON a.patrol_car_id = g.k AND a.operation_day = g.d
    JOIN healthcare_graph."Operating_Schedule" o ON o.id = g.id WHERE a.old_hours IS NOT NULL;
    UPDATE healthcare_graph."Operating_Schedule" o
       SET properties = (o.properties::text::jsonb || jsonb_build_object('hours_available', s.hours_available))::text::ag_catalog.agtype
      FROM demo.graph_old_hours h, g_day g, public.operating_schedule s
     WHERE o.id = h.id AND g.id = h.id AND s.patrol_car_id = g.k AND s.operation_day = g.d;
    WITH n AS (
        INSERT INTO healthcare_graph."Operating_Schedule" (properties)
        SELECT jsonb_build_object('patrol_car_id', s.patrol_car_id, 'operation_day', s.operation_day::text,
                                  'hours_available', s.hours_available)::text::ag_catalog.agtype
        FROM public.operating_schedule s JOIN demo.added_schedule a
          ON a.patrol_car_id = s.patrol_car_id AND a.operation_day = s.operation_day
        WHERE a.old_hours IS NULL
        RETURNING id, properties)
    INSERT INTO g_day SELECT id, (properties::text::jsonb ->> 'patrol_car_id')::int,
                             (properties::text::jsonb ->> 'operation_day')::date FROM n;
    INSERT INTO demo.graph_node
    SELECT 'Operating_Schedule', g.id FROM g_day g JOIN demo.added_schedule a
      ON a.patrol_car_id = g.k AND a.operation_day = g.d WHERE a.old_hours IS NULL;
    WITH e AS (INSERT INTO healthcare_graph.has (start_id, end_id)
               SELECT c.id, n.id FROM demo.graph_node n JOIN g_day g ON g.id = n.id JOIN g_car c ON c.k = g.k
               WHERE n.label = 'Operating_Schedule' RETURNING id)
    INSERT INTO demo.graph_edge SELECT 'has', id FROM e;

    -- covers: take out the afternoon covers of borrowed cars, add the demo covers
    WITH gone AS (
        DELETE FROM healthcare_graph.covers e
        USING demo.removed_cover r, g_day g, g_area ar
        WHERE g.k = r.patrol_car_id AND g.d = r.operation_day AND ar.k = r.area_id
          AND e.start_id = g.id AND e.end_id = ar.id
          AND e.properties::text::jsonb ->> 'start_hour' = r.start_hour::text
        RETURNING e.start_id, e.end_id, e.properties::text)
    INSERT INTO demo.graph_removed_edge SELECT * FROM gone;
    WITH e AS (INSERT INTO healthcare_graph.covers (start_id, end_id, properties)
               SELECT g.id, ar.id, jsonb_build_object('start_hour', c.start_hour::text,
                                                      'end_hour', c.end_hour::text)::text::ag_catalog.agtype
               FROM demo.added_cover a
               JOIN public.covers c ON c.patrol_car_id = a.patrol_car_id AND c.operation_day = a.operation_day
                                   AND c.area_id = a.area_id
               JOIN g_day g ON g.k = a.patrol_car_id AND g.d = a.operation_day
               JOIN g_area ar ON ar.k = a.area_id
               RETURNING id)
    INSERT INTO demo.graph_edge SELECT 'covers', id FROM e;

    DROP TABLE g_patient, g_doctor, g_car, g_area, g_appt, g_session, g_day;
    RETURN format('graph: %s nodes and %s edges added, %s covers edges taken out',
                  (SELECT count(*) FROM demo.graph_node), (SELECT count(*) FROM demo.graph_edge),
                  (SELECT count(*) FROM demo.graph_removed_edge));
END $$ LANGUAGE plpgsql SET search_path = ag_catalog, public, pg_temp;

-- =====================================================================
-- 3. Remove the demo data
-- =====================================================================
CREATE OR REPLACE FUNCTION demo.remove() RETURNS TEXT AS $$
BEGIN
    -- the graph first, while the lists of demo rows still exist
    PERFORM demo.graph_remove();
    DELETE FROM public.route WHERE route_id >= 900001;
    DELETE FROM public.appointment WHERE appointment_id >= 900001;
    DELETE FROM public.traffic_condition WHERE condition_id >= 900001;
    DELETE FROM public.covers c USING demo.added_cover a
     WHERE c.patrol_car_id = a.patrol_car_id AND c.operation_day = a.operation_day AND c.area_id = a.area_id;
    -- schedules that existed before only get their old hours back
    UPDATE public.operating_schedule o SET hours_available = a.old_hours
      FROM demo.added_schedule a
     WHERE o.patrol_car_id = a.patrol_car_id AND o.operation_day = a.operation_day AND a.old_hours IS NOT NULL;
    DELETE FROM public.operating_schedule o USING demo.added_schedule a
     WHERE o.patrol_car_id = a.patrol_car_id AND o.operation_day = a.operation_day AND a.old_hours IS NULL;
    INSERT INTO public.covers SELECT * FROM demo.removed_cover
    ON CONFLICT DO NOTHING;
    DELETE FROM public.doctor_availability d USING demo.added_session a
     WHERE d.doctor_id = a.doctor_id AND d.available_day = a.available_day AND d.start_hour = a.start_hour;
    TRUNCATE demo.added_session, demo.added_schedule, demo.added_cover, demo.removed_cover,
             demo.trip_stop, demo.leg, demo.car_position, demo.event;
    RETURN 'demo data removed';
END $$ LANGUAGE plpgsql;

SELECT demo.remove();

-- =====================================================================
-- 4. Helpers for routing
-- =====================================================================

-- the routable vertex nearest to a point. Only vertices on the largest connected part of
-- the network are used, so every pair of stops has a path.
DROP TABLE IF EXISTS demo.good_vertex;
CREATE TABLE demo.good_vertex AS
WITH comp AS (
    SELECT component, node
    FROM pgr_connectedComponents(
        'SELECT id, source, target, cost, reverse_cost FROM public.ways')
), big AS (
    SELECT component FROM comp GROUP BY component ORDER BY count(*) DESC LIMIT 1
)
SELECT v.id, v.geom
FROM comp JOIN big USING (component)
JOIN public.ways_vertices_pgr v ON v.id = comp.node;
CREATE INDEX ON demo.good_vertex USING gist (geom);
CREATE INDEX ON demo.good_vertex (id);

CREATE OR REPLACE FUNCTION demo.nearest_vertex(p geometry) RETURNS BIGINT AS $$
    SELECT g.id FROM demo.good_vertex g ORDER BY g.geom <-> p LIMIT 1
$$ LANGUAGE sql STABLE;

-- fastest path between two vertices, in driving seconds, avoiding the roads near p_avoid.
-- Returns the path drawn in the direction of travel and its duration.
CREATE OR REPLACE FUNCTION demo.drive(p_from BIGINT, p_to BIGINT, p_avoid geometry DEFAULT NULL,
                                      OUT path geometry, OUT seconds DOUBLE PRECISION) AS $$
DECLARE
    v_sql TEXT := 'SELECT id, source, target, cost_s AS cost, reverse_cost_s AS reverse_cost FROM public.ways';
BEGIN
    IF p_avoid IS NOT NULL THEN
        v_sql := v_sql || format(' WHERE NOT ST_DWithin(geom, %L::geometry, 0.0003)', p_avoid::text);
    END IF;
    -- city traffic: real trips take about 1.6 times the free flow time of the map
    SELECT ST_LineMerge(ST_Collect(CASE WHEN w.source = d.node THEN w.geom ELSE ST_Reverse(w.geom) END
                                   ORDER BY d.seq)),
           1.6 * max(d.agg_cost + d.cost)
      INTO path, seconds
      FROM pgr_dijkstra(v_sql, p_from, p_to, true) d
      JOIN public.ways w ON w.id = d.edge;
    IF path IS NOT NULL AND GeometryType(path) <> 'LINESTRING' THEN
        -- pieces that do not join cleanly: draw them as one line through their points
        path := ST_MakeLine(ARRAY(SELECT (ST_DumpPoints(path)).geom));
    END IF;
END $$ LANGUAGE plpgsql;

-- =====================================================================
-- 5. Build the demo
-- =====================================================================
CREATE OR REPLACE FUNCTION demo.build(
    p_day     DATE    DEFAULT '2026-12-21',
    p_areas   INTEGER[] DEFAULT ARRAY[1,2,3,4,5,6,7,8,9,10,11,12],   -- districts of Taipei City
    p_cars    INTEGER DEFAULT 8,
    p_visits  INTEGER DEFAULT 5)
RETURNS TEXT AS $$
DECLARE
    t0 TIMESTAMP := p_day + TIME '13:00';
    t1 TIMESTAMP := p_day + TIME '17:00';
    v_car RECORD; v_stop RECORD; v_prev RECORD;
    v_car_no INTEGER := 0; v_appt INTEGER := 900000; v_route INTEGER := 900000; v_cond INTEGER := 900000;
    v_clinic RECORD; v_t TIMESTAMP; v_leg RECORD; v_drive RECORD; v_n INTEGER;
    v_doctors INTEGER[]; v_doc INTEGER; v_k INTEGER := 0; v_i INTEGER;
    v_acc_car INTEGER; v_acc_leg INTEGER; v_acc_point geometry; v_acc_time TIMESTAMP;
BEGIN
    PERFORM demo.remove();

    INSERT INTO demo.clock (id, sim_start, sim_end, base_sim, base_real, running)
    VALUES (1, t0, t1, t0, clock_timestamp(), FALSE)
    ON CONFLICT (id) DO UPDATE SET sim_start = t0, sim_end = t1, base_sim = t0,
                                   base_real = clock_timestamp(), running = FALSE;

    -- doctors of the city who are free all afternoon: they get a session 13:00 to 17:00
    SELECT array_agg(doctor_id ORDER BY doctor_id) INTO v_doctors FROM (
        SELECT d.doctor_id FROM public.doctor d
        WHERE d.is_available
          AND EXISTS (SELECT 1 FROM public.practices_in pi WHERE pi.doctor_id = d.doctor_id AND pi.area_id = ANY (p_areas))
          AND NOT EXISTS (SELECT 1 FROM public.doctor_availability da
                          WHERE da.doctor_id = d.doctor_id AND da.available_day = p_day
                            AND da.start_hour < TIME '17:00' AND da.end_hour > TIME '13:00')
          AND NOT EXISTS (SELECT 1 FROM public.appointment a
                          WHERE a.doctor_id = d.doctor_id AND a.scheduled_start < t1 AND a.scheduled_end > t0
                            AND COALESCE(a.status, 'scheduled') <> 'cancelled')
        ) x;
    IF v_doctors IS NULL THEN RAISE EXCEPTION 'no free doctor in these areas on %', p_day; END IF;
    INSERT INTO public.doctor_availability (doctor_id, available_day, start_hour, end_hour, availability_type)
    SELECT unnest(v_doctors), p_day, TIME '13:00', TIME '17:00', 'consultation';
    INSERT INTO demo.added_session SELECT unnest(v_doctors), p_day, TIME '13:00';

    -- cars: available, with an available crew member, nothing planned for the afternoon.
    -- Each car gets the district with the most patients that no other demo car took yet.
    FOR v_car IN
        WITH free_car AS (
            SELECT pc.patrol_car_id FROM public.patrol_car pc
            WHERE pc.is_available
              AND EXISTS (SELECT 1 FROM public.crew_member cm WHERE cm.patrol_car_id = pc.patrol_car_id AND cm.is_available)
              AND NOT EXISTS (SELECT 1 FROM public.appointment a WHERE a.patrol_car_id = pc.patrol_car_id
                                AND a.scheduled_start < t1 AND a.scheduled_end > t0
                                AND COALESCE(a.status, 'scheduled') <> 'cancelled')
            -- cars with nothing planned that afternoon first, then cars whose afternoon cover is borrowed
            ORDER BY EXISTS (SELECT 1 FROM public.covers c WHERE c.patrol_car_id = pc.patrol_car_id
                               AND c.operation_day = p_day AND c.start_hour < TIME '17:00' AND c.end_hour > TIME '13:00'),
                     pc.patrol_car_id
            LIMIT p_cars
        ), area_rank AS (
            SELECT a.area_id, count(p.patient_id) AS n
            FROM public.area a JOIN public.patient p ON ST_Contains(a.geographical_area, p.current_location)
            WHERE a.area_id = ANY (p_areas)
            GROUP BY a.area_id ORDER BY n DESC, a.area_id LIMIT p_cars
        )
        SELECT f.patrol_car_id, r.area_id
        FROM (SELECT patrol_car_id, row_number() OVER (ORDER BY patrol_car_id) AS k FROM free_car) f
        JOIN (SELECT area_id, row_number() OVER (ORDER BY n DESC, area_id) AS k FROM area_rank) r USING (k)
    LOOP
        v_car_no := v_car_no + 1;

        -- a borrowed car leaves its other afternoon work for the demo
        WITH gone AS (
            DELETE FROM public.covers c
            WHERE c.patrol_car_id = v_car.patrol_car_id AND c.operation_day = p_day
              AND c.start_hour < TIME '17:00' AND c.end_hour > TIME '13:00'
            RETURNING c.*)
        INSERT INTO demo.removed_cover SELECT * FROM gone;

        -- the car works the afternoon in its district
        INSERT INTO demo.added_schedule
        SELECT v_car.patrol_car_id, p_day, o.hours_available FROM public.operating_schedule o
        WHERE o.patrol_car_id = v_car.patrol_car_id AND o.operation_day = p_day;
        IF FOUND THEN
            UPDATE public.operating_schedule SET hours_available = LEAST(24, hours_available + 4)
            WHERE patrol_car_id = v_car.patrol_car_id AND operation_day = p_day;
        ELSE
            INSERT INTO public.operating_schedule VALUES (v_car.patrol_car_id, p_day, 4);
            INSERT INTO demo.added_schedule VALUES (v_car.patrol_car_id, p_day, NULL);
        END IF;
        INSERT INTO public.covers (patrol_car_id, operation_day, area_id, start_hour, end_hour)
        SELECT v_car.patrol_car_id, p_day, v_car.area_id, TIME '13:00', TIME '17:00'
        WHERE NOT EXISTS (SELECT 1 FROM public.covers c WHERE c.patrol_car_id = v_car.patrol_car_id
                            AND c.operation_day = p_day AND c.area_id = v_car.area_id);
        IF FOUND THEN INSERT INTO demo.added_cover VALUES (v_car.patrol_car_id, p_day, v_car.area_id); END IF;

        -- base: the clinic nearest to the middle of the district
        SELECT c.clinic_id, c.clinic_location AS location INTO v_clinic
        FROM public.clinic c, public.area a
        WHERE a.area_id = v_car.area_id AND c.clinic_location IS NOT NULL
        ORDER BY c.clinic_location <-> ST_PointOnSurface(a.geographical_area) LIMIT 1;

        -- the trip, in rounds: leave the clinic, pick up patients in a sweep around the clinic
        -- (20 minutes at each), come back, rest 15 minutes, start the next round while time is left
        v_t := t0 + make_interval(mins => 5 + (v_car_no * 5) % 35);
        INSERT INTO demo.trip_stop (patrol_car_id, stop_no, kind, clinic_id, vertex_id, location, arrive_at, leave_at)
        VALUES (v_car.patrol_car_id, 0, 'clinic', v_clinic.clinic_id,
                demo.nearest_vertex(v_clinic.location), v_clinic.location, t0, v_t);
        v_n := 0;
        v_prev := NULL;
        SELECT * INTO v_prev FROM demo.trip_stop WHERE patrol_car_id = v_car.patrol_car_id AND stop_no = 0;
        <<rounds>>
        LOOP
            v_k := 0;
            FOR v_i IN 1 .. p_visits LOOP
                -- the nearest patient not yet visited: own district first, then the rest of the city
                SELECT p.patient_id, p.current_location AS location, demo.nearest_vertex(p.current_location) AS vertex_id
                  INTO v_stop
                FROM public.patient p JOIN public.area a ON ST_Contains(a.geographical_area, p.current_location)
                WHERE a.area_id = ANY (p_areas)
                  AND NOT EXISTS (SELECT 1 FROM public.appointment x WHERE x.patient_id = p.patient_id
                                    AND x.scheduled_start < t1 AND x.scheduled_end > t0
                                    AND COALESCE(x.status, 'scheduled') <> 'cancelled')
                  AND NOT EXISTS (SELECT 1 FROM demo.trip_stop s WHERE s.patient_id = p.patient_id)
                ORDER BY (a.area_id <> v_car.area_id), p.current_location <-> v_prev.location
                LIMIT 1;
                EXIT WHEN NOT FOUND;
                SELECT * INTO v_drive FROM demo.drive(v_prev.vertex_id, v_stop.vertex_id);
                IF v_drive.path IS NULL THEN
                    v_drive.path := ST_MakeLine(v_prev.location, v_stop.location);
                    v_drive.seconds := 60;
                END IF;
                -- no new pickup that would end after 16:35
                EXIT WHEN v_t + make_interval(secs => round(GREATEST(60, v_drive.seconds))) > t1 - INTERVAL '25 minutes';
                v_n := v_n + 1; v_k := v_k + 1; v_route := v_route + 1;
                INSERT INTO demo.leg VALUES (v_car.patrol_car_id, v_n, 1, v_route, v_t,
                                             v_t + make_interval(secs => round(GREATEST(60, v_drive.seconds))), v_drive.path);
                v_t := v_t + make_interval(secs => round(GREATEST(60, v_drive.seconds)));
                INSERT INTO demo.trip_stop (patrol_car_id, stop_no, kind, patient_id, vertex_id, location, arrive_at, leave_at)
                VALUES (v_car.patrol_car_id, v_n, 'patient', v_stop.patient_id, v_stop.vertex_id, v_stop.location,
                        v_t, v_t + INTERVAL '20 minutes');
                v_t := v_t + INTERVAL '20 minutes';
                SELECT * INTO v_prev FROM demo.trip_stop WHERE patrol_car_id = v_car.patrol_car_id AND stop_no = v_n;
            END LOOP;
            -- back to the clinic
            SELECT * INTO v_drive FROM demo.drive(v_prev.vertex_id, demo.nearest_vertex(v_clinic.location));
            IF v_drive.path IS NULL THEN
                v_drive.path := ST_MakeLine(v_prev.location, v_clinic.location);
                v_drive.seconds := 60;
            END IF;
            v_n := v_n + 1; v_route := v_route + 1;
            INSERT INTO demo.leg VALUES (v_car.patrol_car_id, v_n, 1, v_route, v_t,
                                         v_t + make_interval(secs => round(GREATEST(60, v_drive.seconds))), v_drive.path);
            v_t := v_t + make_interval(secs => round(GREATEST(60, v_drive.seconds)));
            INSERT INTO demo.trip_stop (patrol_car_id, stop_no, kind, clinic_id, vertex_id, location, arrive_at, leave_at)
            VALUES (v_car.patrol_car_id, v_n, 'clinic', v_clinic.clinic_id, demo.nearest_vertex(v_clinic.location),
                    v_clinic.location, v_t,
                    CASE WHEN v_k > 0 AND v_t < t1 - INTERVAL '70 minutes' THEN v_t + INTERVAL '15 minutes' ELSE t1 END);
            EXIT rounds WHEN v_k = 0 OR v_t >= t1 - INTERVAL '70 minutes';
            v_t := v_t + INTERVAL '15 minutes';
            SELECT * INTO v_prev FROM demo.trip_stop WHERE patrol_car_id = v_car.patrol_car_id AND stop_no = v_n;
        END LOOP;
    END LOOP;

    -- 14:20 accident on the leg that a car is driving at 14:20 (the longest such leg).
    -- The car takes a new route around it from that minute.
    v_acc_time := t0 + INTERVAL '80 minutes';
    SELECT l.patrol_car_id, l.leg_no INTO v_acc_car, v_acc_leg
    FROM demo.leg l WHERE l.version = 1 AND l.depart_at < v_acc_time AND l.arrive_at > v_acc_time + INTERVAL '4 minutes'
    ORDER BY ST_Length(l.path::geography) DESC LIMIT 1;
    IF v_acc_car IS NULL THEN
        SELECT l.patrol_car_id, l.leg_no INTO v_acc_car, v_acc_leg
        FROM demo.leg l WHERE l.version = 1 AND l.depart_at > v_acc_time
        ORDER BY l.depart_at, ST_Length(l.path::geography) DESC LIMIT 1;
        v_acc_time := (SELECT date_trunc('minute', depart_at) + INTERVAL '1 minute' FROM demo.leg WHERE patrol_car_id = v_acc_car AND leg_no = v_acc_leg AND version = 1);
    END IF;
    IF v_acc_car IS NOT NULL THEN
        SELECT * INTO v_leg FROM demo.leg WHERE patrol_car_id = v_acc_car AND leg_no = v_acc_leg AND version = 1;
        v_acc_point := ST_LineInterpolatePoint(v_leg.path, 0.75);
        v_cond := v_cond + 1;
        INSERT INTO public.traffic_condition (condition_id, condition_type, road_section, travel_time, start_time, end_time)
        VALUES (v_cond, 'accident',
                ST_LineSubstring(v_leg.path, 0.72, 0.78), NULL, v_acc_time, v_acc_time + INTERVAL '60 minutes');
        -- the new route: from the point where the car is at the accident time to the same stop, avoiding the crash
        DECLARE
            v_frac DOUBLE PRECISION := EXTRACT(EPOCH FROM v_acc_time - v_leg.depart_at)
                                       / NULLIF(EXTRACT(EPOCH FROM v_leg.arrive_at - v_leg.depart_at), 0);
            v_from geometry; v_to BIGINT; v_new RECORD; v_shift INTERVAL;
        BEGIN
            v_from := ST_LineInterpolatePoint(v_leg.path, LEAST(0.7, GREATEST(0, v_frac)));
            v_to := (SELECT vertex_id FROM demo.trip_stop WHERE patrol_car_id = v_acc_car AND stop_no = v_acc_leg);
            SELECT * INTO v_new FROM demo.drive(demo.nearest_vertex(v_from), v_to, v_acc_point);
            IF v_new.path IS NOT NULL THEN
                v_route := v_route + 1;
                INSERT INTO demo.leg VALUES (v_acc_car, v_acc_leg, 2, v_route, v_acc_time,
                                             v_acc_time + make_interval(secs => round(GREATEST(60, v_new.seconds))),
                                             ST_AddPoint(v_new.path, v_from, 0));
                -- the rest of the trip of that car moves by the difference
                v_shift := (v_acc_time + make_interval(secs => round(GREATEST(60, v_new.seconds)))) - v_leg.arrive_at;
                UPDATE demo.leg SET depart_at = depart_at + v_shift, arrive_at = arrive_at + v_shift
                 WHERE patrol_car_id = v_acc_car AND leg_no > v_acc_leg;
                UPDATE demo.trip_stop SET arrive_at = arrive_at + v_shift,
                                          leave_at = CASE WHEN leave_at >= t1 THEN leave_at ELSE leave_at + v_shift END
                 WHERE patrol_car_id = v_acc_car AND stop_no >= v_acc_leg;
            END IF;
        END;
        INSERT INTO demo.event (at_time, kind, title, detail, patrol_car_id, condition_id, location)
        VALUES (v_acc_time, 'accident', 'Accident on the route',
                'Car ' || v_acc_car || ' gets a new route around the accident (UC21)', v_acc_car, v_cond, v_acc_point);
    END IF;

    -- appointments: one per patient stop, the pickup time, with a doctor of the district.
    -- Doctors take turns so that no doctor has two visits at once.
    FOR v_stop IN
        SELECT s.*, (SELECT area_id FROM demo.added_cover c WHERE c.patrol_car_id = s.patrol_car_id LIMIT 1) AS area_id
        FROM demo.trip_stop s WHERE s.kind = 'patient' ORDER BY s.arrive_at
    LOOP
        SELECT d INTO v_doc FROM unnest(v_doctors) d
        WHERE EXISTS (SELECT 1 FROM public.practices_in pi WHERE pi.doctor_id = d AND pi.area_id = v_stop.area_id)
          AND NOT EXISTS (SELECT 1 FROM public.appointment a WHERE a.doctor_id = d
                            AND a.scheduled_start < v_stop.leave_at + INTERVAL '30 minutes'
                            AND a.scheduled_end > v_stop.arrive_at)
        ORDER BY (SELECT count(*) FROM public.appointment a WHERE a.doctor_id = d AND a.appointment_id >= 900001), d
        LIMIT 1;
        IF v_doc IS NULL THEN
            SELECT d INTO v_doc FROM unnest(v_doctors) d
            WHERE NOT EXISTS (SELECT 1 FROM public.appointment a WHERE a.doctor_id = d
                                AND a.scheduled_start < v_stop.leave_at + INTERVAL '30 minutes'
                                AND a.scheduled_end > v_stop.arrive_at)
            ORDER BY d LIMIT 1;
        END IF;
        v_appt := v_appt + 1;
        INSERT INTO public.appointment (appointment_id, scheduled_start, scheduled_end, priority, patient_id,
                                        doctor_id, patrol_car_id, status, appointment_type, request_symptoms,
                                        pickup_address, pickup_location)
        SELECT v_appt, v_stop.arrive_at, v_stop.leave_at, 1 + (v_appt % 3), v_stop.patient_id,
               v_doc, v_stop.patrol_car_id, 'scheduled', 'Clinic pickup', 'Demo pickup visit',
               p.current_address, v_stop.location
        FROM public.patient p WHERE p.patient_id = v_stop.patient_id;
        UPDATE demo.trip_stop SET appointment_id = v_appt
        WHERE patrol_car_id = v_stop.patrol_car_id AND stop_no = v_stop.stop_no;
        v_doc := NULL;
    END LOOP;

    -- =================================================================
    -- Events. They sit on the roads the cars really drive.
    -- =================================================================

    -- 13:30 to 14:30 heavy traffic on a middle piece of the second leg of car 1
    v_cond := v_cond + 1;
    INSERT INTO public.traffic_condition (condition_id, condition_type, road_section, travel_time, start_time, end_time)
    SELECT v_cond, 'heavy traffic', ST_LineSubstring(l.path, 0.35, 0.65), INTERVAL '6 minutes',
           t0 + INTERVAL '30 minutes', t0 + INTERVAL '90 minutes'
    FROM demo.leg l WHERE l.patrol_car_id = (SELECT min(patrol_car_id) FROM demo.leg) AND l.leg_no = 2 AND l.version = 1;
    INSERT INTO demo.event (at_time, kind, title, detail, patrol_car_id, condition_id, location)
    SELECT t0 + INTERVAL '30 minutes', 'traffic', 'Heavy traffic',
           'Slow traffic on the road of car ' || l.patrol_car_id || ' until 14:30', l.patrol_car_id, v_cond,
           ST_LineInterpolatePoint(l.path, 0.5)
    FROM demo.leg l WHERE l.patrol_car_id = (SELECT min(patrol_car_id) FROM demo.leg) AND l.leg_no = 2 AND l.version = 1;

    -- 15:05 a patient waiting for a later pickup gets worse: priority 5 (UC09)
    UPDATE public.appointment a SET priority = 5
    WHERE a.appointment_id = (SELECT appointment_id FROM public.appointment
                              WHERE appointment_id >= 900001 AND scheduled_start > t0 + INTERVAL '150 minutes'
                              ORDER BY scheduled_start LIMIT 1)
    RETURNING a.appointment_id INTO v_appt;
    INSERT INTO demo.event (at_time, kind, title, detail, patrol_car_id, appointment_id, location)
    SELECT t0 + INTERVAL '125 minutes', 'priority', 'Patient condition worse',
           'Appointment ' || a.appointment_id || ' raised to priority 5 (UC09)', a.patrol_car_id, a.appointment_id,
           a.pickup_location
    FROM public.appointment a WHERE a.appointment_id = v_appt;

    -- 15:30 to 16:30 roadblock on a leg that is driven after 15:30
    v_cond := v_cond + 1;
    INSERT INTO public.traffic_condition (condition_id, condition_type, road_section, travel_time, start_time, end_time)
    SELECT v_cond, 'roadblock', ST_LineSubstring(l.path, 0.45, 0.55), NULL,
           t0 + INTERVAL '150 minutes', t0 + INTERVAL '210 minutes'
    FROM demo.leg l WHERE l.version = 1 AND l.depart_at > t0 + INTERVAL '150 minutes' AND l.patrol_car_id IS DISTINCT FROM v_acc_car
    ORDER BY ST_Length(l.path::geography) DESC LIMIT 1;
    INSERT INTO demo.event (at_time, kind, title, detail, condition_id, location)
    SELECT t0 + INTERVAL '150 minutes', 'roadblock', 'Road closed',
           'A road is closed until 16:30. Routes that cross it are planned again.', v_cond,
           ST_LineInterpolatePoint(road_section, 0.5)
    FROM public.traffic_condition WHERE condition_id = v_cond;

    -- 16:00 heavy traffic on a leg driven after 16:00
    v_cond := v_cond + 1;
    INSERT INTO public.traffic_condition (condition_id, condition_type, road_section, travel_time, start_time, end_time)
    SELECT v_cond, 'heavy traffic', ST_LineSubstring(l.path, 0.2, 0.6), INTERVAL '8 minutes',
           t0 + INTERVAL '180 minutes', t1
    FROM demo.leg l WHERE l.version = 1 AND l.depart_at > t0 + INTERVAL '170 minutes'
    ORDER BY ST_Length(l.path::geography) DESC LIMIT 1;
    INSERT INTO demo.event (at_time, kind, title, detail, condition_id, location)
    SELECT t0 + INTERVAL '180 minutes', 'traffic', 'Rush hour starts', 'Heavy traffic until 17:00', v_cond,
           ST_LineInterpolatePoint(road_section, 0.5)
    FROM public.traffic_condition WHERE condition_id = v_cond;

    -- =================================================================
    -- Routes in the table of the app: the plan of 13:00, and the new leg after the accident
    -- =================================================================
    INSERT INTO public.route (route_id, patrol_car_id, patient_id, path, distance, travel_time, calculated_at, visit_order)
    SELECT l.route_id, l.patrol_car_id, s.patient_id, l.path, round(ST_Length(l.path::geography)::numeric, 2),
           l.arrive_at - l.depart_at,
           CASE WHEN l.version = 1 THEN t0 ELSE l.depart_at END, l.leg_no
    FROM demo.leg l JOIN demo.trip_stop s ON s.patrol_car_id = l.patrol_car_id AND s.stop_no = l.leg_no
    WHERE s.kind = 'patient';

    -- =================================================================
    -- Positions minute by minute
    -- =================================================================
    INSERT INTO demo.car_position (patrol_car_id, at_minute, location, state, heading_to)
    SELECT c.patrol_car_id, m.t,
           COALESCE(
             -- driving: the newest version of the leg that has started
             (SELECT ST_LineInterpolatePoint(l.path,
                       LEAST(1, GREATEST(0, EXTRACT(EPOCH FROM m.t - l.depart_at)
                                            / NULLIF(EXTRACT(EPOCH FROM l.arrive_at - l.depart_at), 0))))
              FROM demo.leg l WHERE l.patrol_car_id = c.patrol_car_id AND l.depart_at <= m.t AND l.arrive_at > m.t
                AND NOT EXISTS (SELECT 1 FROM demo.leg l2 WHERE l2.patrol_car_id = l.patrol_car_id AND l2.leg_no = l.leg_no
                                  AND l2.version > l.version AND l2.depart_at <= m.t)
              ORDER BY l.version DESC LIMIT 1),
             -- standing: the last stop reached
             (SELECT s.location FROM demo.trip_stop s WHERE s.patrol_car_id = c.patrol_car_id AND s.arrive_at <= m.t
              ORDER BY s.arrive_at DESC LIMIT 1),
             (SELECT s.location FROM demo.trip_stop s WHERE s.patrol_car_id = c.patrol_car_id AND s.stop_no = 0)),
           COALESCE(
             (SELECT CASE WHEN l.version = 2 THEN 'rerouted' ELSE 'driving' END
              FROM demo.leg l WHERE l.patrol_car_id = c.patrol_car_id AND l.depart_at <= m.t AND l.arrive_at > m.t
              ORDER BY l.version DESC LIMIT 1),
             (SELECT CASE WHEN s.kind = 'patient' THEN 'at patient' ELSE 'at clinic' END
              FROM demo.trip_stop s WHERE s.patrol_car_id = c.patrol_car_id AND s.arrive_at <= m.t
              ORDER BY s.arrive_at DESC LIMIT 1)),
           (SELECT CASE WHEN s.kind = 'patient' THEN 'patient ' || s.patient_id ELSE 'clinic ' || s.clinic_id END
            FROM demo.trip_stop s WHERE s.patrol_car_id = c.patrol_car_id AND s.arrive_at > m.t
            ORDER BY s.arrive_at LIMIT 1)
    FROM (SELECT DISTINCT patrol_car_id FROM demo.trip_stop) c
    CROSS JOIN generate_series(t0, t1, INTERVAL '1 minute') m(t);

    PERFORM demo.graph_add();

    RETURN format('demo built: %s cars, %s appointments, %s route legs, %s traffic conditions, %s events, %s positions',
                  (SELECT count(DISTINCT patrol_car_id) FROM demo.trip_stop),
                  (SELECT count(*) FROM public.appointment WHERE appointment_id >= 900001),
                  (SELECT count(*) FROM public.route WHERE route_id >= 900001),
                  (SELECT count(*) FROM public.traffic_condition WHERE condition_id >= 900001),
                  (SELECT count(*) FROM demo.event),
                  (SELECT count(*) FROM demo.car_position));
END $$ LANGUAGE plpgsql;

-- =====================================================================
-- 6. What the app reads, at the demo time
-- =====================================================================
CREATE OR REPLACE FUNCTION demo.state() RETURNS JSONB AS $$
    WITH n AS (SELECT demo.now() AS t, date_trunc('minute', demo.now()) AS m)
    SELECT jsonb_build_object(
        'now', to_char(n.t, 'YYYY-MM-DD HH24:MI:SS'),
        'running', (SELECT running FROM demo.clock),
        'start', (SELECT to_char(sim_start, 'YYYY-MM-DD HH24:MI') FROM demo.clock),
        'end', (SELECT to_char(sim_end, 'YYYY-MM-DD HH24:MI') FROM demo.clock),
        'cars', COALESCE((SELECT jsonb_agg(jsonb_build_object(
                    'id', p.patrol_car_id, 'lat', ST_Y(p.location), 'lng', ST_X(p.location),
                    'state', p.state, 'to', p.heading_to) ORDER BY p.patrol_car_id)
                 FROM demo.car_position p WHERE p.at_minute = n.m), '[]'),
        'routes', COALESCE((SELECT jsonb_agg(jsonb_build_object(
                    'car', l.patrol_car_id, 'leg', l.leg_no, 'version', l.version,
                    'geojson', ST_AsGeoJSON(l.path)::jsonb,
                    'active', l.depart_at <= n.t AND l.arrive_at > n.t))
                 FROM demo.leg l
                 WHERE l.arrive_at > n.t - INTERVAL '1 minute'
                   AND (l.version = 2 AND l.depart_at <= n.t
                        OR l.version = 1 AND NOT EXISTS (SELECT 1 FROM demo.leg l2 WHERE l2.patrol_car_id = l.patrol_car_id
                              AND l2.leg_no = l.leg_no AND l2.version = 2 AND l2.depart_at <= n.t))), '[]'),
        'stops', COALESCE((SELECT jsonb_agg(jsonb_build_object(
                    'car', s.patrol_car_id, 'no', s.stop_no, 'kind', s.kind, 'patient', s.patient_id,
                    'appointment', s.appointment_id, 'lat', ST_Y(s.location), 'lng', ST_X(s.location),
                    'arrive', to_char(s.arrive_at, 'HH24:MI'), 'done', s.leave_at <= n.t,
                    'priority', (SELECT a.priority FROM public.appointment a WHERE a.appointment_id = s.appointment_id)))
                 FROM demo.trip_stop s), '[]'),
        'traffic', COALESCE((SELECT jsonb_agg(jsonb_build_object(
                    'id', c.condition_id, 'type', c.condition_type,
                    'geojson', ST_AsGeoJSON(c.road_section)::jsonb,
                    'until', to_char(c.end_time, 'HH24:MI')))
                 FROM public.traffic_condition c
                 WHERE c.start_time <= n.t AND (c.end_time IS NULL OR c.end_time > n.t)
                   AND c.road_section && (SELECT ST_Expand(ST_Extent(location), 0.05) FROM demo.trip_stop)), '[]'),
        'events', COALESCE((SELECT jsonb_agg(jsonb_build_object(
                    'id', e.event_id, 'at', to_char(e.at_time, 'HH24:MI'), 'kind', e.kind, 'title', e.title,
                    'detail', e.detail, 'car', e.patrol_car_id,
                    'lat', ST_Y(e.location), 'lng', ST_X(e.location)) ORDER BY e.at_time DESC)
                 FROM demo.event e WHERE e.at_time <= n.t), '[]'))
    FROM n
$$ LANGUAGE sql VOLATILE;

SELECT demo.build();
