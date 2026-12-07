CREATE TABLE IF NOT EXISTS publish_attempts (id bigserial PRIMARY KEY, job_id text NOT NULL, stage text NOT NULL, ok boolean NOT NULL, detail text, created_at timestamptz NOT NULL DEFAULT now());
