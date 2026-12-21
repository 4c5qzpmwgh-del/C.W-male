import { deriveSite, normalizeSite } from './config.js';

const SESSION_TTL = 12 * 3600 * 1000;      // 登录有效 12 小时
const USER_MAX_FAILS = 5;                   // 同一账号连续错 5 次
const USER_LOCK_MS = 15 * 60 * 1000;        // 锁 15 分钟
const IP_MAX_TRIES = 30;                    // 同一 IP 15 分钟内最多 30 次登录尝试
const IP_WINDOW_MS = 15 * 60 * 1000;
const PBKDF2_ITER = 100000;                 // Workers 上限
const MIN_PW = 10;
const COOKIE = 'sv_session';

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const fail = (status, message) => { throw new HttpError(status, message); };

const SEC_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
};
const json = (body, status = 200, extra = {}) =>
  new Response(JSON.stringify(body), { status, headers: { ...SEC_HEADERS, ...extra } });

// ---------------------------------------------------------------- 编码 / 哈希 / 加密
const enc = new TextEncoder();
const dec = new TextDecoder();
const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

async function sha256(text) {
  return b64(await crypto.subtle.digest('SHA-256', enc.encode(text)));
}

function safeEqual(a, b) {
  const x = enc.encode(a), y = enc.encode(b);
  if (x.length !== y.length) return false;
  return crypto.subtle.timingSafeEqual
    ? crypto.subtle.timingSafeEqual(x, y)
    : x.every((v, i) => v === y[i]);
}

async function pbkdf2(pw, salt, iter) {
  const key = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits']);
  return b64(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, key, 256));
}
async function hashPassword(pw) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$${PBKDF2_ITER}$${b64(salt)}$${await pbkdf2(pw, salt, PBKDF2_ITER)}`;
}
const DUMMY_HASH = `pbkdf2$${PBKDF2_ITER}$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=`;
async function verifyPassword(pw, stored) {
  const [, iter, salt, hash] = stored.split('$');
  return safeEqual(await pbkdf2(pw, unb64(salt), Number(iter)), hash);
}

let keyCache;
async function vaultKey(env) {
  if (keyCache) return keyCache;
  if (!env.VAULT_KEY) fail(500, '服务器尚未设置 VAULT_KEY');
  const raw = unb64(env.VAULT_KEY);
  if (raw.length !== 32) fail(500, 'VAULT_KEY 必须是 32 bytes 的 base64');
  keyCache = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
  return keyCache;
}
async function seal(env, text) {
  if (text == null) return null;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await vaultKey(env), enc.encode(text));
  return `v1:${b64(iv)}:${b64(ct)}`;
}
async function open(env, sealed) {
  if (sealed == null) return null;
  const [, iv, ct] = sealed.split(':');
  return dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, await vaultKey(env), unb64(ct)));
}

// 临时密码：去掉 0/O/1/l/I 等容易看错的字
function tempPassword(len = 12) {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const out = [];
  const buf = crypto.getRandomValues(new Uint32Array(len));
  for (const v of buf) out.push(abc[v % abc.length]);
  return out.join('');
}

const userName = raw => {
  const s = String(raw ?? '').trim().toLowerCase();
  return /^[a-z0-9._-]{2,32}$/.test(s) ? s : null;
};

// ---------------------------------------------------------------- Session
function readCookie(req) {
  const m = (req.headers.get('cookie') || '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`));
  return m ? m[1] : null;
}
const cookieHeader = (token, maxAgeSec) =>
  `${COOKIE}=${token}; Path=/api; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAgeSec}`;

async function newSession(env, name) {
  const token = b64(crypto.getRandomValues(new Uint8Array(32))).replace(/[+/=]/g, c => ({ '+': '-', '/': '_', '=': '' })[c]);
  await env.DB.prepare('INSERT INTO sessions (token_hash, name, expires_at) VALUES (?, ?, ?)')
    .bind(await sha256(token), name, Date.now() + SESSION_TTL).run();
  return cookieHeader(token, SESSION_TTL / 1000);
}

