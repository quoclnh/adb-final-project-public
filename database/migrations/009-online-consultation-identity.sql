-- 009-online-consultation-identity.sql
-- An online consultation request now carries an identity check and a telemedicine consent.
-- The patient chooses the identity document type (NHI card, national identity card or ARC),
-- uploads a document image and a face image, and may add a symptom picture and a symptom video.
-- The files are kept in OCI Object Storage. These tables keep where each file is and its hash.
-- Only synthetic files are allowed in this course project.

CREATE TABLE IF NOT EXISTS public.appointment_request_identity (
    appointment_id            INTEGER PRIMARY KEY
                              REFERENCES public.appointment(appointment_id) ON DELETE CASCADE,
    document_type             VARCHAR(20) NOT NULL
                              CHECK (document_type IN ('NHI', 'Identity Card', 'ARC')),
    synthetic_files_confirmed BOOLEAN NOT NULL CHECK (synthetic_files_confirmed),
    consent_version           VARCHAR(40) NOT NULL,
    consent_accepted_at       TIMESTAMP NOT NULL
);

CREATE TABLE IF NOT EXISTS public.appointment_request_file (
    appointment_id INTEGER NOT NULL
                   REFERENCES public.appointment(appointment_id) ON DELETE CASCADE,
    file_no        SMALLINT NOT NULL CHECK (file_no > 0),
    file_kind      VARCHAR(30) NOT NULL
                   CHECK (file_kind IN ('symptom_picture', 'symptom_video', 'identity_document', 'face_image')),
    file_path      VARCHAR(500) NOT NULL,
    content_type   VARCHAR(100) NOT NULL,
    file_size      BIGINT NOT NULL CHECK (file_size > 0),
    file_hash      CHAR(64) NOT NULL,
    uploaded_at    TIMESTAMP NOT NULL,
    PRIMARY KEY (appointment_id, file_no),
    UNIQUE (appointment_id, file_kind)
);
