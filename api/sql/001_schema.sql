CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Departments
CREATE TABLE IF NOT EXISTS departments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(32) UNIQUE NOT NULL,
  name_ar VARCHAR(120) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Users (Officers, Admins, Auditors)
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  badge_number VARCHAR(40) UNIQUE NOT NULL,
  full_name VARCHAR(120) NOT NULL,
  role VARCHAR(20) NOT NULL CHECK (role IN ('OFFICER', 'ADMIN', 'AUDITOR')),
  department_id UUID NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
  password_hash TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_users_canonical_badge CHECK (badge_number = UPPER(BTRIM(badge_number)) AND LENGTH(badge_number) > 0)
);

-- 3. Stateful Sessions
CREATE TABLE IF NOT EXISTS sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash CHAR(64) UNIQUE NOT NULL,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_agent TEXT,
  ip_address VARCHAR(64),
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_sessions_expires_after_created CHECK (expires_at > created_at)
);

CREATE INDEX IF NOT EXISTS idx_sessions_active_user
  ON sessions (user_id)
  WHERE revoked_at IS NULL;

-- 4. Tariff Catalog
CREATE TABLE IF NOT EXISTS tariff_catalog (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(40) UNIQUE NOT NULL,
  title_ar VARCHAR(160) NOT NULL,
  plate_scope VARCHAR(32) NOT NULL CHECK (plate_scope IN ('ALL', 'PRIVATE_WHITE', 'COMMERCIAL_GREEN')),
  settlement_mode VARCHAR(32) NOT NULL CHECK (settlement_mode IN ('INSTANT_SETTLEMENT', 'COURT_OR_IMPOUND')),
  amount_sdg BIGINT,
  version INT NOT NULL DEFAULT 1 CHECK (version >= 1),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  updated_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_tariff_amount_matches_mode CHECK (
    (settlement_mode = 'INSTANT_SETTLEMENT' AND amount_sdg IS NOT NULL AND amount_sdg > 0)
    OR
    (settlement_mode = 'COURT_OR_IMPOUND' AND amount_sdg IS NULL)
  )
);

-- 5. Violations
CREATE TABLE IF NOT EXISTS violations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_code VARCHAR(32) UNIQUE NOT NULL,
  client_request_id UUID UNIQUE,
  department_id UUID NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
  officer_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  tariff_id UUID NOT NULL REFERENCES tariff_catalog(id) ON DELETE RESTRICT,
  tariff_version_snapshot INT NOT NULL CHECK (tariff_version_snapshot >= 1),
  settlement_mode_snapshot VARCHAR(32) NOT NULL CHECK (settlement_mode_snapshot IN ('INSTANT_SETTLEMENT', 'COURT_OR_IMPOUND')),
  amount_snapshot_sdg BIGINT,
  driver_name VARCHAR(120) NOT NULL,
  plate_number VARCHAR(40) NOT NULL,
  plate_type VARCHAR(32) NOT NULL CHECK (plate_type IN ('PRIVATE_WHITE', 'COMMERCIAL_GREEN')),
  status VARCHAR(32) NOT NULL CHECK (status IN ('UNPAID', 'PAYMENT_PENDING', 'PAID', 'REFERRED_TO_COURT')),
  amendment_count INT NOT NULL DEFAULT 0 CHECK (amendment_count >= 0),
  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_violation_mode_and_status CHECK (
    (
      settlement_mode_snapshot = 'INSTANT_SETTLEMENT'
      AND amount_snapshot_sdg IS NOT NULL
      AND amount_snapshot_sdg > 0
      AND status IN ('UNPAID', 'PAYMENT_PENDING', 'PAID')
    )
    OR
    (
      settlement_mode_snapshot = 'COURT_OR_IMPOUND'
      AND amount_snapshot_sdg IS NULL
      AND status = 'REFERRED_TO_COURT'
    )
  )
);

CREATE INDEX IF NOT EXISTS idx_violations_lookup
  ON violations (reference_code, plate_number);

CREATE INDEX IF NOT EXISTS idx_violations_plate_recent
  ON violations (plate_number, tariff_id, issued_at DESC);

CREATE INDEX IF NOT EXISTS idx_violations_officer_issued
  ON violations (officer_id, issued_at DESC);

CREATE INDEX IF NOT EXISTS idx_violations_dept_status
  ON violations (department_id, status);

