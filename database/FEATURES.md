# Features and database query guide

This document maps the healthcare application's main features to PostgreSQL, PostGIS, and Apache AGE queries. It describes the intended database functions and their responsibilities. The SQL examples are separate files under `database/queries/`.

## Database conventions

- **Function names:** use `snake_case` and a verb that describes the action, for example `get_doctor_appointments`, `find_covering_patrol_cars`, or `get_route_plan`.
- **SQL files:** use short `snake_case` names grouped by purpose, for example `basic.sql`, `spatial.sql`, `route.sql`, and `graph.sql`.
- **Schema:** use PostgreSQL's default `public` schema for project functions. Call them as `SELECT * FROM get_doctor_appointments(...)`. There is no need to create an `app_api` or `app_graph` schema for this project. AGE's own objects remain in `ag_catalog`.
- **Parameters:** pass values as SQL parameters from the application. Do not build SQL by concatenating user input.
- **Return values:** use `RETURNS TABLE(...)` when a function returns rows. The returned column names and types form the result contract.
- **Authentication:** the application implements authentication itself. Pass the authenticated user's relevant database ID from trusted server-side code, and enforce authorization in the application and/or database as appropriate. Do not assume Supabase Auth, `app_user`, `current_user_id()`, or role helper functions exist.
- **Transactions:** multi-step writes should run in a transaction. Let database constraints protect relationships and data integrity.
- **Time values:** the current schema uses `TIMESTAMPTZ` for appointment and route timestamps. Use `TIMESTAMPTZ` in corresponding function parameters and results.
- **Spatial values:** spatial coordinates use SRID 4326. Point arguments are longitude then latitude. Use PostGIS functions for point-in-area and distance operations. Distances should be expressed in metres.
- **Graph values:** PostgreSQL tables remain the source of truth. Apache AGE is a derived graph refreshed manually using the project's graph population script. Use AGE for relationship exploration, not for ordinary CRUD, spatial coverage checks, or appointment conflict checks.

## Feature-to-query mapping

The functions below are suggested query contracts. They are not automatically created by this document; implement each function in its corresponding SQL file when needed.

### Patient features

| Feature | Suggested function | Purpose |
|---|---|---|
| Appointment overview | `get_patient_appointments` | List appointments for a patient, optionally filtered by a time range and status. |
| Book an appointment | `create_appointment` | Create an appointment after checking doctor, patient, and patrol-car scheduling conflicts. |
| Reschedule an appointment | `update_appointment` | Change the appointment's doctor, time, priority, or assigned car. |
| Cancel an appointment | `cancel_appointment` | Mark an appointment as cancelled rather than deleting its history. |
| Conditions and treatments | `get_patient_conditions`, `get_patient_treatments` | Read a patient's diagnosed diseases and treatments. |
| Medical-record history | `get_patient_medical_records` | List records in diagnosis-time order. |
| Evidence and consent | `get_record_evidence`, `get_record_consents` | Retrieve evidence metadata and consent history for a medical record. |
| Profile | `get_patient_profile`, `update_patient_profile` | Read or update patient contact and current-location details. |
| Emergency locations | `get_emergency_locations`, `save_emergency_location`, `delete_emergency_location` | Manage additional locations associated with a patient. |

### Doctor features

| Feature | Suggested function | Purpose |
|---|---|---|
| Appointment schedule | `get_doctor_appointments` | List a doctor's appointments within a time range. |
| Patient list | `get_doctor_patients` | List patients associated with a doctor's appointments or medical records. |
| Patient conditions and treatments | `get_patient_conditions`, `get_patient_treatments`, `add_patient_condition`, `create_patient_treatment`, `update_patient_treatment` | Read and maintain care information, subject to authorization. |
| Medical-record history | `get_patient_medical_records` | List medical records for a patient the doctor is permitted to access. |
| Create/update assessment | `create_medical_record`, `update_medical_record` | Store diagnosis and treatment information linked to an appointment. |
| Evidence | `add_record_evidence`, `get_record_evidence` | Store and retrieve evidence metadata; file bytes remain in file/object storage. |
| Practice details | `get_doctor_practice` | Retrieve clinic and practice-area information. |
| Availability | `get_doctor_availability`, `save_doctor_availability` | Read or update date/time availability. |

