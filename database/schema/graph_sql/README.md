# Healthcare Apache AGE Graph Scripts

These three SQL scripts set up, populate, and query the Apache AGE graph for the healthcare database project. PostgreSQL relational tables are the **source of truth**; AGE is a derived graph representation for relationship-oriented queries.

## Files

- `graph-setup.sql` — creates the `healthcare_graph` and its vertex/edge labels. Run once during setup (or safely rerun if needed).
- `graph-population.sql` — full-refresh population from the current relational tables. It **deletes existing graph edges and nodes and rebuilds them**. Run after inserting/updating relational sample data, whenever you want to refresh the graph. Do not run concurrently with graph queries or application use.
- `graph-queries.sql` — example graph queries. Run after the graph has been populated; adjust sample IDs such as `patient_id = 1` and `patrol_car_id = 1` to IDs that exist in your database.

## Prerequisites

1. PostgreSQL server has Apache AGE installed and available.
2. The database `healthcare_db` exists.
3. Relational schema has been created and data has been inserted into the source tables.
4. Connect to `healthcare_db` as a user with permission to create extensions/AGE graph objects and execute the scripts.

AGE must be installed at the PostgreSQL server level; `CREATE EXTENSION` alone cannot install missing server files.

## Recommended run order

From `psql`, connected to `healthcare_db`:

```sql
\i graph-setup.sql
\i graph-population.sql
\i graph-queries.sql
```

Or run each file using your PostgreSQL GUI's SQL editor. The scripts contain `LOAD 'age'` and set the AGE search path.

## When to run each script

| Situation | Script |
|---|---|
| First graph initialization | `graph-setup.sql` |
| After adding/changing relational data and needing the graph refreshed | `graph-population.sql` |
| Demonstrating/testing graph queries | `graph-queries.sql` |

For the current course-project implementation, graph synchronization is **manual**. No Python, scheduler, or Next.js integration is required. Real-time/incremental synchronization can be implemented later if time permits.

## Graph model

### Nodes

- `Patient` — `patient_id`
- `Doctor` — `doctor_id`, `specialty`
- `Appointment` — `appointment_id`, `scheduled_start`, `scheduled_end`, `priority`, `status`
- `PatrolCar` — `patrol_car_id`
- `Area` — `area_id`
- `Clinic` — `clinic_id`

### Relationships

- `Patient -[:HAS_APPOINTMENT]-> Appointment`
- `Appointment -[:ASSIGNED_DOCTOR]-> Doctor`
- `Appointment -[:ASSIGNED_CAR]-> PatrolCar` (only when the appointment has a car assigned)
- `PatrolCar -[:SERVES_AREA {operation_day, start_hour, end_hour}]-> Area`
- `Doctor -[:PRACTICES_IN]-> Area`
- `Doctor -[:WORKS_AT]-> Clinic`

The graph intentionally stores minimal properties and does not copy patient personal/medical details, evidence, consent, availability slots, crew, or equipment. Those remain in relational tables. Use SQL joins when detailed data is needed.

## Full-refresh behavior and cautions

`graph-population.sql` clears the existing graph content and recreates it from the relational tables inside a transaction. If the transaction fails, PostgreSQL should roll it back. It is intended for a development/demo dataset and should not be run while the graph is being used by the application.

If you change the graph model or add labels/edges, update `graph-setup.sql` and `graph-population.sql` together.

## Example query notes

- Query 1 explores a patient's appointment history and assigned providers/cars.
- Query 2 identifies doctors and cars that share service areas.
- Query 3 discovers alternative doctors by area. This only produces candidates; doctor availability and appointment conflicts must be checked in relational SQL.
- Query 4 finds other cars covering areas served by a selected car.
- Query 5 returns a patient's service network.
- Query 6 counts edge types for basic verification.

These scripts have not been tested against the project's live PostgreSQL/AGE server. Check compatibility with the installed AGE version and test first on a disposable database.
