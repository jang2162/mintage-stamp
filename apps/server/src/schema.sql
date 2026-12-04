CREATE TABLE projects (
  slug TEXT PRIMARY KEY,
  created_at TEXT NOT NULL
);

-- 원본의 판. 올릴 때마다 (slot, locale) 의 다음 판으로 쌓이고, size 는 그 바이트 수다.
CREATE TABLE sources (
  project TEXT NOT NULL REFERENCES projects(slug),
  slot TEXT NOT NULL,
  locale TEXT NOT NULL,
  version INTEGER NOT NULL,
  hash TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (project, slot, locale, version)
);

-- 프로젝트 템플릿(project/<name>)의 판. 최신 판이 현재 템플릿이고, 저장·되돌리기마다 새 판이 붙는다.
-- 템플릿을 지우면 그 이름의 판을 모두 지운다 — 같은 이름으로 다시 만들면 판 1부터다. token_id 는 project_configs 와 같다.
CREATE TABLE template_versions (
  project TEXT NOT NULL REFERENCES projects(slug),
  name TEXT NOT NULL,
  version INTEGER NOT NULL,
  hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  token_id TEXT,
  PRIMARY KEY (project, name, version)
);

-- 프로젝트 자산: 템플릿의 이미지 레이어가 asset(sha256)으로 가리키는 그림. 지우지 않는다(템플릿 판 이력이 가리킬 수 있다).
CREATE TABLE assets (
  project TEXT NOT NULL REFERENCES projects(slug),
  hash TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (project, hash)
);

CREATE TABLE fonts (
  name TEXT NOT NULL,
  weight INTEGER NOT NULL,
  style TEXT NOT NULL,
  hash TEXT NOT NULL,
  PRIMARY KEY (name, weight, style)
);

-- 프로젝트 설정의 판. 최신 판이 현재 설정이고, 저장·되돌리기마다 새 판이 붙는다(이력은 지우지 않는다).
-- token_id 는 저장한 토큰. 관리자 토큰은 tokens 에 없으므로 NULL 이다.
CREATE TABLE project_configs (
  project TEXT NOT NULL REFERENCES projects(slug),
  version INTEGER NOT NULL,
  json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  token_id TEXT,
  PRIMARY KEY (project, version)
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

-- project 가 NULL 이면 모든 프로젝트 토큰이다. last_used_at 은 인증을 통과할 때 분 단위로 갱신한다.
CREATE TABLE tokens (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  scope TEXT NOT NULL CHECK (scope IN ('read', 'push', 'admin')),
  project TEXT REFERENCES projects(slug),
  hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  revoked_at TEXT,
  last_used_at TEXT
);

-- 사용자 프리셋(custom/<name>). 모든 프로젝트가 함께 쓰는 전역 자원이고, 판 번호만 두며 이력은 남기지 않는다.
-- json 은 parsePresetDef 를 지난 PresetDef 다.
CREATE TABLE custom_presets (
  name TEXT PRIMARY KEY,
  version INTEGER NOT NULL,
  json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- 웹 로그인 세션. 쿠키에는 무작위 세션 id 만 담고 여기에는 그 sha256 만 둔다. 만료된 행은 조회 때 지운다.
CREATE TABLE sessions (
  id_hash TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

-- 서버 상태 값. admin_token_hash 는 시작할 때 관리 토큰이 바뀌었는지 보는 데 쓴다.
CREATE TABLE meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
