# Careway — Role-Based Feature Specification (Two Main Flows)

## 1. Purpose and scope

Implement only the UI and behavior required to demonstrate the two defined Careway workflows:

1. **Smooth appointment:** A patient submits a request; the manager sets its priority and confirms a doctor, patrol car, and route; the patrol car collects the patient and takes them to the clinic; the doctor conducts the consultation and records the result.
2. **Urgent appointment with disruptions:** The same workflow, but the manager must respond to an unavailable doctor, a broken-down patrol car, and a road closure. The manager reviews and approves replacements while preserving the appointment time slot.

This is a workflow-focused specification, not a complete hospital-management product. Do not add unrelated dashboards, directories, profile management, analytics, CRUD pages, or general-purpose administration features.

## 2. Roles in scope

| Role | Responsibility in these flows |
|---|---|
| Patient | Submit a care/transport request and view its progress and appointment details. |
| Manager | Orchestrate the request: set priority, confirm doctor/car assignments, approve route plans, and resolve disruptions. |
| Doctor | View assigned appointments, conduct the clinic consultation, and save the medical record. |
| Admin | Not an actor in either demonstrated flow. Do not build Admin-specific tabs or features for this scope. |

There is **no separate driver role**. A patrol car and its crew are operational resources coordinated by the Manager. Do not create driver authentication or a driver dashboard.

## 3. Global workflow rules

- The patient enters symptoms as free text. Do not ask the patient to select a medical specialty.
- The patient does not choose or manually set appointment priority. The Manager sets priority after reviewing the request.
- The patient provides a pickup address/location and requested appointment time. The patient does not choose a clinic or doctor.
- The system suggests a suitable doctor and patrol car based on the patient's pickup location, requested time, availability, service-area/coverage constraints, and resource conflicts.
- Each doctor is mapped to exactly one clinic. The clinic is therefore determined automatically by the assigned doctor; do not assign or let the patient select a clinic independently.
- The Manager reviews and confirms the doctor and patrol car assignments. The clinic shown in the appointment is derived from the confirmed doctor's clinic mapping.
- The patrol car picks up the patient and transports them to the assigned doctor's clinic. Doctors do not travel to patients' homes.
- Any replacement doctor, replacement patrol car, or changed route requires Manager approval.
- When resolving Flow 2 disruptions, preserve the original appointment slot if a valid replacement plan can be made.
- Show the original route in red and the suggested/replacement route in blue.
- Appointment status values used by the current project are lowercase: `init`, `scheduled`, `cancelled`, `completed`.
- Priority is represented numerically in the database (1–5). The UI may show human-readable labels such as `NORMAL` and `URGENT`; keep the mapping consistent with the existing project.
- Do not invent a separate status lifecycle for transport unless it is already supported by the schema/application.

## 4. Role-based tabs and required features

Only create the tabs listed below. A tab should contain the minimum controls and information needed to complete or observe the two flows.

### 4.1 Patient

#### Tab: Request appointment

**Purpose:** Submit the information needed for the Manager to schedule a pickup appointment.

Required fields:
- Symptoms (free-text, required).
- Pickup address/location (required; allow map selection if the existing application supports it).
- Requested date and time or time slot (required).
- Any existing patient identity/contact information needed to identify the requester should be read from the authenticated account where possible, not re-entered unnecessarily.

Actions:
- Submit request.
- Show validation errors for missing or invalid required fields.
- Prevent duplicate submissions caused by repeated clicks.
- Show a confirmation after successful submission.

Do not include:
- Specialty selection.
- Patient-selected priority.
- Clinic, doctor, or patrol-car selection.
- Route selection.

#### Tab: My appointment

**Purpose:** Let the patient follow the submitted request and see the confirmed plan.

Display, when available:
- Request/appointment status.
- Submitted symptoms.
- Requested and confirmed appointment time.
- Pickup address.
- Assigned doctor and clinic.
- Assigned patrol car and estimated pickup information, if available.
- Relevant route/transport information, if available.

The patient view is read-only for Manager-controlled scheduling fields. Do not expose internal resource-management controls.

### 4.2 Manager

#### Tab: Overview

**Purpose:** Provide an operational entry point for the two flows.