async function currentUser(req, env) {
  const token = readCookie(req);
  if (!token) return null;
  const row = await env.DB.prepare(
    `SELECT u.name, u.admin, u.must, u.off, s.expires_at FROM sessions s
     JOIN users u ON u.name = s.name WHERE s.token_hash = ?`
  ).bind(await sha256(token)).first();
  if (!row || row.off || row.expires_at < Date.now()) return null;
  return { name: row.name, admin: !!row.admin, must: !!row.must };
}

// ---------------------------------------------------------------- 记录
async function log(env, who, action, fields = {}) {
  await env.DB.prepare(
    'INSERT INTO logs (at, who, action, site, target, old_enc, new_enc) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).bind(Date.now(), who, action, fields.site ?? null, fields.target ?? null,
    fields.old_enc ?? null, fields.new_enc ?? null).run();
}

// ---------------------------------------------------------------- 路由
export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
    try {
      return await route(req, env, url, ctx);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status);
      console.error(e);
      return json({ error: '服务器错误，请稍后再试' }, 500);
    }
  },

  // 每天清掉过期的 session 与登录计数
  async scheduled(_event, env) {
    const now = Date.now();
    await env.DB.batch([
      env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now),
      env.DB.prepare('DELETE FROM login_attempts WHERE reset_at < ?').bind(now),
    ]);
  },
};

async function route(req, env, url, ctx) {
  const path = url.pathname.slice(5);
  const method = req.method;
  let body = {};

  if (method === 'POST') {
    // CSRF 防护：只收同源的 JSON 请求（搭配 SameSite=Strict cookie）
    const origin = req.headers.get('origin');
    if (origin && origin !== url.origin) fail(403, '来源不符');
    if (!(req.headers.get('content-type') || '').startsWith('application/json')) fail(415, '格式错误');
    body = await req.json().catch(() => fail(400, '格式错误'));
  } else if (method !== 'GET') {
    fail(405, '不支持的方法');
  }

  // ---------- 不需登录
  if (method === 'POST' && path === 'login') return login(req, env, body);
  if (method === 'POST' && path === 'setup') return setup(env, body);
  if (method === 'POST' && path === 'logout') {
    const token = readCookie(req);
    if (token) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(token)).run();
    return json({ ok: true }, 200, { 'set-cookie': cookieHeader('', 0) });
  }

  const me = await currentUser(req, env);
  if (!me) {
    const any = await env.DB.prepare('SELECT 1 FROM users LIMIT 1').first();
    return json({ error: '请先登录', setup: !any }, 401);
  }

  if (method === 'GET' && path === 'me') return json(me);
  if (method === 'POST' && path === 'password') return changePassword(req, env, me, body);
  if (me.must) fail(403, '请先设置自己的密码');

  // ---------- 站点
  if (method === 'GET' && path === 'sites') {
    const { results } = await env.DB.prepare(
      'SELECT site, updated_at, updated_by FROM sites ORDER BY site').all();
    return json({ sites: results });
  }
  if (method === 'GET' && path === 'site') return getSite(env, url.searchParams.get('s'));
  if (method === 'POST' && path === 'reveal') return reveal(env, me, body);
  if (method === 'POST' && path === 'save') return saveSite(env, me, body);
  if (method === 'GET' && path === 'logs') return listLogs(env, me, url.searchParams);

  // ---------- 管理员
  if (!me.admin) fail(403, '需要管理员权限');
  if (method === 'POST' && path === 'delete-site') return deleteSite(env, me, body);
  if (method === 'POST' && path === 'log-detail') return logDetail(env, body);
  if (method === 'GET' && path === 'users') {
    const { results } = await env.DB.prepare(
      'SELECT name, admin, off, must, created_at FROM users ORDER BY admin DESC, name').all();
    return json({ users: results.map(u => ({ ...u, admin: !!u.admin, off: !!u.off, must: !!u.must })) });
  }
  if (method === 'POST' && path === 'add') return addUser(env, me, body);
  if (method === 'POST' && path === 'reset') return resetUser(env, me, body);
  if (method === 'POST' && path === 'toggle') return toggleUser(env, me, body);
  if (method === 'POST' && path === 'role') return toggleRole(env, me, body);

  fail(404, '找不到这个功能');
}

