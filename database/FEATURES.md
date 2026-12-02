**Category key:** **Basic** = relational filters/joins; **Spatial** = PostGIS geometry predicates or distance; **Route** = reading or calculating routes. Route planning may also use spatial and relational data.

### Patient

| Feature | Parameters | Fields to query or return | Category |
|---|---|---|---|
| Overview and appointments | Authenticated `patient_id`; optional date range and visit type; page/limit | `appointment`: `appointment_id`, `scheduled_start`, `scheduled_end`, `priority`, `doctor_id`, `patrol_car_id`; join `doctor.full_name`, `clinic.clinic_address`; derive planned/current/past from times | Basic |
| Book, reschedule, cancel a visit | `patient_id`, `doctor_id`, start/end time, visit type; `patrol_car_id` for pickup; appointment ID for edits | Read doctor/car availability and conflicting appointments; write appointment fields. Use `patrol_car_id IS NULL` for online visits in the current schema | Basic; Spatial if selecting a car/service area by location |
| My conditions and treatments | Authenticated `patient_id` | Join `diagnosed_with.disease_id` to `disease.disease_name`; read `treatment.treatment_id`, `treatment_name`, `is_ongoing` | Basic |
| Medical records / visit history | Authenticated `patient_id`; optional date range | `medical_record`: `medical_record_id`, `diagnosis_datetime`, `symptoms`, `diagnosis`, `treatment_provided`, `is_remote`, `is_diagnosis_secret`, `secret_reason`, `doctor_id`; join doctor name, `consent` and `evidence` metadata. Return diagnosis/treatment only when policy allows | Basic |
| Patient profile | Authenticated `patient_id` | Read/update `full_name`, `identity_number`, `date_of_birth`, contact fields, `medical_history`, emergency contact fields, `current_address`, `current_location` | Basic; Spatial when using `current_location` |
| Emergency locations | Authenticated `patient_id`; `location_no` for update/delete | `emergency_location.location_no`, `location` (point); insert/update/delete only the patient’s own rows | Spatial |
| Pickup route details | Authenticated `patient_id`; optional date or trip/calculation ID | `route`: `patrol_car_id`, `path`, `distance`, `travel_time`, `calculated_at`, `visit_order`; optionally join the related appointment | Route |
| Account settings | Authenticated `user_id` | `app_user.username`, `user_role`, `is_active`; update username and a server-generated password hash. Never return `password_hash` | Basic |

### Doctor

| Feature | Parameters | Fields to query or return | Category |
|---|---|---|---|
| Overview and appointment schedule | Authenticated `doctor_id`; date range; optional visit type | `appointment` fields plus patient name, clinic address, and optional patrol car; restrict to the signed-in doctor | Basic |
| Caseload | Authenticated `doctor_id`; optional `patient_id` | Find patients linked through the doctor’s appointments and/or authored medical records; return `patient_id`, `full_name` | Basic |
| Patient conditions and treatments | `patient_id` selected from the doctor’s permitted caseload | Conditions via `diagnosed_with` + `disease`; treatments via `treatment`; writes to add a condition/treatment or update `is_ongoing` | Basic |
| Encounters and record history | Authenticated `doctor_id`, selected `patient_id`; optional date range | Doctor’s appointments and `medical_record` rows; join `consent`, `evidence`, and relevant `access_log` entries. Fields include symptoms, diagnosis, treatment, timestamps, remote/secret flags, evidence metadata | Basic |
| Create or update an assessment | Authenticated `doctor_id`, `patient_id`; symptoms, diagnosis, treatment, remote flag, restriction flag/reason, verification/signature times | Insert/update `medical_record`; record consent and evidence separately. Enforce patient verification for remote records, consent before recording, and restriction rules | Basic |
| Release a restricted diagnosis | `medical_record_id`, authenticated treating `doctor_id`, release action/time | Update the record’s visibility state and record the actor/time; make the released diagnosis available to the patient under the application’s access policy | Basic |
| Practice and account details | Authenticated `doctor_id` | `doctor` specialty/license/contact/clinic; `practices_in.area_id`; `doctor_availability`; linked `app_user` username/status | Basic; Spatial if matching practice areas to a patient location |
| Weekly availability | Authenticated `doctor_id`; date or recurring template; start/end time; availability type | Read/write `doctor_availability.doctor_id`, `available_day`, `start_hour`, `end_hour`, `availability_type`; check for overlapping sessions and existing bookings | Basic |

### Admin

| Feature | Parameters | Fields to query or return | Category |
|---|---|---|---|
| Overview, appointment list and booking | Optional date range, visit type, patient/doctor filters; appointment ID for changes | Appointment fields plus patient, doctor, clinic, and car details; create/update/cancel appointments and check patient/doctor/car conflicts | Basic |
| Fleet status and crew | Selected `patrol_car_id` | `patrol_car.is_available`, `current_location`; `crew_member.full_name`, `is_available` | Basic; Spatial if locating/assigning the nearest car |
| Equipment | Selected `patrol_car_id` | Join `equipped_with` to `equipment`; return equipment name/type and availability | Basic |
| Car operating schedule and coverage | `patrol_car_id`, operation date, area, start/end time | `operating_schedule.hours_available`; `covers.area_id`, `start_hour`, `end_hour`; validate covered hours and overlapping coverage | Basic; Spatial if checking whether a pickup falls inside an area |
| Pickup dispatch | Appointment date, service area, car ID | Pickup appointments and patient locations; car location; area coverage; stop order, route path, distance and travel time | Route; Spatial for area membership and locations |
| Traffic conditions | Time window; optionally a road section or area | `traffic_condition.condition_type`, `road_section`, `travel_time`, `start_time`, `end_time` | Spatial; Route when used to recalculate travel |
| Access log | Optional user, record, action, and time filters | `access_log.medical_record_id`, `evidence_no`, `access_type`, `accessed_at`, `user_id`; join account identity | Basic |

### Manager

| Feature | Parameters | Fields to query or return | Category |
|---|---|---|---|
| Clinic-wide appointment timeline | Date range, period (planned/current/past), patient/doctor filters; page/limit | All appointment fields plus patient and doctor names, visit type/car, and computed time phase | Basic |
| People directory | Search text, role, page/limit | Patient names/IDs; doctor names/IDs and specialty; administrator accounts from `app_user` | Basic |
| Medical-record overview | Patient/doctor/date filters; page/limit | Record ID, patient/doctor IDs, assessment time, remote/restriction state, and permitted summary fields. Apply record-visibility and role policy rather than exposing all clinical details | Basic |
| Pickup dispatch | Date, area, car | Same dispatch inputs/outputs as Admin; route and stops for the selected trip | Route; Spatial |
| Care directory | Search text; patient, role, status filters; page/limit | Treatments and status; emergency locations with owner; accounts with username, role, active status, and linked patient/doctor | Basic; Spatial if filtering locations by map area |
| Database explorer | Table name, search text, page/limit | Selected table’s columns and rows; use an allowlist of the 24 schema tables and apply access controls to sensitive columns | Basic |

**Implementation notes:** Use the authenticated identity to determine `patient_id`, `doctor_id`, or admin permissions; don’t trust a client-supplied ID as the access boundary. The schema’s `app_user.user_role` allows `patient`, `doctor`, and `admin`, but not `manager`, so manager authorization needs a defined representation. Also, the demo’s weekly recurring availability differs from the schema’s date-specific `doctor_availability`; appointment visit type/status are not explicit columns; and `route` stores results but the schema shown has no road-network dataset for real route calculation. The demo’s browser activity log also includes actions beyond the schema’s `access_log.access_type` values. These need decisions before wiring the UI to production queries.
