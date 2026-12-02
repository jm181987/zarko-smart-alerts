CREATE TABLE IF NOT EXISTS sla_settings(company_id text PRIMARY KEY REFERENCES companies(id),rules jsonb NOT NULL);
CREATE TABLE IF NOT EXISTS operation_audit(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,company_id text NOT NULL REFERENCES companies(id),user_id bigint REFERENCES users(id),action text NOT NULL,details jsonb NOT NULL DEFAULT '{}',created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS operation_audit_company_time ON operation_audit(company_id,created_at DESC);
