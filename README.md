# Careway • local database edition

This is an educational Next.js and TypeScript application for the supplied fictional data. Run on a trusted laptop. Do not publish the running app or enter real patient information. No GitHub, Docker, or separate PostgreSQL installation is required to run the local edition.

## Windows startup

Extract the whole ZIP to a new folder, for example C:\\adb\\Careway_Team. Open the folder containing package.json. Use the same PowerShell window where node -v and npm -v work. Node 24 is the tested runtime. If you use fnm, run the following in PowerShell.

    fnm env --shell powershell | Out-String | Invoke-Expression
    fnm install --use 24
    Set-Location C:\adb\Careway_Team\Careway
    npm ci
    npm run local

Alternatively double-click Start-Careway.cmd if Node and npm are in your Windows PATH. The first installation needs internet. Loading PostgreSQL, the SQL seed and graph takes time. Keep the window open. Wait for Ready, then open http://127.0.0.1:3000. For later launches use npm run local. Stop with Ctrl+C. Run only one copy at a time. The Windows launcher is provided for convenience. Linux with Node 24 was used for testing.

## Accounts

The terminal prints four different sign-in codes. Enter the code on the same line as your username. The usernames are patient1, doctor48, care.dispatch and care.manager. The codes are generated per installation. Other patients and doctors have aliases such as patient2 and doctor49. The manager can retrieve classroom codes under Accounts by user ID. A personal password set in Settings replaces a classroom code. Passwords for registered users cannot be retrieved. Manager is an admin account with an extra manager flag. Only use synthetic identities. Anyone with access to this terminal or local database can access the teaching dataset.

The main website uses the database. /demo preserves the old browser-only demonstration. /operations is the legacy query console for managers. Use Trips on the main page for the updated planner.

## Class walkthrough

1. Log in as patient1. Under Visits select appointment 516 with doctor48. Consent → Consent before a visit. Submit diagnosis consent. Submit recording consent separately if desired. Only use test data. The patient name and server time are recorded. These decisions are linked to the new medical record on signing.
2. Sign out. As doctor48, choose Records → Sign consultation. Enter appointment 516, confirm identity, enter symptoms, diagnosis and treatment. To test confidentiality select Yes and provide the private reason. Save the new record ID. This signs and completes the appointment. For another run book a new visit first.
3. Evidence → Upload evidence. Supply the new record ID, actual recording time after consent in Taiwan time and a test PNG, JPEG or MP4 up to 5 MB. The app stores the bytes in PostgreSQL and hashes them. Under Verify integrity leave the optional file blank to verify stored bytes. Select a different file to demonstrate a mismatch. The recorded time is supplied by the user. Hash comparison does not authenticate the original or prevent a database owner from changing both hash and file.
4. As patient1 check Records. A secret visit and its attachments are absent. As doctor48 use Release diagnosis when ready. As patient1 check again and download the file. In Audit the treating doctor or manager can review viewed, changed and copied events. Opening a list logs the returned records and evidence metadata, not just a selected row. Original seed files are unavailable. Their hashes can be compared against an independently supplied copy.
5. As patient1 use Booking → Find available times to choose a dated session. Pickup requires a covered location and a free car. Change time keeps the same doctor. Find alternatives uses AGE and SQL with the original appointment ID. Try 516 before completing it, on 2026-12-01. Replacing cancels the old visit and creates the new visit atomically. Fresh consent is required. Historical dates are available for classroom use.
6. As care.dispatch or care.manager open Spatial. Choose one of 29 queries. Try get_patients_in_area with 15. Trips → Plan pickups uses 2026-12-01, area 15, clinic 11, car 26, 8 seats, 00:00 departure and 35 km/h. Calculate then Save plan. Saved routes shows the full plan and patient legs. Saving does not reassign individual appointments. Use Visits to assign one covered car. Fleet manages dated hours and coverage. Traffic accepts WGS84 LINESTRING road segments.
7. Doctor practice and fleet schedules repeat for 1, 4, 8 or 12 weeks. The sessions are stored as dated rows. Enter a new start time for a second session. Check the chosen period before updating.

## Persistence and limitations

PGlite runs locally with PostGIS, btree_gist and Apache AGE. The first run loads the supplied 07.12.26 SQL seed into .careway-db. Changes persist in that folder. Keep .careway-key with it and never commit either. To make a backup, stop the app before copying both. Each laptop has independent data. The app and local database use loopback ports 3000 and 55439. The local database socket trusts software on this computer. The classroom login, uploaded file checks and typed identity confirmation are not suitable for clinical deployment. No live video call, legal signing service, guardian verification or external road service is included.

Routes minimize estimated time along straight line segments. Crossings use incidents at departure and add the reported section time as an estimated penalty. Closures exclude a leg. The diagram is schematic. The entered capacity and arrival deadline are checked, but available staff, operating shifts, existing vehicle commitments and actual road restrictions require manual review before dispatch. Database plans and appointment assignments are separate.

See TEAM-REVIEW.md for the API and coverage map. The portal is for the local launcher. Connecting to another server requires a reviewed database migration, access policy and server configuration. Do not apply the local seed or portal.sql to a live team database.