Display:
- New/unprocessed requests.
- Scheduled appointments relevant to the selected date/time range.
- Urgent appointments requiring attention.
- Appointments with an unresolved resource or route disruption.

Each row/card should provide direct access to the appointment's operational details. Avoid unrelated KPI dashboards or broad hospital analytics.

#### Tab: Appointments

**Purpose:** Review requests and manage the appointment's scheduling state.

For each request, show:
- Patient identity.
- Symptoms.
- Pickup address/location and service area.
- Requested date/time.
- Current appointment status.
- Current priority.
- Assigned doctor, patrol car, and clinic, when assigned.

Required actions:
- Open request details.
- Set or update priority.
- Confirm the appointment time slot.
- Review suggested doctors and patrol cars, taking the patient's pickup location and requested time into account.
- Confirm the selected doctor and patrol car. Derive the clinic from the selected doctor's fixed doctor-to-clinic mapping; do not provide an independent clinic assignment control.
- View the current appointment plan and its assignment history where needed to understand a disruption.

The system should suggest eligible resources; the Manager makes the final confirmation. Do not allow the patient to set priority or choose resources.

#### Tab: Pickup dispatch

**Purpose:** Plan and approve the patrol-car pickup and transport route.

Display:
- Selected appointment and patient pickup location.
- Destination clinic.
- The clinic associated with the assigned doctor (read-only/derived, not independently selectable).
- Candidate patrol cars and relevant eligibility/availability information.
- Selected patrol car and its current location.
- Route map and route summary, including distance and estimated travel time when available.
- Ordered route stops/legs as supported by the current route model.

Required actions:
- Request or calculate a route for the selected patrol car and appointment.
- Review the suggested route.
- Confirm/approve the route.
- Recalculate or select an alternative route when a disruption affects the current route.

Route visualization:
- Original/current route: red.
- Suggested/replacement route: blue.
- Make the distinction clear in the map legend and route summary.

The route represents the patrol car travelling to the patient's pickup point and then to the clinic. Do not model a doctor travelling to the patient's home.

#### Tab: Resource availability

**Purpose:** Handle the two resource-unavailability events in Flow 2.

Doctor unavailable:
- Let the Manager mark the affected doctor unavailable for the relevant appointment slot.
- Identify affected appointments.
- Show eligible replacement doctors and why they qualify (for example, available during the slot and associated with the required clinic/service area).
- Require the Manager to approve the replacement doctor.

Patrol car unavailable:
- Let the Manager mark the affected patrol car unavailable for the relevant operating date/time or coverage period supported by the application.
- Identify affected appointments.
- Show eligible replacement cars, including relevant coverage, availability, and location information.
- Allow the Manager to inspect the replacement car's location relative to the pickup point and clinic on the map.
- Require the Manager to approve the replacement car.

For both events:
- Preserve the original appointment slot when a valid replacement is available.
- Show the previous and replacement resource clearly.
- Do not silently reassign a doctor or car.

**Schema caveat:** The reviewed schema may represent doctor availability through rows in `doctor_availability` and car coverage through rows in `covers`. The demo flow notes describe removing the affected availability/coverage row to simulate the incidents. The current schema may not store an incident reason or a dedicated incident record. Do not assume those fields exist; inspect the live schema and migrations before implementing. If the UI needs to display explanations such as “sudden illness” or “mechanical failure”, treat them as demo presentation data unless proper persistence is added.

#### Tab: Traffic and route disruption

**Purpose:** Handle the road-closure event in Flow 2.

Display:
- Active traffic/road conditions relevant to the appointment's current route.
- Affected route segment on the map.
- Current/original route in red.
- Suggested alternative route in blue.
- Distance and estimated travel-time comparison when supplied by the routing logic.

Required actions:
- Review the route impact.
- Request or calculate an alternative route.
- Approve the replacement route.

A road closure is represented by a traffic condition that makes the affected road segment unavailable (for example, a null travel time if that is the convention in the current schema). Do not invent traffic fields or route-planning capabilities; inspect the current schema and route implementation.

### 4.3 Doctor

#### Tab: My appointments

**Purpose:** Let the doctor see appointments assigned to them.

Display:
- Appointment date and time.
- Patient identity.
- Relevant patient-provided symptoms.
- Appointment status.
- Clinic/location.

