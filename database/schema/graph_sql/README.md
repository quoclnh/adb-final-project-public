# Healthcare Apache AGE Graph Scripts

These SQL scripts set up, populate, and query the Apache AGE graph for the healthcare database project.

PostgreSQL relational tables are the **source of truth**. Apache AGE maintains a derived graph representation for relationship-oriented queries, particularly appointment allocation and provider/car reallocation.

## Files

- `graph-setup.sql` — creates the `healthcare_graph` and its vertex/edge labels. Run once during initial setup.
- `graph-population.sql` — performs a full refresh from the current relational tables. It **deletes existing graph edges and nodes and rebuilds them**. Run after inserting or updating relational data whenever the graph needs refreshing.
- `../../queries/demo_queries/graph-functions.sql` — creates three SQL functions that wrap the AGE Cypher queries. Run once during setup, or again after modifying the function definitions. Application code can call these functions through Kysely without embedding Cypher queries.
- `graph-queries.sql` — contains example and diagnostic graph queries. Run after the graph has been populated.

## Prerequisites

1. PostgreSQL server has Apache AGE installed and available.
2. The database `healthcare_db` exists.
3. The relational schema has been created and the source tables contain data.
4. Connect to `healthcare_db` as a user with permission to create AGE graph objects and SQL functions, and execute the scripts.

AGE must be installed at the PostgreSQL server level; `CREATE EXTENSION` alone cannot install missing server files.

## Recommended run order

From `psql`, connected to `healthcare_db`:

```sql
\i graph-setup.sql
\i graph-population.sql
\i graph_functions.sql
```

Or execute each file using your PostgreSQL GUI's SQL editor.

The scripts contain the necessary AGE loading and search-path configuration. The graph must be populated before calling the graph functions.

## When to run each script

| Situation | Script |
|---|---|
| First graph initialization | `graph-setup.sql`, then `graph-population.sql` |
| After changing relational data and needing the graph refreshed | `graph-setup.sql`, then `graph-population.sql` (population only adds, so always start from setup) |
| Creating or updating graph query functions | `../../queries/demo_queries/graph-functions.sql` |
| Testing or demonstrating graph queries | `graph-queries.sql` |

For the current course-project implementation, graph synchronization is **manual**. After relevant relational data changes, rerun `graph-population.sql` to refresh the graph. No scheduler or automatic synchronization is currently implemented.

## Graph model

The labels use the names of the ER, and the properties use the column names, so every node can be found again in its table.

### Nodes

- `Patient` — `patient_id`, `full_name`, `date_of_birth`
- `Doctor` — `doctor_id`, `full_name`, `specialty`, `is_available`
- `Clinic` — `clinic_id`, `clinic_name`, `clinic_address`
- `Area` — `area_id`
- `Patrol_Car` — `patrol_car_id`, `is_available`
- `Appointment` — `appointment_id`, `scheduled_start`, `scheduled_end`, `priority`, `status`
- `Doctor_Availability` — one session of a doctor on one date: `doctor_id`, `available_day`, `start_hour`, `end_hour`, `availability_type`, `starts_at`, `ends_at`, `slots`
- `Operating_Schedule` — one car on one date: `patrol_car_id`, `operation_day` (`YYYY-MM-DD`), `hours_available`

### Relationships

- `Patient -[:schedules]-> Appointment`
- `Appointment -[:assigned_to]-> Doctor`
- `Appointment -[:allocated_to]-> Patrol_Car` (only when the appointment has a car)
- `Doctor -[:works_at]-> Clinic`
- `Doctor -[:practices_in]-> Area`
- `Patient -[:located_in]-> Area` (the area that contains the patient's location)
- `Doctor -[:has]-> Doctor_Availability`
- `Patrol_Car -[:has]-> Operating_Schedule`
- `Operating_Schedule -[:covers {start_hour, end_hour}]-> Area`

Times are stored as text (`'2026-12-02 10:00:00'`, `'09:00:00'`), so Cypher compares them as strings.

## Graph query functions

`../../queries/demo_queries/graph-functions.sql` defines three functions for the main graph-based features.

| Function | Purpose |
|---|---|
| `find_doctor_car_combinations(area_id, operation_day, requested_time)` | Finds doctor and patrol-car combinations connected to the requested service area and time. Used to discover candidates for a new appointment. |
| `find_alternative_doctors(patient_id)` | Finds alternative doctors practicing in areas associated with the patient's previous doctors. |
| `find_alternative_patrol_cars(patrol_car_id)` | Finds other patrol cars covering areas served by the selected car. |

These functions return AGE `agtype` results and can be called directly from PostgreSQL.

### Example calls

```sql
-- Find doctor/car combinations for area 1 on a date, or on every coming Thursday, at 10:00
SELECT *
FROM public.find_doctor_car_combinations(1, '2026-12-24', '10:00:00');
SELECT *
FROM public.find_doctor_car_combinations(1, 'THURSDAY', '10:00:00');

-- Find alternative doctors for patient 1
SELECT *
FROM public.find_alternative_doctors(1);

-- Find alternative patrol cars for car 1
SELECT *
FROM public.find_alternative_patrol_cars(1);
```

The application can call these functions through Kysely using ordinary parameterized SQL queries, rather than constructing Cypher queries in application code.

### Important validation notes

The graph functions discover relationship-based candidates; they do not replace relational or spatial validation.

- Doctor availability and existing appointment conflicts must be checked using relational SQL.
- Patrol-car operational status, crew availability, and equipment requirements must be validated using relational SQL.
- Spatial coverage and travel feasibility should be checked using PostGIS and the route-planning logic.
- The graph must be refreshed before querying if relevant relational data has changed.

In particular, `find_doctor_car_combinations` returns relationship-based combinations. It does not guarantee that every returned doctor and car is actually available for the requested appointment duration.

## Full-refresh behavior and cautions

`graph-setup.sql` drops the graph and creates it empty. `graph-population.sql` then fills it from the relational tables inside one transaction, with plain SQL inserts for the edges, so it also works where Cypher MATCH fails on some AGE builds. Run both with `psql`, because the population script uses psql commands (`\set`, `\echo`).

Because this is a full refresh, do not run it concurrently with graph queries or application operations that depend on the graph. It is intended for the project's development and demonstration workflow.

If you change the graph model or add labels/relationships, update `graph-setup.sql`, `graph-population.sql`, and any affected functions in `../../queries/demo_queries/graph-functions.sql` together.

## Compatibility note

The SQL functions use AGE's parameterized Cypher functionality. Verify that the scripts execute successfully against the project's installed PostgreSQL and Apache AGE versions before relying on them in the application. Test changes in a development environment first.