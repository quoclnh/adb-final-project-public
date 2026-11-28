-- 02-extensions.sql
-- Run while connected to healthcare_db:
--   psql -h <server> -U <admin> -d healthcare_db -f sql/02-extensions.sql
--
-- On Azure Database for PostgreSQL flexible server, set two server parameters first
-- (Server parameters in the portal, then Save, the server restarts):
--   azure.extensions          POSTGIS, BTREE_GIST, PGROUTING, AGE, PGCRYPTO
--   shared_preload_libraries  AGE
-- Azure offers Apache AGE 1.5.0 for PostgreSQL 13 to 16, so the server runs PostgreSQL 16.
-- Azure cannot read files on the database server, so the graph is filled from the tables
-- (09-graph-load.sql), not with load_labels_from_file.

CREATE EXTENSION IF NOT EXISTS postgis;      -- geometry columns, ST_Contains, spatial indexes
CREATE EXTENSION IF NOT EXISTS btree_gist;   -- EXCLUDE constraints that mix = and && (no double booking)
CREATE EXTENSION IF NOT EXISTS pgrouting;    -- best route on the road network (pgr_dijkstra, pgr_TSP)
CREATE EXTENSION IF NOT EXISTS age;          -- graph database for the new request query (Cypher)
CREATE EXTENSION IF NOT EXISTS pgcrypto;     -- not used by the schema, kept for the app (digest, gen_random_bytes)
