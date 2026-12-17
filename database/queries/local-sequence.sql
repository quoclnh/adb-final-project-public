-- Explicit seed IDs do not update SERIAL counters.
SELECT setval(pg_get_serial_sequence('appointment','appointment_id'),
       coalesce(max(appointment_id),1),count(*)>0) FROM appointment;
