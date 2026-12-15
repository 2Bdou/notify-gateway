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

ALTER TABLE projects ADD COLUMN team_id TEXT DEFAULT 'team_default';
ALTER TABLE projects ADD COLUMN scopes TEXT DEFAULT '["notify:send"]';
ALTER TABLE tasks ADD COLUMN team_id TEXT DEFAULT 'team_default';
ALTER TABLE webhook_endpoints ADD COLUMN team_id TEXT DEFAULT 'team_default';
ALTER TABLE dead_letters ADD COLUMN team_id TEXT DEFAULT 'team_default';
ALTER TABLE scheduled_tasks ADD COLUMN team_id TEXT DEFAULT 'team_default';
ALTER TABLE notification_batches ADD COLUMN team_id TEXT DEFAULT 'team_default';

INSERT OR IGNORE INTO teams (id, name, slug, owner_email, deleted)
VALUES ('team_default', '默认团队', 'default', '', 0);

INSERT OR IGNORE INTO team_members (id, team_id, email, role)
SELECT 'mem_default_' || id, 'team_default', email, 'owner' FROM admins;

UPDATE projects SET team_id = 'team_default' WHERE team_id IS NULL OR team_id = '';
UPDATE projects SET scopes = '["notify:send"]' WHERE scopes IS NULL OR scopes = '';
UPDATE tasks SET team_id = 'team_default' WHERE team_id IS NULL OR team_id = '';
UPDATE webhook_endpoints SET team_id = 'team_default' WHERE team_id IS NULL OR team_id = '';
UPDATE dead_letters SET team_id = 'team_default' WHERE team_id IS NULL OR team_id = '';
UPDATE scheduled_tasks SET team_id = 'team_default' WHERE team_id IS NULL OR team_id = '';
UPDATE notification_batches SET team_id = 'team_default' WHERE team_id IS NULL OR team_id = '';

CREATE INDEX IF NOT EXISTS idx_team_members_email ON team_members(email, team_id);
CREATE INDEX IF NOT EXISTS idx_team_invite_code ON team_invite(code);
CREATE INDEX IF NOT EXISTS idx_audit_logs_team ON audit_logs(team_id, created_at);
CREATE INDEX IF NOT EXISTS idx_projects_team ON projects(team_id, deleted);
CREATE INDEX IF NOT EXISTS idx_tasks_team ON tasks(team_id, created_at);
CREATE INDEX IF NOT EXISTS idx_webhook_endpoints_team ON webhook_endpoints(team_id);
