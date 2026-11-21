export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS admins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  api_key TEXT NOT NULL,
  api_key_hash TEXT NOT NULL,
  channels TEXT DEFAULT '["email","telegram"]',
  team_id TEXT DEFAULT 'team_default',
  scopes TEXT DEFAULT '["notify:send"]',
  template TEXT DEFAULT '{}',
  enabled INTEGER DEFAULT 1,
  deleted INTEGER DEFAULT 0,
  deleted_at DATETIME,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id TEXT NOT NULL,
  team_id TEXT DEFAULT 'team_default',
  source TEXT,
  title TEXT,
  content TEXT,
  level TEXT DEFAULT 'success',
  data TEXT,
  email_status TEXT,
  telegram_status TEXT,
  email_message_id TEXT,
  telegram_message_id TEXT,
  send_status TEXT DEFAULT 'pending',
  error TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_tasks_project ON tasks(project_id);
CREATE INDEX IF NOT EXISTS idx_tasks_send_status ON tasks(send_status);
CREATE INDEX IF NOT EXISTS idx_tasks_created ON tasks(created_at);

CREATE TABLE IF NOT EXISTS delivery_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id INTEGER NOT NULL,
  channel TEXT NOT NULL,
  attempt INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL,
  error TEXT,
  latency_ms INTEGER DEFAULT 0,
  next_run_at DATETIME,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS dead_letters (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id INTEGER,
  project_id TEXT NOT NULL,
  team_id TEXT DEFAULT 'team_default',
  channel TEXT NOT NULL,
  payload TEXT,
  attempt INTEGER NOT NULL DEFAULT 1,
  reason TEXT NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  retried_at DATETIME
);

CREATE TABLE IF NOT EXISTS scheduled_tasks (
  id TEXT PRIMARY KEY,
  task_id INTEGER NOT NULL,
  project_id TEXT NOT NULL,
  team_id TEXT DEFAULT 'team_default',
  run_at DATETIME NOT NULL,
  status TEXT NOT NULL DEFAULT 'scheduled',
  attempts INTEGER NOT NULL DEFAULT 0,
  locked_at DATETIME,
  completed_at DATETIME,
  last_error TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS notification_batches (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  team_id TEXT DEFAULT 'team_default',
  minute DATETIME NOT NULL,
  payload TEXT NOT NULL,
  run_at DATETIME NOT NULL,
  status TEXT NOT NULL DEFAULT 'scheduled',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_delivery_attempts_task ON delivery_attempts(task_id);
CREATE INDEX IF NOT EXISTS idx_dead_letters_task ON dead_letters(task_id);
CREATE INDEX IF NOT EXISTS idx_dead_letters_project ON dead_letters(project_id);
CREATE INDEX IF NOT EXISTS idx_scheduled_tasks_due ON scheduled_tasks(status, run_at);
CREATE INDEX IF NOT EXISTS idx_notification_batches_due ON notification_batches(status, run_at);

CREATE TABLE IF NOT EXISTS webhook_endpoints (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  team_id TEXT DEFAULT 'team_default',
  provider TEXT NOT NULL,
  name TEXT NOT NULL,
  secret TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  header_map TEXT NOT NULL DEFAULT '{}',
  body_map TEXT NOT NULL DEFAULT '{}',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_webhook_endpoints_project ON webhook_endpoints(project_id);
CREATE INDEX IF NOT EXISTS idx_webhook_endpoints_provider ON webhook_endpoints(provider, enabled);

CREATE TABLE IF NOT EXISTS teams (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  owner_email TEXT NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS team_members (
  id TEXT PRIMARY KEY,
  team_id TEXT NOT NULL,
  email TEXT NOT NULL,
  role TEXT NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(team_id, email)
);

CREATE TABLE IF NOT EXISTS team_invite (
  id TEXT PRIMARY KEY,
  team_id TEXT NOT NULL,
  code TEXT UNIQUE NOT NULL,
  role TEXT NOT NULL,
  created_by TEXT NOT NULL,
  expires_at DATETIME NOT NULL,
  revoked_at DATETIME,
  used_at DATETIME,
  used_by TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  team_id TEXT NOT NULL,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT,
  detail TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_team_members_email ON team_members(email, team_id);
CREATE INDEX IF NOT EXISTS idx_team_invite_code ON team_invite(code);
CREATE INDEX IF NOT EXISTS idx_audit_logs_team ON audit_logs(team_id, created_at);
CREATE INDEX IF NOT EXISTS idx_projects_team ON projects(team_id, deleted);
CREATE INDEX IF NOT EXISTS idx_tasks_team ON tasks(team_id, created_at);
CREATE INDEX IF NOT EXISTS idx_webhook_endpoints_team ON webhook_endpoints(team_id);

CREATE TABLE IF NOT EXISTS metric_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  team_id TEXT NOT NULL,
  name TEXT NOT NULL,
  value REAL NOT NULL,
  labels TEXT NOT NULL DEFAULT '{}',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_metric_events_team_name ON metric_events(team_id, name, created_at);
`;

export async function ensureSchema(db: D1Database): Promise<void> {
  const statements = SCHEMA_SQL.split(";")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => db.prepare(s));
  await db.batch(statements);
}
