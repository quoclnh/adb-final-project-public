-- 011-drop-synthetic-confirmation.sql
-- The tick "these are synthetic files" was removed from the online consultation form.
-- Migration 009 was edited to drop the column, but databases built before that still have it
-- (NOT NULL with a CHECK), so the column is dropped here too.
ALTER TABLE public.appointment_request_identity
    DROP COLUMN IF EXISTS synthetic_files_confirmed;
