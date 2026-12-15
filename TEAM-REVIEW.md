# Section 3.5 · Website and database

The source is based on adb-final-project-master (1).zip, not an inspection of later GitHub commits. This guide describes the delivered local application. Source files from the team remain available for comparison.

## Roles and user stories

| Role | User story | Page and actions |
|---|---|---|
| Everyone | As a user, I want to sign in, change my password and end my session so my work is associated with my account. | Sign in and Settings · login, me, password, logout |
| Patient | As a new patient, I want to register so I can use my own account. | Register · signup |
| Patient | As a patient, I want to maintain contact information and emergency points and review diseases, treatment and nearby clinics. | Profile · profile, editProfile, location, removeLocation |
| Patient and staff | As a scheduler, I want to find a free half hour, book online or arrange pickup, change time or replace a doctor without losing the existing visit if a transaction fails. | Visits and Booking · appointments, slots, book, retime, move, alternatives, replace, cancel |
| Patient | As a patient, I want separate decisions for diagnosis and recording so I can accept consultation without authorizing recording. | Consent · consent, agreeRecord |
| Doctor | As a doctor, I want to view my own patients and set repeated sessions to control my working times. | Patients and Practice · directory, practice, schedule |
| Doctor | As a doctor, I want to maintain conditions and treatments and sign a consultation after confirming identity and consent. | Profile and Records · condition, treatment, changeTreatment, createRecord, editRecord |
| Doctor | As the treating doctor, I want to save a confidential visit with a reason and explicitly release it later. | Records · createRecord, release |
| Patient and doctor | As an authorized participant, I want to review released visits, filter remote diagnoses by date order and obtain evidence. | Records and Evidence · records, download |
| Doctor and manager | As a reviewer, I want to check stored hashes or compare a supplied copy and see who viewed, changed or copied records. | Evidence and Audit · verify, audit. Only the treating doctor can upload. |
| Dispatch and manager | As a dispatcher, I want to coordinate vehicles, crews, equipment, traffic, coverage, pickup order and clinic arrival. | Visits, Fleet, Traffic, Spatial and Trips · assign, status, fleet, vehicle, crew, equipment, hours, coverage, traffic, incident, spatial, groups, plan, savePlan, plans |
| Manager | As a manager, I want to review the directory and past, current and planned appointments, disable accounts and administer classroom sign-in codes. | Patients, Visits and Accounts · directory, accounts, toggle, classCode |

## API

The main portal uses POST /api/care with JSON containing action and the fields displayed by the form. It uses a same-origin HttpOnly session cookie and checks role and record ownership on the server. For example, send {"action":"spatial","name":"get_patients_in_area","area_id":15} from an authenticated dispatch or manager session. Successful responses are JSON objects keyed by result table. Rejected actions return HTTP 400 with an error string. The earlier /api/workspace GET task and POST booking routes are retained for the manager query console. The old /demo uses browser data.

## Implementation by contributor

- Khanh. The original basic.sql includes examples, duplicate definitions and incompatible SQL. Seven selected functions are installed from workspace.sql. Other behaviors use bound SQL in app/api/care/route.ts, lib/visits.ts, lib/clinical.ts and lib/dispatch.ts. The table below maps intended behaviors, not a claim that all original functions execute unchanged.
- Zebra. The portal runs each named statement in database/queries/spatial.sql through an allowlist. Select Spatial then the query. Some valid filters return zero rows.
- Jaden. The old route reader required nonexistent tables and is archived as route-original.sql. pickups.sql groups assigned pickups, trip.sql calculates PostGIS edges and traffic estimates, route.sql searches feasible orders up to seven patients. lib/trips.ts uses dynamic programming for eight to twelve. Save plan stores full trip_plan legs including the clinic and inserts patient legs into route. The older manager console has its own distance-only preview.
- Quoc. The AGE setup and graph population run on initial load. graph.sql discovers doctors through shared practice areas. alternatives.sql checks specialty and availability. lib/visits.ts rechecks slots, cancels and replaces in one transaction. A new visit needs its own consent. If practice area relationships are edited externally, refresh the AGE graph.
- Angie. portal.sql adds login sessions, manager flag, pre-consultation agreements, links for newly created records, evidence bytes and saved plans. It adjusts appointment overlap constraints so cancelled slots can be reused. consent retains its original medical_record_id key. lib/clinical.ts handles privacy, logging and SHA-256 verification. Older visits have no inferred appointment links. A typed identity confirmation and timestamp demonstrate signing, without cryptographic signatures.

## Relational coverage

