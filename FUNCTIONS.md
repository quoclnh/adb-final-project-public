# Careway role functions and ERD relationships

The role menus below provide patient-specific and doctor-specific views of the synthetic ERD dataset. The Admin Database page runs read-only SQL queries or invokes pre-created public database functions with parameters. The following functions run in the browser. The seven separate Next.js API routes in the downloadable project are independent.

| Workspace and function | Data relationship and behavior |
|---|---|
| Patient · My health · Conditions | Match the active patient by patient_id in diagnosed_with and resolve each disease_id in disease. Display disease names. Patients can read their list. |
| Patient · My health · Treatments | Find treatment by patient_id and show treatment_name with ongoing or completed status. |
| Patient · My health · Clinical history | Find medical_record by patient_id. Show date, doctor, symptoms and released diagnosis and treatment. Follow record ID to consent and released evidence metadata. Suppress restricted diagnosis, treatment and evidence. |
| Patient · My health · Visit history | Follow appointment to doctor, clinic and optional patrol car. Distinguish pickup from online using the car ID. |
| Patient · My health · Pickup and account | Display emergency_location entries, stored route stops and the patient’s own account identity. Show an empty state when a relationship has no rows. |
| Patient · My profile and Appointments | Edit contact, identity, history, emergency contact, address and geographic point. Book, reschedule or cancel demo visits. |
| Doctor · Clinical workspace · Practice | Resolve the active doctor’s clinic, practice areas, dated consultation or emergency sessions and account. |
| Doctor · Clinical workspace · Caseload | Select only patients linked by that doctor’s appointment or authored assessment. Review the selected patient’s conditions and treatments. Add a catalog disease or treatment and update treatment status. A disease can be linked to the same patient only once. |
| Doctor · Clinical workspace · Encounters | Display the selected patient’s visits and assessments belonging to the active doctor. Resolve consent, evidence metadata and audit events for those assessments. |
| Admin · Operations · Fleet | Select a car, inspect and change its demo dispatch availability. Resolve its crew, installed equipment, operating dates and area coverage windows. |
| Admin · Operations · Transport | Show the selected car’s allocated appointments, patient stops and stored route metrics. Inspect recorded traffic conditions. The page displays stored routes; it does not compute a new optimal route. |
| Admin · Database | Run read-only SQL queries or call pre-created public database functions with JSON parameters. Query results are limited to 200 rows and a 10-second timeout. |
| Manager · Appointments | View the cross-doctor appointment timeline. |

The seeded ERD records and the appointment editor’s locally created visits are displayed separately. Clinical edits and fleet availability use local browser storage. Only synthetic data belongs in this demo. Evidence rows describe files; the original media files are not included. Database-backed authorization and persistence remain integration work.

## Recurring clinic sessions and the six team decisions

- Doctor / Weekly availability edits the selected doctor's Monday–Sunday template. The saved hours repeat in every calendar week. Existing appointments remain booked. Patients select a doctor and a dated free slot during booking. The examples include five patient identities and five doctors.
- Admin / Car schedule stores recurring slots independently for car 12 (East District) and car 14 (North District). Pickup bookings check both doctor and car hours and collisions with existing patient, doctor and car bookings. Online bookings require only a doctor and patient.
- Admin / Pickup dispatch filters assigned pickups by date and named area, excludes online visits, and checks every distinct stop order for the shortest route from the car base to the clinic on the synthetic rectangular street grid. Distances count grid blocks. Capacity and appointment-deadline optimization remain outside this preview.
- Patients choose a free slot directly. No patient availability table or approval queue is required.
- The manager timeline derives planned, current and past from appointment time. Cancel removes the booking and releases the slot. Past means time elapsed; visit records provide separate evidence of care.
- New demo record views and edits carry an actor user ID, action and time. The Access log is an operational demo view. Production enforcement and a tamper-resistant database audit trail remain separate work.
- My health / Encounters and Clinical workspace / Encounters show dated remote assessments newest first, with doctor and treatment_provided from each medical record. Ongoing therapies come from treatment. Neither clinical-history lookup depends on an appointment join.

### Patient care details and manager care directory
Patient → Care details displays that patient's treatments and ongoing/completed status, editable emergency coordinates, and linked app user account. Patients can add, edit and remove their own emergency points, change a unique demo email username, and set a demo password to protect subsequent account-setting changes. Only a salted verifier is saved. This browser-local settings lock does not authenticate the demo workspace selector.
Manager → Care directory has searchable lists across patients: treatments and their status, emergency points and their owners, and accounts with username, role, status and linked person. It includes browser-local edits and does not expose passwords or their verifiers. Two of the five selectable example patients lack seeded app_user rows, so the demo supplies visibly demo-prefixed account IDs for them.
