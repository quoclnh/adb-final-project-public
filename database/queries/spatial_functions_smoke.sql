-- Smoke test for spatial_functions.sql. Run:
--   psql -h localhost -U postgres -d healthcare -f spatial_functions.sql
--   psql -h localhost -U postgres -d healthcare -f spatial_functions_smoke.sql
\set ON_ERROR_STOP off
\pset pager off

\echo ===== area_containing_patient =====
SELECT 'rows = ' || COUNT(*) AS result FROM area_containing_patient(35);
\echo ===== clinics_near_patient =====
SELECT 'rows = ' || COUNT(*) AS result FROM clinics_near_patient(35, 20000);
\echo ===== nearest_clinics =====
SELECT 'rows = ' || COUNT(*) AS result FROM nearest_clinics(35, 3);
\echo ===== patient_in_clinic_service_area =====
SELECT 'rows = ' || COUNT(*) AS result FROM patient_in_clinic_service_area(35, 1);
\echo ===== distance_patient_clinic =====
SELECT 'rows = ' || COUNT(*) AS result FROM distance_patient_clinic(35, 1);
\echo ===== distance_patient_car =====
SELECT 'rows = ' || COUNT(*) AS result FROM distance_patient_car(35, 8);
\echo ===== distance_patient_patient =====
SELECT 'rows = ' || COUNT(*) AS result FROM distance_patient_patient(35, 302);
\echo ===== distance_between_points =====
SELECT 'rows = ' || COUNT(*) AS result FROM distance_between_points(120.9675, 24.8138, 121.5654, 25.033);
\echo ===== patients_near_clinic =====
SELECT 'rows = ' || COUNT(*) AS result FROM patients_near_clinic(7, 20000);
\echo ===== nearest_available_cars =====
SELECT 'rows = ' || COUNT(*) AS result FROM nearest_available_cars(35, 3);
\echo ===== patients_in_car_radius =====
SELECT 'rows = ' || COUNT(*) AS result FROM patients_in_car_radius(8, 20000);
\echo ===== clinics_near_area =====
SELECT 'rows = ' || COUNT(*) AS result FROM clinics_near_area(1, 5000);
\echo ===== doctor_area_patients =====
SELECT 'rows = ' || COUNT(*) AS result FROM doctor_area_patients(32);
\echo ===== dispatch_candidates =====
SELECT 'rows = ' || COUNT(*) AS result FROM dispatch_candidates(1, 3, NULL);
\echo ===== car_trip_route =====
SELECT 'rows = ' || COUNT(*) AS result FROM car_trip_route(8);
\echo ===== pickup_candidates_near_route =====
SELECT 'rows = ' || COUNT(*) AS result FROM pickup_candidates_near_route(8, 1000);
\echo ===== active_traffic_incidents =====
SELECT 'rows = ' || COUNT(*) AS result FROM active_traffic_incidents('2026-11-14 09:00:00');
\echo ===== routes_affected_by_incident =====
SELECT 'rows = ' || COUNT(*) AS result FROM routes_affected_by_incident(1);
\echo ===== pickup_groups =====
SELECT 'rows = ' || COUNT(*) AS result FROM pickup_groups('2026-11-14', '2026-11-15', 1500, 30);
\echo ===== combinable_pickup_trips =====
SELECT 'rows = ' || COUNT(*) AS result FROM combinable_pickup_trips('2026-11-14', '2026-11-15', 2000, 30);
\echo ===== areas_coverage_gaps =====
SELECT 'rows = ' || COUNT(*) AS result FROM areas_coverage_gaps('2026-11-14');
\echo ===== patients_outside_areas =====
SELECT 'rows = ' || COUNT(*) AS result FROM patients_outside_areas();
\echo ===== patients_in_multiple_areas =====
SELECT 'rows = ' || COUNT(*) AS result FROM patients_in_multiple_areas();
\echo ===== area_workload =====
SELECT 'rows = ' || COUNT(*) AS result FROM area_workload('2026-11-01', '2026-12-01');
\echo ===== underserved_recurring_patients =====
SELECT 'rows = ' || COUNT(*) AS result FROM underserved_recurring_patients('2026-09-01', '2026-12-01', 2, 3000, 2000, 3);
\echo ===== find_covering_patrol_cars =====
SELECT 'rows = ' || COUNT(*) AS result FROM find_covering_patrol_cars(121.5654, 25.033, '2026-11-14 10:00:00');
\echo ===== find_nearest_available_car =====
SELECT 'rows = ' || COUNT(*) AS result FROM find_nearest_available_car(121.5654, 25.033, '2026-11-14 10:00:00', '2026-11-14 10:30:00', 3);
\echo ===== get_patients_in_area =====
SELECT 'rows = ' || COUNT(*) AS result FROM get_patients_in_area(1);
\echo ===== get_traffic_conditions =====
SELECT 'rows = ' || COUNT(*) AS result FROM get_traffic_conditions(NULL, NULL, '2026-11-14 09:00:00');

\echo ===== named arguments: traffic at a time only =====
SELECT condition_id, condition_type, is_closed, start_time, end_time FROM get_traffic_conditions(p_at_time => '2026-11-14 09:00:00');
\echo ===== done =====