Only show appointments assigned to the authenticated doctor and information the doctor is authorized to access.

#### Tab: Consultation

**Purpose:** Complete the final clinical step in both flows.

For the selected appointment:
- Display the patient and appointment context.
- Allow the doctor to enter consultation findings and the medical-record fields supported by the existing schema.
- Save the medical record and associate it with the correct patient/appointment using the application's existing data model.
- Confirm successful saving.

Do not add unrelated clinical modules, treatment-plan management, prescriptions, or longitudinal health dashboards unless they are necessary fields already required by the existing consultation/medical-record implementation.

## 5. End-to-end flow requirements

### Flow 1 — Smooth appointment

1. Patient opens **Request appointment**.
2. Patient enters symptoms, pickup address/location, and requested date/time.
3. System creates the request and makes it visible to the Manager.
4. Manager opens the request in **Overview** or **Appointments**.
5. Manager reviews symptoms and sets `NORMAL` priority.
6. System suggests an eligible doctor based on the patient's pickup location and requested time, and suggests a patrol car based on pickup location, coverage, availability, and the required trip. The clinic is derived from each candidate doctor's fixed clinic mapping.
7. Manager reviews and confirms the doctor and patrol car. The assigned doctor's clinic becomes the appointment clinic automatically.
8. Manager opens **Pickup dispatch**, reviews the car-to-patient-to-assigned-clinic route, and approves it.
9. Patient can view the confirmed appointment in **My appointment**.
10. Patrol car picks up the patient and transports them to the clinic.
11. Doctor opens the assigned appointment and completes the consultation.
12. Doctor saves the medical record.
13. Appointment reaches `completed`.

### Flow 2 — Urgent appointment with disruptions

1. Patient submits symptoms, pickup address/location, and requested date/time.
2. Manager reviews the request and sets `URGENT` priority.
3. System suggests an initial doctor based on the patient's pickup location and requested time, and a patrol car based on location, coverage, availability, and the required trip. The clinic is derived from the suggested doctor's fixed clinic mapping.
4. Manager confirms the initial doctor and patrol car; the clinic follows automatically from the assigned doctor. The Manager then approves the route to that clinic.
5. **Doctor disruption:** The initially assigned doctor becomes unavailable for the appointment slot. The Manager reviews affected appointments, selects an eligible suggested replacement, and approves the reassignment.
6. **Patrol-car disruption:** The initially assigned car becomes unavailable. The Manager reviews eligible replacement cars and their locations, then approves a replacement.
7. **Road disruption:** A road closure affects the current route. The Manager reviews the impact, compares the suggested alternative, and approves the replacement route.
8. The original appointment slot remains unchanged.
9. Patient is picked up and transported to the clinic using the approved plan.
10. Replacement doctor conducts the consultation and saves the medical record.
11. Appointment reaches `completed`.

## 6. Cross-role consistency

- All roles must see consistent appointment time, status, priority, doctor, car, and clinic information, subject to their permissions.
- When the Manager confirms a scheduling change, the patient and affected doctor views must reflect the latest assignment.
- The doctor must not see an appointment as assigned to them after the Manager has approved a replacement doctor.
- The patient must not be allowed to modify Manager-controlled priority, resource assignments, or route approval.
- A route or resource replacement must not create a second appointment or accidentally change the appointment slot.
- Mutations must be persisted; do not rely on browser-only state as the source of truth.

## 7. Authorization and data boundaries

- Patient: may create a request and read only their own request/appointment details.
- Doctor: may read appointments assigned to them and create/update consultation records they are authorized to manage.
- Manager: may review and orchestrate the appointments/resources required by these flows, including priority, assignments, availability disruptions, and route approval.
- Admin: no workflow feature is required for these two flows. Preserve existing technical/admin access controls, but do not build additional Admin UI as part of this specification.
- Enforce authorization on the server/database layer. Hiding a tab or button is not sufficient.
- Do not expose password hashes, unrelated patient records, or restricted clinical details to roles that do not need them.

## 8. Data and implementation constraints

