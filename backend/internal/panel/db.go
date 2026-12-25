package panel

import "database/sql"

const schema = `
CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  username text NOT NULL UNIQUE,
  email text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  role text NOT NULL CHECK (role IN ('admin','operator','user')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS nodes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  location text NOT NULL DEFAULT '',
  host text NOT NULL DEFAULT '',
  url text NOT NULL DEFAULT '',
  secret text NOT NULL DEFAULT '',
  fingerprint text NOT NULL DEFAULT '',
  is_local boolean NOT NULL DEFAULT false,
  maintenance boolean NOT NULL DEFAULT false,
  last_seen timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS nodes_one_local ON nodes (is_local) WHERE is_local;
CREATE TABLE IF NOT EXISTS node_tokens (
  token_hash text PRIMARY KEY,
  node_id uuid NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  used boolean NOT NULL DEFAULT false
);
CREATE TABLE IF NOT EXISTS servers (
  id text PRIMARY KEY,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  node_id uuid NOT NULL REFERENCES nodes(id),
  software text NOT NULL,
  version text NOT NULL,
  java text NOT NULL,
  port integer NOT NULL,
  ram_mb integer NOT NULL,
  cpu_limit integer NOT NULL,
  disk_mb integer NOT NULL,
  max_players integer NOT NULL DEFAULT 20,
  auto_restart boolean NOT NULL DEFAULT true,
  start_on_boot boolean NOT NULL DEFAULT true,
  env jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (node_id, port)
);
CREATE TABLE IF NOT EXISTS server_users (
  server_id text NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  permissions jsonb NOT NULL DEFAULT '[]',
  PRIMARY KEY (server_id, user_id)
);
CREATE TABLE IF NOT EXISTS schedules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  server_id text NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  name text NOT NULL,
  action text NOT NULL,
  payload text NOT NULL DEFAULT '',
  cron text NOT NULL,
  keep integer NOT NULL DEFAULT 0,
  enabled boolean NOT NULL DEFAULT true,
  last_run timestamptz
);
CREATE TABLE IF NOT EXISTS audit (
  id bigserial PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT now(),
  username text NOT NULL,
  action text NOT NULL,
  target text NOT NULL DEFAULT '',
  detail text NOT NULL DEFAULT '',
  ip text NOT NULL DEFAULT ''
);
`

// Migrate creates the schema. Every statement is idempotent, so it is safe on each start.
func Migrate(db *sql.DB) error {
	_, err := db.Exec(schema)
	return err
}