// ---------------------------------------------------------------- 账号
async function setup(env, body) {
  if (!env.SETUP_TOKEN) fail(403, '服务器未开放初始化');
  if (!safeEqual(String(body.token ?? ''), env.SETUP_TOKEN)) fail(403, '初始化密钥错误');
  const name = userName(body.name);
  if (!name) fail(400, '账号只能用 2–32 个英文、数字或 . _ -');
  if (String(body.pw ?? '').length < MIN_PW) fail(400, `密码至少 ${MIN_PW} 个字`);
  const hash = await hashPassword(body.pw);
  // 只有在完全没有用户时才能创建第一个管理员
  const r = await env.DB.prepare(
    `INSERT INTO users (name, pw_hash, admin, must, created_at)
     SELECT ?, ?, 1, 0, ? WHERE NOT EXISTS (SELECT 1 FROM users)`
  ).bind(name, hash, Date.now()).run();
  if (!r.meta.changes) fail(409, '已经初始化过了');
  return json({ ok: true }, 200, { 'set-cookie': await newSession(env, name) });
}

async function login(req, env, body) {
  const now = Date.now();
  const ip = req.headers.get('cf-connecting-ip') || 'local';

  // IP 节流
  const att = await env.DB.prepare('SELECT n, reset_at FROM login_attempts WHERE ip = ?').bind(ip).first();
  if (att && att.reset_at > now && att.n >= IP_MAX_TRIES) fail(429, '尝试次数过多，请 15 分钟后再试');
  await env.DB.prepare(
    `INSERT INTO login_attempts (ip, n, reset_at) VALUES (?, 1, ?)
     ON CONFLICT(ip) DO UPDATE SET
       n = CASE WHEN reset_at < ? THEN 1 ELSE n + 1 END,
       reset_at = CASE WHEN reset_at < ? THEN excluded.reset_at ELSE reset_at END`
  ).bind(ip, now + IP_WINDOW_MS, now, now).run();

  const name = userName(body.name);
  const pw = String(body.pw ?? '');
  const user = name && await env.DB.prepare(
    'SELECT name, pw_hash, off, failed, locked_until FROM users WHERE name = ?').bind(name).first();

  if (user && user.locked_until > now) {
    const min = Math.ceil((user.locked_until - now) / 60000);
    fail(429, `密码错误次数过多，请 ${min} 分钟后再试`);
  }
  // 账号不存在时也做一次哈希，避免用响应时间猜账号
  const ok = await verifyPassword(pw, user ? user.pw_hash : DUMMY_HASH) && !!user;
  if (!ok) {
    if (user) {
      const failed = user.failed + 1;
      await env.DB.prepare('UPDATE users SET failed = ?, locked_until = ? WHERE name = ?')
        .bind(failed >= USER_MAX_FAILS ? 0 : failed, failed >= USER_MAX_FAILS ? now + USER_LOCK_MS : 0, name).run();
    }
    fail(401, '账号或密码错误');
  }
  if (user.off) fail(403, '此账号已停用，请联系管理员');
  await env.DB.prepare('UPDATE users SET failed = 0, locked_until = 0 WHERE name = ?').bind(name).run();
  return json({ ok: true }, 200, { 'set-cookie': await newSession(env, name) });
}

async function changePassword(req, env, me, body) {
  const pw = String(body.pw ?? '');
  if (pw.length < MIN_PW) fail(400, `新密码至少 ${MIN_PW} 个字`);
  if (pw === body.old) fail(400, '新密码不能和目前密码相同');
  const row = await env.DB.prepare('SELECT pw_hash FROM users WHERE name = ?').bind(me.name).first();
  if (!await verifyPassword(String(body.old ?? ''), row.pw_hash)) fail(400, '目前密码不正确');
  const token = readCookie(req);
  await env.DB.batch([
    env.DB.prepare('UPDATE users SET pw_hash = ?, must = 0 WHERE name = ?').bind(await hashPassword(pw), me.name),
    // 登出其他设备，只保留目前这个
    env.DB.prepare('DELETE FROM sessions WHERE name = ? AND token_hash != ?').bind(me.name, await sha256(token)),
  ]);
  return json({ ok: true });
}