### Admin and operations features

| Feature | Suggested function | Purpose |
|---|---|---|
| Appointment management | `get_appointments`, `create_appointment`, `update_appointment`, `cancel_appointment` | Search and manage appointments. |
| Fleet status | `get_patrol_car_status`, `update_patrol_car_status` | Read or update a car's operational status and location. |
| Crew | `get_patrol_car_crew`, `update_crew_availability` | Read crew assignments and availability. |
| Equipment | `get_patrol_car_equipment`, `update_equipment_status` | Read equipment assigned to a car and its availability status. |
| Operating schedule | `get_patrol_car_schedule`, `save_patrol_car_schedule` | Read or update the days and hours a car operates. |
| Coverage | `get_patrol_car_coverage`, `save_patrol_car_coverage` | Read or update the areas and time windows covered by a car. |
| Dispatch candidates | `get_dispatch_candidates` | Find appointments eligible for a selected date, area, and patrol car. |
| Traffic conditions | `get_traffic_conditions`, `save_traffic_condition` | Read or update road conditions used by route planning. |
| Access log | `get_evidence_access_log`, `log_evidence_access` | Review and record evidence access. |

### Spatial queries

| Feature | Suggested function | Purpose |
|---|---|---|
| Patrol-car coverage at a time | `find_covering_patrol_cars` | Find operational cars whose coverage area contains a location and whose coverage hours include the requested time. |
| Nearest available car | `find_nearest_available_car` | Rank operational and unassigned cars by distance from a location. |
| Patients in an area | `get_patients_in_area` | Find patient locations inside a selected area. |
| Traffic near a route | `get_traffic_conditions` | Find traffic geometries intersecting a route or search area. |

### Route queries

| Feature | Suggested function | Purpose |
|---|---|---|
| Dispatch candidates | `get_dispatch_candidates` | Retrieve pickup appointments for a selected day, area, and car. |
| Route details | `get_route_plan` | Retrieve a route plan and its ordered stops. |
| Save a calculated route | `save_route_plan` | Persist a route plan and its stops after an external routing algorithm/engine calculates them. |
| Route history | `get_patrol_car_route_history` | List previous route plans for a patrol car. |

The current schema uses `route_plan` and `route_stop`: a route plan belongs to a patrol car, and its stops are ordered by `stop_order`. A database function that only reads these tables should not claim to optimize a route. Route optimization requires a routing engine or network calculation; the database can then store the resulting path, distance, travel time, and ordered stops.

### Apache AGE graph queries

The graph is a manually refreshed representation of selected relational relationships. The current graph model contains:

- Nodes: `Patient`, `Doctor`, `Clinic`, `Area`, `Patrol_Car`, `Appointment`, `Doctor_Availability`, and `Operating_Schedule`.
- Edges: `schedules`, `assigned_to`, `allocated_to`, `works_at`, `practices_in`, `located_in`, `has`, and `covers`.

Useful graph queries include:

| Feature | Suggested function/query name | Purpose |
|---|---|---|
| Patient service network | `get_patient_service_network` | Explore a patient's appointments and linked doctors/cars. |
| Shared service areas | `get_shared_service_areas` | Find areas shared by doctors and patrol cars. |
| Alternative doctors | `find_alternative_doctors` | Discover doctors connected through a shared practice area. |
| Alternative cars | `find_alternative_cars` | Discover other cars serving an area. |

These are candidate-discovery and relationship-exploration queries. Validate doctor availability, car coverage, appointment conflicts, and permissions against the relational tables before making scheduling decisions. Refresh the AGE graph after relational changes when updated graph results are required.

## Example files

The accompanying example files each contain exactly one PostgreSQL function:

- `database/queries/basic.sql` — `get_doctor_appointments`
- `database/queries/spatial.sql` — `find_covering_patrol_cars`
- `database/queries/route.sql` — `get_route_plan`

The examples use the column names and types in the project's current relational schema. Review them against the database version deployed locally before running them.
