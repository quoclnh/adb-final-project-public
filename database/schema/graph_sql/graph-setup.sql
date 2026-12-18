-- graph-setup.sql (same as 05-graph-setup.sql of the SQL kit)
-- Run with psql while connected to healthcare_db. Then run graph-population.sql.
-- The graph of the project with Apache AGE. It keeps the scheduling part of the ER, which the
-- new request query walks through. Labels use the names of the ER and properties use the
-- column names, so every node can be found again in its table (Patient.patient_id = patient.patient_id).
-- Running it again drops the graph and creates it empty. 09-graph-load.sql fills it.

-- AGE must be loaded once per session. Where it is preloaded (shared_preload_libraries, as on Azure)
-- a user who is not a superuser may not run LOAD and does not need it, so that error is skipped.
DO $$
BEGIN
    LOAD 'age';
EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'LOAD skipped (%), AGE must be in shared_preload_libraries', SQLERRM;
END $$;
SET search_path = ag_catalog, "$user", public;

-- start from an empty graph
SELECT drop_graph('healthcare_graph', true)
WHERE EXISTS (SELECT 1 FROM ag_graph WHERE name = 'healthcare_graph');
SELECT create_graph('healthcare_graph');

-- Vertex labels: entities of the ER
SELECT create_vlabel('healthcare_graph', 'Patient');
SELECT create_vlabel('healthcare_graph', 'Doctor');
SELECT create_vlabel('healthcare_graph', 'Clinic');
SELECT create_vlabel('healthcare_graph', 'Area');
SELECT create_vlabel('healthcare_graph', 'Patrol_Car');
SELECT create_vlabel('healthcare_graph', 'Appointment');
SELECT create_vlabel('healthcare_graph', 'Doctor_Availability');   -- one session of a doctor on one date
SELECT create_vlabel('healthcare_graph', 'Operating_Schedule');    -- one date on which a car operates

-- Edge labels: relationships of the ER, pointing the way the sentence reads
SELECT create_elabel('healthcare_graph', 'schedules');      -- (Patient)-[:schedules]->(Appointment)
SELECT create_elabel('healthcare_graph', 'assigned_to');    -- (Appointment)-[:assigned_to]->(Doctor)
SELECT create_elabel('healthcare_graph', 'allocated_to');   -- (Appointment)-[:allocated_to]->(Patrol_Car)
SELECT create_elabel('healthcare_graph', 'works_at');       -- (Doctor)-[:works_at]->(Clinic)
SELECT create_elabel('healthcare_graph', 'practices_in');   -- (Doctor)-[:practices_in]->(Area)
SELECT create_elabel('healthcare_graph', 'has');            -- (Doctor)-[:has]->(Doctor_Availability)
                                                            -- (Patrol_Car)-[:has]->(Operating_Schedule)
SELECT create_elabel('healthcare_graph', 'covers');         -- (Operating_Schedule)-[:covers]->(Area), with start_hour, end_hour
SELECT create_elabel('healthcare_graph', 'located_in');     -- (Patient)-[:located_in]->(Area), found with ST_Contains,
                                                            -- like the area of a patient in the tables
