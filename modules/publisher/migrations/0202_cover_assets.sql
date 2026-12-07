CREATE TABLE IF NOT EXISTS cover_assets (
  id text PRIMARY KEY,
  pack_id text NOT NULL,
  file_name text NOT NULL,
  width integer NOT NULL,
  height integer NOT NULL,
  bytes integer NOT NULL,
  source text NOT NULL DEFAULT 'manual',
  created_at timestamptz NOT NULL DEFAULT now()
);
