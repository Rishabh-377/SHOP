BEGIN;
ALTER TABLE users ADD COLUMN staff_role TEXT;
ALTER TABLE users ADD COLUMN staff_version INTEGER NOT NULL DEFAULT 0 CHECK (staff_version >= 0);
ALTER TABLE users ADD COLUMN staff_disabled_at TIMESTAMP(3);
ALTER TABLE users ADD COLUMN staff_must_change_password BOOLEAN NOT NULL DEFAULT false;

UPDATE users SET staff_role = 'OWNER' WHERE role = 'ADMIN';
COMMIT;
