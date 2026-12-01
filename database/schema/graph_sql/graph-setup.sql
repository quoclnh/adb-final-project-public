-- graph-setup.sql
-- Run while connected to healthcare_db. Requires Apache AGE installed on the server.
-- Creates the healthcare_graph and its vertex/edge labels. Safe to rerun.

CREATE EXTENSION IF NOT EXISTS age;
LOAD 'age';
SET search_path = ag_catalog, "$user", public;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM ag_catalog.ag_graph WHERE name = 'healthcare_graph') THEN
        PERFORM ag_catalog.create_graph('healthcare_graph');
    END IF;
END $$;

DO $$
DECLARE label_name TEXT;
BEGIN
    FOREACH label_name IN ARRAY ARRAY['Patient','Doctor','Appointment','PatrolCar','Area','Clinic'] LOOP
        IF NOT EXISTS (
            SELECT 1 FROM ag_catalog.ag_label l
            JOIN ag_catalog.ag_graph g ON l.graph = g.graphid
            WHERE g.name='healthcare_graph' AND l.name=label_name
        ) THEN
            PERFORM ag_catalog.create_vlabel('healthcare_graph'::cstring, label_name::cstring);
        END IF;
    END LOOP;
END $$;

DO $$
DECLARE label_name TEXT;
BEGIN
    FOREACH label_name IN ARRAY ARRAY[
        'HAS_APPOINTMENT','ASSIGNED_DOCTOR','ASSIGNED_CAR',
        'SERVES_AREA','PRACTICES_IN','WORKS_AT'
    ] LOOP
        IF NOT EXISTS (
            SELECT 1 FROM ag_catalog.ag_label l
            JOIN ag_catalog.ag_graph g ON l.graph = g.graphid
            WHERE g.name='healthcare_graph' AND l.name=label_name
        ) THEN
            PERFORM ag_catalog.create_elabel('healthcare_graph'::cstring, label_name::cstring);
        END IF;
    END LOOP;
END $$;

-- Graph model:
-- Patient -[:HAS_APPOINTMENT]-> Appointment
-- Appointment -[:ASSIGNED_DOCTOR]-> Doctor
-- Appointment -[:ASSIGNED_CAR]-> PatrolCar (only if assigned)
-- PatrolCar -[:SERVES_AREA]-> Area (properties: operation_day, start_hour, end_hour)
-- Doctor -[:PRACTICES_IN]-> Area
-- Doctor -[:WORKS_AT]-> Clinic
