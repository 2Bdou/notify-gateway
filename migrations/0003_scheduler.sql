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