-- 6. Violation Amendments
CREATE TABLE IF NOT EXISTS violation_amendments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  violation_id UUID NOT NULL REFERENCES violations(id) ON DELETE RESTRICT,
  amended_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  old_plate_number VARCHAR(40) NOT NULL,
  new_plate_number VARCHAR(40) NOT NULL,
  reason VARCHAR(255) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_amendment_plate_changed CHECK (old_plate_number <> new_plate_number)
);

CREATE INDEX IF NOT EXISTS idx_violation_amendments_violation_created
  ON violation_amendments (violation_id, created_at DESC);

-- 7. Payments
CREATE TABLE IF NOT EXISTS payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  violation_id UUID NOT NULL REFERENCES violations(id) ON DELETE RESTRICT,
  idempotency_key VARCHAR(100) UNIQUE NOT NULL,
  amount_sdg BIGINT NOT NULL CHECK (amount_sdg > 0),
  provider_channel VARCHAR(32) NOT NULL DEFAULT 'BANKAK_SIM',
  provider_tx_ref VARCHAR(80) UNIQUE,
  status VARCHAR(20) NOT NULL CHECK (status IN ('INITIATED', 'SUCCEEDED', 'FAILED')),
  failure_reason VARCHAR(160),
  initiated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_payments_one_success_per_violation
  ON payments (violation_id)
  WHERE status = 'SUCCEEDED';

CREATE INDEX IF NOT EXISTS idx_payments_violation_initiated
  ON payments (violation_id, initiated_at DESC);

-- 8. Signed Receipts
CREATE TABLE IF NOT EXISTS receipts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt_code VARCHAR(32) UNIQUE NOT NULL,
  violation_id UUID UNIQUE NOT NULL REFERENCES violations(id) ON DELETE RESTRICT,
  payment_id UUID UNIQUE NOT NULL REFERENCES payments(id) ON DELETE RESTRICT,
  amount_sdg BIGINT NOT NULL CHECK (amount_sdg > 0),
  paid_at TIMESTAMPTZ NOT NULL,
  valid_until TIMESTAMPTZ NOT NULL,
  signature_hmac CHAR(64) NOT NULL,
  signature_version SMALLINT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_receipt_valid_until CHECK (valid_until > paid_at)
);

-- 9. Disputes
CREATE TABLE IF NOT EXISTS disputes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tracking_code VARCHAR(32) UNIQUE NOT NULL,
  violation_id UUID NOT NULL REFERENCES violations(id) ON DELETE RESTRICT,
  reason TEXT NOT NULL,
  citizen_phone VARCHAR(32),
  status VARCHAR(20) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'UNDER_REVIEW', 'APPROVED', 'REJECTED')),
  admin_response TEXT,
  reviewed_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_dispute_resolution_fields CHECK (
    (status IN ('OPEN', 'UNDER_REVIEW') AND reviewed_by IS NULL AND reviewed_at IS NULL)
    OR
    (status IN ('APPROVED', 'REJECTED') AND admin_response IS NOT NULL AND BTRIM(admin_response) <> '' AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_disputes_one_active_per_violation
  ON disputes (violation_id)
  WHERE status IN ('OPEN', 'UNDER_REVIEW');

-- 10. Append-Only Hash-Chained Audit Log
CREATE TABLE IF NOT EXISTS audit_events (
  seq BIGSERIAL PRIMARY KEY,
  event_type VARCHAR(48) NOT NULL,
  actor_type VARCHAR(20) NOT NULL CHECK (actor_type IN ('OFFICER', 'CITIZEN', 'ADMIN', 'SYSTEM')),
  actor_id UUID,
  entity_type VARCHAR(32) NOT NULL,
  entity_id UUID NOT NULL,
  payload JSONB NOT NULL,
  prev_hash CHAR(64) NOT NULL,
  current_hash CHAR(64) UNIQUE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_events_entity
  ON audit_events (entity_type, entity_id, seq DESC);

CREATE OR REPLACE FUNCTION prevent_audit_events_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Audit log is append-only and immutable';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_events_immutable ON audit_events;
CREATE TRIGGER trg_audit_events_immutable
  BEFORE UPDATE OR DELETE ON audit_events
  FOR EACH ROW
  EXECUTE FUNCTION prevent_audit_events_mutation();
