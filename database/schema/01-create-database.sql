-- 01-create-database.sql
-- Run once as the admin user of the server, connected to the database postgres:
--   psql -h <server> -U <admin> -d postgres -f sql/01-create-database.sql
-- CREATE DATABASE cannot run inside a transaction block.
-- UTF8 is needed for the Chinese district names of the generated files.

CREATE DATABASE healthcare_db
    WITH ENCODING 'UTF8'
         TEMPLATE template0;