async function targetUser(env, me, body) {
  const name = userName(body.name);
  if (!name) fail(400, '账号格式错误');
  if (name === me.name) fail(400, '不能对自己的账号做这个操作');
  const u = await env.DB.prepare('SELECT name, admin, off FROM users WHERE name = ?').bind(name).first();
  if (!u) fail(404, '找不到这个账号');
  return u;
}

async function addUser(env, me, body) {
  const name = userName(body.name);
  if (!name) fail(400, '账号只能用 2–32 个英文、数字或 . _ -');
  const temp = tempPassword();
  const r = await env.DB.prepare(
    'INSERT INTO users (name, pw_hash, must, created_at) VALUES (?, ?, 1, ?) ON CONFLICT(name) DO NOTHING'
  ).bind(name, await hashPassword(temp), Date.now()).run();
  if (!r.meta.changes) fail(409, '这个账号已经存在');
  await log(env, me.name, 'user_add', { target: name });
  return json({ temp });
}

async function resetUser(env, me, body) {
  const u = await targetUser(env, me, body);
  const temp = tempPassword();
  await env.DB.batch([
    env.DB.prepare('UPDATE users SET pw_hash = ?, must = 1, failed = 0, locked_until = 0 WHERE name = ?')
      .bind(await hashPassword(temp), u.name),
    env.DB.prepare('DELETE FROM sessions WHERE name = ?').bind(u.name),
  ]);
  await log(env, me.name, 'user_reset', { target: u.name });
  return json({ temp });
}

async function toggleUser(env, me, body) {
  const u = await targetUser(env, me, body);
  const off = u.off ? 0 : 1;
  const stmts = [env.DB.prepare('UPDATE users SET off = ? WHERE name = ?').bind(off, u.name)];
  if (off) stmts.push(env.DB.prepare('DELETE FROM sessions WHERE name = ?').bind(u.name));
  await env.DB.batch(stmts);
  await log(env, me.name, 'user_toggle', { target: u.name });
  return json({ off: !!off });
}

async function toggleRole(env, me, body) {
  const u = await targetUser(env, me, body);
  await env.DB.prepare('UPDATE users SET admin = ? WHERE name = ?').bind(u.admin ? 0 : 1, u.name).run();
  await log(env, me.name, 'user_role', { target: u.name });
  return json({ admin: !u.admin });
}

// ---------------------------------------------------------------- 站点
async function getSite(env, raw) {
  const site = normalizeSite(raw);
  if (!site) fail(400, '站点名称只能用英文、数字或 . _ -');
  const row = await env.DB.prepare(
    'SELECT account, url, note, updated_at, updated_by FROM sites WHERE site = ?').bind(site).first();
  const d = deriveSite(site);
  return json({
    site,
    exists: !!row,
    account: row?.account || d.account,
    url: row?.url || d.url,
    custom: { account: row?.account || '', url: row?.url || '' },
    note: row?.note || '',
    updated_at: row?.updated_at ?? null,
    updated_by: row?.updated_by ?? null,
  });
}

async function reveal(env, me, body) {
  const site = normalizeSite(body.site);
  if (!site) fail(400, '站点名称格式错误');
  const row = await env.DB.prepare('SELECT pw_enc FROM sites WHERE site = ?').bind(site).first();
  if (!row) fail(404, '这个站点尚未收录');
  await log(env, me.name, 'view', { site });
  return json({ pw: await open(env, row.pw_enc) });
}

const httpsUrl = s => {
  if (!s) return null;
  try { const u = new URL(s); return u.protocol === 'https:' ? u.href : fail(400, '网址必须是 https://'); }
  catch (e) { if (e instanceof HttpError) throw e; fail(400, '网址格式错误'); }
};

