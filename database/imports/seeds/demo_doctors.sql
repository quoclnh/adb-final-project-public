BEGIN;

INSERT INTO doctor (doctor_id, full_name, license_number, contact_phone, contact_email, specialty, is_available, clinic_id)
VALUES
    (1, 'Pan Rongli', 'MD743241', '0233741952', 'rongli.pan.md1@example.com', 'Internal Medicine', TRUE, 1),
    (2, 'Chiu Meiyou', 'MD455132', '0239359937', 'meiyou.chiu.md2@example.com', 'Geriatric Medicine', TRUE, 1),
    (3, 'Kuo Haochen', 'MD952333', '0223711373', 'haochen.kuo.md3@example.com', 'Internal Medicine', TRUE, 1),
    (4, 'Wu Youjia', 'MD289534', '0253166531', 'youjia.wu.md4@example.com', 'Internal Medicine', TRUE, 1),
    (5, 'Huang Enjia', 'MD538565', '0237828027', 'enjia.huang.md5@example.com', 'Nephrology', TRUE, 1);

-- Synchronize the SERIAL sequence with the explicitly inserted IDs.
SELECT setval(
               pg_get_serial_sequence('doctor', 'doctor_id'),
               (SELECT MAX(doctor_id) FROM doctor)
       );

COMMIT;