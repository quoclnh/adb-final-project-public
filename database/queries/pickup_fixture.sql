-- Read-only checks. The team already seeded these records.
SELECT cw_flow1_check() AS protected_reason;
SELECT appointment_id,patient_id,doctor_id,patrol_car_id,scheduled_start,scheduled_end,status FROM appointment WHERE appointment_id=9001;
SELECT route_id,patient_id,patrol_car_id,distance,travel_time FROM route WHERE route_id=7001;
SELECT available_day,start_hour,end_hour,availability_type FROM doctor_availability WHERE doctor_id=1 AND available_day='2027-01-12';
SELECT area_id,start_hour,end_hour FROM covers WHERE patrol_car_id=1 AND operation_day='2027-01-12';
SELECT crew_member_id,is_available FROM crew_member WHERE patrol_car_id=1;
