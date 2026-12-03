CREATE TABLE projects (
  slug TEXT PRIMARY KEY,
  created_at TEXT NOT NULL
);

CREATE TABLE sources (
  project TEXT NOT NULL REFERENCES projects(slug),
  slot TEXT NOT NULL,
  locale TEXT NOT NULL,
  version INTEGER NOT NULL,
  hash TEXT NOT NULL,
  content_type TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (project, slot, locale, version)
);

CREATE TABLE templates (
  project TEXT NOT NULL REFERENCES projects(slug),
  name TEXT NOT NULL,
  hash TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (project, name)
);

CREATE TABLE fonts (
  name TEXT NOT NULL,
  weight INTEGER NOT NULL,
  style TEXT NOT NULL,
  hash TEXT NOT NULL,
  PRIMARY KEY (name, weight, style)
);

CREATE TABLE manifests (
  project TEXT PRIMARY KEY REFERENCES projects(slug),
  json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE outputs (
  project TEXT NOT NULL REFERENCES projects(slug),
  id TEXT NOT NULL,
  key_json TEXT NOT NULL,
  status TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  files_json TEXT NOT NULL,
  files_fingerprint TEXT,
  notes_json TEXT NOT NULL,
  error TEXT,
  expanded_json TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (project, id)
);

CREATE TABLE jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project TEXT NOT NULL,
  output_id TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'done', 'failed', 'superseded')),
  error TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  started_at TEXT,
  finished_at TEXT
);
CREATE INDEX jobs_status_id ON jobs (status, id);

CREATE TABLE tokens (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  scope TEXT NOT NULL CHECK (scope IN ('read', 'push', 'admin')),
  hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  revoked_at TEXT
);
