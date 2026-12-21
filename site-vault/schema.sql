-- 站點密碼庫 D1 資料表
-- 套用：npx wrangler d1 execute site-vault --remote --file schema.sql

CREATE TABLE IF NOT EXISTS users (
  name         TEXT PRIMARY KEY,
  pw_hash      TEXT NOT NULL,
  admin        INTEGER NOT NULL DEFAULT 0,
  off          INTEGER NOT NULL DEFAULT 0,
  must         INTEGER NOT NULL DEFAULT 1,   -- 1 = 下次登入必須改密碼
  failed       INTEGER NOT NULL DEFAULT 0,
  locked_until INTEGER NOT NULL DEFAULT 0,
  created_at   INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_name ON sessions(name);

CREATE TABLE IF NOT EXISTS sites (
  site       TEXT PRIMARY KEY,
  pw_enc     TEXT NOT NULL,                  -- AES-GCM 加密後的密碼
  account    TEXT,                           -- 選填：覆寫自動推算的帳號
  url        TEXT,                           -- 選填：覆寫自動推算的網址
  note       TEXT,
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS logs (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  at      INTEGER NOT NULL,
  who     TEXT NOT NULL,
  action  TEXT NOT NULL,   -- create / update / delete / view / user_add / user_reset / user_toggle / user_role
  site    TEXT,
  target  TEXT,            -- 帳號管理動作的對象
  old_enc TEXT,            -- 加密保存，只有管理員能解開查看
  new_enc TEXT
);
CREATE INDEX IF NOT EXISTS logs_site ON logs(site, id);

CREATE TABLE IF NOT EXISTS login_attempts (
  ip       TEXT PRIMARY KEY,
  n        INTEGER NOT NULL,
  reset_at INTEGER NOT NULL
);