Before implementing any feature:
1. Inspect the current database schema, migrations, existing SQL functions, and application code.
2. Reuse existing tables, functions, naming conventions, and status semantics where possible.
3. Do not assume a field, table, status, route-plan entity, incident log, or approval flag exists just because the UI needs to represent a concept.
4. Where a required workflow capability is missing from the schema, document the gap and propose the smallest migration or model change before coding against it.
5. Keep appointment/resource/route mutations transaction-safe and protect against concurrent conflicting assignments.
6. Treat the relational database as the source of truth. Apache AGE, if used, is supplementary and must not become the authoritative source for appointment or resource state.
7. Keep routing-engine responsibilities distinct from the `route` table: stored route legs do not themselves calculate an optimal road route.

Known caveats from the reviewed project materials:
- The `appointment` schema previously reviewed had a non-null doctor reference, which may complicate creating a request before a doctor is assigned. Inspect the current schema and choose a minimal supported request lifecycle; do not silently insert a placeholder doctor.
- The reviewed `route` table stores route legs. It may not provide a route-plan identifier, grouping, or approval state. Inspect current migrations before assuming those concepts exist.
- The reviewed schema may not support date/slot-specific doctor unavailability or date-specific patrol-car incidents as first-class records.
- The reviewed `app_user.user_role` constraint did not include `manager`. Verify whether this has since been changed before implementing Manager authorization.
- Use the project's actual priority mapping and status constraints. Do not invent a mapping if it is already defined elsewhere.

## 9. Explicitly out of scope

Do not implement these unless later requested:
- Admin-specific tabs, technical support tools, database console, or access-log management.
- People directories or general user-management screens.
- General patient profile management.
- General doctor profile/practice management.
- Weekly availability editors unrelated to the specific scheduling needs of the two flows.
- General medical-record browsing/search unrelated to the assigned consultation.
- Care directories, treatment dashboards, or longitudinal health analytics.
- Broad hospital KPI/operations analytics.
- Generic fleet-management CRUD.
- Separate driver/crew-member login or dashboard.
- Patient-selected specialty, priority, clinic, doctor, car, or route.
- Doctor home visits.
- Features that do not contribute directly to request submission, scheduling, pickup/route coordination, disruption recovery, consultation, or medical-record creation.

## 10. Acceptance criteria

The implementation is sufficient for this scope when:

- [ ] A patient can submit symptoms, pickup address/location, and requested time without selecting a specialty, priority, clinic, doctor, or patrol car.
- [ ] The Manager can review the request and set its priority.
- [ ] The system can suggest eligible doctors based on the patient's pickup location and requested time, and eligible patrol cars based on location, coverage, availability, and the required trip.
- [ ] The clinic is derived automatically from the assigned doctor's fixed 1-to-1 doctor-to-clinic mapping; it is not independently selected or assigned.
- [ ] The Manager can confirm the doctor and patrol car, with the clinic following from the confirmed doctor.
- [ ] The Manager can review and approve a route from the car to the patient's pickup point and then to the clinic.
- [ ] The patient can see the confirmed appointment details.
- [ ] The assigned doctor can see the appointment, complete the consultation, and save a medical record.
- [ ] The Manager can handle an unavailable doctor by approving a suitable replacement.
- [ ] The Manager can handle an unavailable patrol car by approving a suitable replacement.
- [ ] The Manager can handle a road closure by approving an alternative route.
- [ ] Flow 2 retains the original appointment slot after the three disruptions are resolved.
- [ ] Original and suggested routes are visually distinguishable (red and blue, respectively).
- [ ] Appointment/resource changes are persisted and reflected consistently across the relevant roles.
- [ ] Server/database authorization prevents users from accessing or modifying records outside their role and ownership.
- [ ] No unrelated tabs or features are added beyond the scope defined here.

## 11. Instructions to the AI coding agent

Implement this document as a narrow workflow slice, not as a broad role-based application redesign.

- Build only the tabs and controls explicitly listed in Section 4.
- Prefer reusing existing components and project conventions over introducing new abstractions.
- Trace each UI action to its server action/API/database operation.
- Validate every state transition and authorization rule on the server.
- Do not use mock data as a substitute for persistence in the completed workflow.
- If a required capability is absent from the current schema or backend, report the exact gap and propose the smallest change. Do not fabricate schema fields or claim unsupported functionality works.
- Keep the two demo flows executable end to end, including all three disruption-recovery steps in Flow 2.
- Do not add priorities, phases, roadmap ordering, or unrelated feature suggestions.