| Original declaration | Frontend equivalent |
|---|---|
| get_patient_appointments | Visits |
| create_appointment | Booking |
| update_appointment | Booking · change time or replace |
| cancel_appointment | Visits · cancel |
| get_patient_conditions | Profile · conditions |
| get_patient_treatments | Profile · treatments |
| get_patient_medical_records | Records · consultation history |
| get_record_evidence | Records and Evidence |
| get_record_consents | Records · consent |
| get_patient_profile | Profile |
| update_patient_profile | Profile · edit contact details |
| get_emergency_locations | Profile · locations |
| save_emergency_location | Profile · save emergency point |
| delete_emergency_location | Profile · remove point |
| get_doctor_appointments | Visits as doctor |
| get_doctor_patients | Patients as doctor |
| add_patient_condition | Profile · add condition |
| create_patient_treatment | Profile · start treatment |
| update_patient_treatment | Profile · update treatment |
| create_medical_record | Records · sign consultation |
| update_medical_record | Records · update |
| add_record_evidence | Evidence · upload |
| get_record_evidence | Records and Evidence (duplicate declaration) |
| get_doctor_practice | Practice |
| get_doctor_availability | Practice |
| save_doctor_availability | Practice · set weekly session |
| get_appointments | Visits as staff |
| get_patrol_car_status | Fleet |
| update_patrol_car_status | Fleet · update car |
| get_patrol_car_crew | Fleet |
| update_crew_availability | Fleet · crew availability |
| get_patrol_car_equipment | Fleet |
| update_equipment_status | Fleet · equipment availability |
| get_patrol_car_schedule | Fleet |
| save_patrol_car_schedule | Fleet · operating hours |
| get_patrol_car_coverage | Fleet |
| save_patrol_car_coverage | Fleet · area coverage |
| get_dispatch_candidates | Spatial · dispatch candidates |
| get_traffic_conditions | Traffic and Spatial |
| save_traffic_condition | Traffic · record incident |
| get_evidence_access_log | Audit |
| log_evidence_access | Automatic on record or evidence actions |

## Spatial menu and inputs

| Query | Fields |
|---|---|
| find_covering_patrol_cars | lon, lat, at_time |
| find_nearest_available_car | lon, lat, from_time, to_time, how_many |
| get_patients_in_area | area_id |
| get_traffic_conditions | route_id, area_id, at_time |
| area_containing_patient | patient_id |
| clinics_near_patient | patient_id, radius_m |
| nearest_clinics | patient_id, how_many |
| patient_in_clinic_service_area | patient_id, clinic_id |
| distance_patient_clinic | patient_id, clinic_id |
| distance_patient_car | patient_id, patrol_car_id |
| distance_patient_patient | patient_id, other_patient_id |
| distance_between_points | lon_a, lat_a, lon_b, lat_b |
| patients_near_clinic | clinic_id, radius_m |
| nearest_available_cars | patient_id, how_many |
| patients_in_car_radius | patrol_car_id, radius_m |
| clinics_near_area | area_id, radius_m |
| doctor_area_patients | doctor_id |
| dispatch_candidates | appointment_id, how_many, equipment_type |
| car_trip_route | patrol_car_id |
| pickup_candidates_near_route | patrol_car_id, max_distance_m |
| active_traffic_incidents | at_time |
| routes_affected_by_incident | condition_id |
| pickup_groups | from_time, to_time, eps_m, slot_minutes |
| combinable_pickup_trips | from_time, to_time, max_gap_m, max_minutes |
| areas_coverage_gaps | day |
| patients_outside_areas | None |
| patients_in_multiple_areas | None |
| area_workload | from_time, to_time |
| underserved_recurring_patients | from_time, to_time, min_visits, min_distance_m, eps_m, min_patients |

## Testing

Run npm run build. In a separate test extraction, set $env:CAREWAY_DIR='.careway-test1' in both PowerShell windows before starting node scripts/local-db.mjs in one and node scripts/test-portal.mjs in the other. Use a fresh test directory only. The test changes records. Stop and restart using the same test directory, then run node scripts/restart-test.mjs. Never point these tests at a shared environment. For only the PostGIS statements, node scripts/spatial.mjs uses the running loopback database.

Tests cover all 29 spatial queries with sample inputs, account access, weekly schedule examples, pickup and online booking, duplicate rejection, cancellation, changing time, graph replacement, route calculation and saving, consent enforcement, confidentiality, release, file verification and comparison, download logs, signup and persistence. Additional edits and edge cases need manual review before broader use.