async function saveSite(env, me, body) {
  const site = normalizeSite(body.site);
  if (!site) fail(400, '站点名称只能用英文、数字或 . _ -');
  const pw = body.pw == null ? null : String(body.pw).replace(/\s/g, '');
  if (pw !== null && pw.length > 200) fail(400, '密码太长');
  const account = body.account == null ? undefined : String(body.account).trim().slice(0, 100) || null;
  const url = body.url == null ? undefined : httpsUrl(String(body.url).trim());
  const note = body.note == null ? undefined : String(body.note).trim().slice(0, 500) || null;

  const row = await env.DB.prepare('SELECT pw_enc, account, url, note FROM sites WHERE site = ?').bind(site).first();
  if (!row && !pw) fail(400, '新增站点时请填写密码');

  const oldPw = row ? await open(env, row.pw_enc) : null;
  const pwChanged = !!pw && pw !== oldPw;
  const newEnc = pwChanged ? await seal(env, pw) : row.pw_enc;
  const next = {
    account: account === undefined ? row?.account ?? null : account,
    url: url === undefined ? row?.url ?? null : url,
    note: note === undefined ? row?.note ?? null : note,
  };
  const infoChanged = row && (next.account !== row.account || next.url !== row.url || next.note !== row.note);
  if (row && !pwChanged && !infoChanged) return json({ ok: true, changed: false });

  await env.DB.prepare(
    `INSERT INTO sites (site, pw_enc, account, url, note, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(site) DO UPDATE SET pw_enc = excluded.pw_enc, account = excluded.account, url = excluded.url,
       note = excluded.note, updated_at = excluded.updated_at, updated_by = excluded.updated_by`
  ).bind(site, newEnc, next.account, next.url, next.note, Date.now(), me.name).run();

  await log(env, me.name, row ? (pwChanged ? 'update' : 'info') : 'create', {
    site,
    old_enc: pwChanged && row ? row.pw_enc : null,
    new_enc: pwChanged ? newEnc : null,
  });
  return json({ ok: true, changed: true });
}

async function deleteSite(env, me, body) {
  const site = normalizeSite(body.site);
  const row = site && await env.DB.prepare('SELECT pw_enc FROM sites WHERE site = ?').bind(site).first();
  if (!row) fail(404, '这个站点尚未收录');
  await env.DB.prepare('DELETE FROM sites WHERE site = ?').bind(site).run();
  await log(env, me.name, 'delete', { site, old_enc: row.pw_enc });
  return json({ ok: true });
}

// ---------------------------------------------------------------- 记录查询
const CHANGE_ACTIONS = ['create', 'update', 'info', 'delete'];
const USER_ACTIONS = ['user_add', 'user_reset', 'user_toggle', 'user_role'];

async function listLogs(env, me, q) {
  const where = [], args = [];
  const site = q.get('site') ? normalizeSite(q.get('site')) : null;
  if (site) { where.push('site = ?'); args.push(site); }
  const before = Number(q.get('before'));
  if (before > 0) { where.push('id < ?'); args.push(before); }

  // 一般员工只看得到站点变更；管理员可另外看查看记录与账号管理记录
  let kinds = CHANGE_ACTIONS;
  if (me.admin && q.get('type') === 'view') kinds = ['view'];
  if (me.admin && q.get('type') === 'user') kinds = USER_ACTIONS;
  if (me.admin && q.get('type') === 'all') kinds = [...CHANGE_ACTIONS, 'view', ...USER_ACTIONS];
  where.push(`action IN (${kinds.map(() => '?').join(',')})`);
  args.push(...kinds);

  const limit = 50;
  const { results } = await env.DB.prepare(
    `SELECT id, at, who, action, site, target, old_enc IS NOT NULL AS has_old, new_enc IS NOT NULL AS has_new
     FROM logs WHERE ${where.join(' AND ')} ORDER BY id DESC LIMIT ?`
  ).bind(...args, limit + 1).all();
  const more = results.length > limit;
  return json({
    logs: results.slice(0, limit).map(l => ({
      ...l, has_old: !!l.has_old, has_new: !!l.has_new,
      detail: me.admin && (!!l.has_old || !!l.has_new),
    })),
    more,
  });
}

async function logDetail(env, body) {
  const row = await env.DB.prepare('SELECT old_enc, new_enc FROM logs WHERE id = ?').bind(Number(body.id)).first();
  if (!row) fail(404, '找不到这笔记录');
  return json({ old: await open(env, row.old_enc), new: await open(env, row.new_enc) });
}
