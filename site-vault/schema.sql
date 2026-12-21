-- 站点密码库 D1 数据表
-- 执行：npx wrangler d1 execute site-vault --remote --file schema.sql

CREATE TABLE IF NOT EXISTS users (
  name         TEXT PRIMARY KEY,
  pw_hash      TEXT NOT NULL,
  admin        INTEGER NOT NULL DEFAULT 0,
  off          INTEGER NOT NULL DEFAULT 0,
  must         INTEGER NOT NULL DEFAULT 1,   -- 1 = 下次登录必须改密码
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
  pw_enc     TEXT NOT NULL,                  -- AES-GCM 加密后的密码
  account    TEXT,                           -- 可选：覆盖自动推算的账号
  url        TEXT,                           -- 可选：覆盖自动推算的网址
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
  target  TEXT,            -- 账号管理动作的对象
  old_enc TEXT,            -- 加密保存，只有管理员能解开查看
  new_enc TEXT
);
CREATE INDEX IF NOT EXISTS logs_site ON logs(site, id);

CREATE TABLE IF NOT EXISTS login_attempts (
  ip       TEXT PRIMARY KEY,
  n        INTEGER NOT NULL,
  reset_at INTEGER NOT NULL
);
