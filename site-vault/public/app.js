const $ = id => document.getElementById(id);
const REVEAL_MS = 20000;           // 显示的密码 20 秒后自动遮住

let me = null;
let cur = null;                    // 目前查询到的站点信息
let shownPw = null, hideTimer = 0;
let lookupSeq = 0, lookupTimer = 0;
let logCursor = 0;
let logType = '';
let tab = 'search';

// ---------------------------------------------------------------- 共用
let toastTimer = 0;
function say(text, err = false) {
  const t = $('toast');
  t.textContent = text;
  t.classList.toggle('err', err);
  clearTimeout(toastTimer);
  if (text) toastTimer = setTimeout(() => (t.textContent = ''), err ? 6000 : 2500);
}

async function api(path, body) {
  const r = await fetch('/api/' + path, body === undefined
    ? { cache: 'no-store' }
    : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (r.status === 401 && !['login', 'setup'].includes(path)) { me = null; view(j.setup); }
    throw new Error(j.error || '操作失败，请稍后再试');
  }
  return j;
}

const run = f => async e => {
  e?.preventDefault?.();
  const btn = e?.submitter || (e?.currentTarget instanceof HTMLButtonElement ? e.currentTarget : null);
  if (btn) btn.disabled = true;
  try { await f(e); } catch (err) { say(err.message, true); }
  finally { if (btn) btn.disabled = false; refreshButtons(); }
};

function el(tag, props = {}, ...kids) {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids.filter(k => k != null));
  return n;
}

// 对话框：取代 confirm / alert，可显示临时密码并一键复制
function dialog(text, { code = null, cancel = true } = {}) {
  const d = $('dlg');
  $('dlg-text').textContent = text;
  $('dlg-code').hidden = !code; $('dlg-code').textContent = code || '';
  $('dlg-copy').hidden = !code;
  $('dlg-copy').onclick = () => copyText(code).then(() => say('已复制'));
  $('dlg-cancel').hidden = !cancel;
  d.returnValue = '';
  d.showModal();
  return new Promise(res => d.addEventListener('close', () => res(d.returnValue === 'ok'), { once: true }));
}

const fmt = t => new Date(t).toLocaleString('zh-CN', { hour12: false });

async function copyText(textOrPromise) {
  // Safari 需要在点击当下调用 clipboard.write，所以让它接受 Promise
  if (window.ClipboardItem && navigator.clipboard?.write) {
    const blob = Promise.resolve(textOrPromise).then(t => new Blob([t], { type: 'text/plain' }));
    await navigator.clipboard.write([new ClipboardItem({ 'text/plain': blob })]);
  } else {
    await navigator.clipboard.writeText(await textOrPromise);
  }
}

// ---------------------------------------------------------------- 画面切换
function view(setup = false) {
  const authed = !!me;
  $('setup').hidden = authed || !setup;
  $('login').hidden = authed || setup;
  $('top').hidden = !authed;
  $('pass').hidden = !(authed && me.must);
  $('must').hidden = !(authed && me.must);
  $('pass-cancel').hidden = !!(authed && me.must);
  $('tabs').hidden = !authed || me.must;
  showTab(authed && !me.must ? tab : null);
  if (!authed) {
    cur = null; hidePw();
    for (const id of ['log', 'users', 'sitelist']) $(id).replaceChildren();
    $('q').value = ''; $('new').value = '';
    return;
  }
  $('me').replaceChildren(me.name, me.admin ? el('b', { textContent: 'ADMIN' }) : '');
  $('tab-admin-btn').hidden = !me.admin;
  $('ltype').hidden = !me.admin;
}

function showTab(name) {
  if (name === 'admin' && !me?.admin) name = 'search';
  if (name) tab = name;
  $('app').hidden = name !== 'search';
  $('admin').hidden = name !== 'admin';
  for (const a of document.querySelectorAll('#tabs a')) {
    if (a.dataset.tab === name) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
}

async function start() {
  const r = await fetch('/api/me', { cache: 'no-store' });
  const j = await r.json().catch(() => ({}));
  me = r.ok ? j : null;
  const setup = !r.ok && !!j.setup;
  view(setup);
  if (!me) { (setup ? $('st') : $('lu')).focus(); return; }
  if (me.must) { say('第一次登录，请先设置自己的密码'); $('po').focus(); return; }
  await Promise.all([loadSites(), loadLogs(true), me.admin && loadUsers()]);
  const fromHash = decodeURIComponent(location.hash.slice(1));
  if (fromHash) $('q').value = fromHash;
  lookup();
  $('q').focus();
}

// ---------------------------------------------------------------- 站点查询
const siteName = () => $('q').value.replace(/\s/g, '').toLowerCase();

async function loadSites() {
  const { sites } = await api('sites');
  $('count').textContent = `已收录 ${sites.length} 个站点`;
  $('sitelist').replaceChildren(...sites.map(s =>
    el('option', { value: s.site, label: `${s.updated_by} · ${fmt(s.updated_at)}` })));
}

function hidePw() {
  shownPw = null; clearTimeout(hideTimer);
  $('pw').textContent = cur?.exists ? '••••••••' : (cur ? '未收录' : '—');
  $('pw').classList.remove('shown');
  $('eye').textContent = '显示';
}

function render() {
  const s = siteName();
  const c = cur && cur.site === s ? cur : null;
  $('url').textContent = c ? c.url : '—';
  if (c) $('url').href = c.url; else $('url').removeAttribute('href');
  $('acc').textContent = c ? c.account : '—';
  if (!shownPw) hidePw();
  $('note').hidden = !c?.note; $('note').textContent = c?.note || '';
  $('meta').textContent = c?.exists ? `更新 ${c.updated_by} · ${fmt(c.updated_at)}` : '';
  $('status').textContent = !s ? '' : !c ? '查询中…' : c.exists ? `✓ 已收录 ${s}` : `! ${s} 尚未收录，可在下方直接新增密码`;
  $('status').classList.toggle('warn', !!c && !c.exists);
  $('clear').hidden = !s;
  $('edit-title').textContent = c && !c.exists ? `新增站点 ${s}` : '修改站点密码';
  $('edit-badge').hidden = !(c && !c.exists);
  $('save').textContent = c && !c.exists ? '新增' : '保存';
  $('del').hidden = !(me?.admin && c?.exists);
  if (c) { $('xa').value = c.custom.account; $('xu').value = c.custom.url; $('xn').value = c.note; }
  refreshButtons();
}

function refreshButtons() {
  const c = cur && cur.site === siteName() ? cur : null;
  for (const b of document.querySelectorAll('[data-c]')) b.disabled = !c;
  $('eye').disabled = !c?.exists;
  document.querySelector('[data-c=pw]').disabled = !c?.exists;
  $('save').disabled = !c;
  $('gen').disabled = !c;
}

function lookup() {
  const s = siteName();
  cur = null; hidePw(); render();
  history.replaceState(null, '', s ? '#' + encodeURIComponent(s) : location.pathname);
  clearTimeout(lookupTimer);
  if ($('only').checked) loadLogs(true);
  if (!s) return;
  const seq = ++lookupSeq;
  lookupTimer = setTimeout(async () => {
    try {
      const r = await api('site?s=' + encodeURIComponent(s));
      if (seq !== lookupSeq) return;
      cur = r; render();
    } catch (e) {
      if (seq === lookupSeq) { $('status').textContent = e.message; }
    }
  }, 200);
}

async function fetchPw() {
  if (shownPw) return shownPw;
  const { pw } = await api('reveal', { site: cur.site });
  return pw;
}

// ---------------------------------------------------------------- 记录
const TAG = {
  create: 'NEW', update: 'EDIT', info: 'INFO', delete: 'DEL', view: 'VIEW',
  user_add: 'USER+', user_reset: 'RESET', user_toggle: 'ON/OFF', user_role: 'ROLE',
};
const ACTION = {
  create: l => `新增了 ${l.site} 的密码`,
  update: l => `修改了 ${l.site} 的密码`,
  info: l => `修改了 ${l.site} 的账号／网址／备注`,
  delete: l => `删除了站点 ${l.site}`,
  view: l => `查看／复制了 ${l.site} 的密码`,
  user_add: l => `新增员工账号 ${l.target}`,
  user_reset: l => `重置了 ${l.target} 的登录密码`,
  user_toggle: l => `停用／启用了 ${l.target}`,
  user_role: l => `变更了 ${l.target} 的管理员权限`,
};

async function loadLogs(reset) {
  if (reset) { logCursor = 0; $('log').replaceChildren(); }
  const p = new URLSearchParams();
  const s = siteName();
  if ($('only').checked && s) p.set('site', s);
  if (me.admin && logType) p.set('type', logType);
  if (logCursor) p.set('before', logCursor);
  const { logs, more } = await api('logs?' + p);
  $('log').append(...logs.map(l => {
    const kind = l.action.startsWith('user_') ? 'user' : l.action;
    const li = el('li', { className: 'log-item' },
      el('div', { className: 'log-top' },
        el('span', { className: `tag tag-${kind}`, textContent: TAG[l.action] || l.action }),
        el('span', { className: 'who', textContent: l.who }),
        el('time', { textContent: fmt(l.at) })),
      el('div', { textContent: (ACTION[l.action] || (() => l.action))(l) }));
    if (l.detail) {
      li.append(el('button', {
        type: 'button', className: 'copy-btn', textContent: '查看前后密码',
        onclick: run(async () => {
          const d = await api('log-detail', { id: l.id });
          await dialog(`${l.site}：${d.old ? '旧密码 ' + d.old : '（新增）'} → ${d.new ? '新密码 ' + d.new : '（已删除）'}`, { cancel: false });
        }),
      }));
    }
    return li;
  }));
  if (!logs.length && reset) $('log').append(el('li', { className: 'log-empty', textContent: 'NO RECORDS · 目前没有记录' }));
  logCursor = logs.length ? logs[logs.length - 1].id : logCursor;
  $('more').hidden = !more;
}

// ---------------------------------------------------------------- 员工管理
async function loadUsers() {
  const { users } = await api('users');
  $('ucount').textContent = `共 ${users.length} 个账号 · 启用 ${users.filter(u => !u.off).length}`;
  $('users').replaceChildren(...users.map(u => {
    const tags = [
      u.name === me.name && ['你', 'chip-accent'], u.admin && ['管理员', ''], u.off && ['已停用', 'chip-danger'], u.must && ['待改密码', 'chip-ok'],
    ].filter(Boolean).map(([t, c]) => el('span', { className: `chip ${c}`, textContent: t }));
    const btns = el('div', { className: 'user-btns' });
    const row = el('div', { className: 'user-row' + (u.off ? ' off' : '') }, el('div', { className: 'user-name' }, u.name, ...tags), btns);
    if (u.name !== me.name) {
      const btn = (text, cls, fn) => el('button', { type: 'button', className: 'copy-btn ' + cls, textContent: text, onclick: run(fn) });
      btns.append(
        btn('重置密码', '', async () => {
          if (!await dialog(`确定要重置 ${u.name} 的登录密码？对方会被登出。`)) return;
          const r = await api('reset', { name: u.name });
          await dialog(`${u.name} 的临时密码（只会显示这一次）：`, { code: r.temp, cancel: false });
          await loadUsers();
        }),
        btn(u.admin ? '取消管理员' : '设为管理员', '', async () => {
          if (!await dialog(`确定要${u.admin ? '取消' : '给予'} ${u.name} 管理员权限？`)) return;
          await api('role', { name: u.name }); await loadUsers();
        }),
        btn(u.off ? '启用' : '停用', u.off ? '' : 'danger', async () => {
          if (!await dialog(`确定要${u.off ? '启用' : '停用'} ${u.name}？`)) return;
          await api('toggle', { name: u.name }); await loadUsers();
        }),
      );
    } else {
      btns.append(el('span', { className: 't-eyebrow', textContent: 'CURRENT USER' }));
    }
    return row;
  }));
}

// ---------------------------------------------------------------- 事件
$('q').addEventListener('input', () => { $('new').value = ''; say(''); lookup(); });

for (const b of document.querySelectorAll('[data-c]')) {
  b.onclick = run(async () => {
    const what = b.dataset.c;
    await copyText(what === 'pw' ? fetchPw() : $(what).textContent);
    say(what === 'pw' ? '密码已复制' : '已复制');
    b.classList.add('is-done'); b.textContent = '已复制';
    setTimeout(() => { b.classList.remove('is-done'); b.textContent = '复制'; }, 1200);
  });
}

$('eye').onclick = run(async () => {
  if (shownPw) { hidePw(); return; }
  shownPw = await fetchPw();
  $('pw').textContent = shownPw;
  $('pw').classList.add('shown');
  $('eye').textContent = '隐藏';
  clearTimeout(hideTimer);
  hideTimer = setTimeout(hidePw, REVEAL_MS);
});

$('gen').onclick = () => {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const v = crypto.getRandomValues(new Uint32Array(16));
  $('new').value = Array.from(v, x => abc[x % abc.length]).join('');
};

$('edit').onsubmit = run(async () => {
  const s = siteName();
  if (!cur || cur.site !== s) return;
  const pw = $('new').value.replace(/\s/g, '');
  const advOpen = $('adv').open;
  if (!cur.exists && !pw) { say('新增站点请填写密码', true); $('new').focus(); return; }
  if (cur.exists && !pw && !advOpen) { say('请填写新密码', true); $('new').focus(); return; }
  const msg = cur.exists
    ? (pw ? `确定把 ${s} 的密码改成「${pw}」？` : `确定更新 ${s} 的高级设置？`)
    : `确定新增站点 ${s}，密码为「${pw}」？`;
  if (!await dialog(msg)) return;
  const body = { site: s };
  if (pw) body.pw = pw;
  if (advOpen) Object.assign(body, { account: $('xa').value, url: $('xu').value, note: $('xn').value });
  const r = await api('save', body);
  $('new').value = '';
  say(r.changed ? `已保存 ${s}` : '内容没有变更');
  await Promise.all([loadSites(), loadLogs(true)]);
  lookup();
});

$('del').onclick = run(async () => {
  const s = cur.site;
  if (!await dialog(`确定要删除站点 ${s}？删除后密码只能从记录中由管理员找回。`)) return;
  await api('delete-site', { site: s });
  say(`已删除 ${s}`);
  await Promise.all([loadSites(), loadLogs(true)]);
  lookup();
});

$('login').onsubmit = run(async () => {
  await api('login', { name: $('lu').value.trim().toLowerCase(), pw: $('lp').value });
  $('lp').value = ''; say('');
  await start();
});

$('setup').onsubmit = run(async () => {
  await api('setup', { token: $('st').value, name: $('su').value.trim().toLowerCase(), pw: $('sp').value });
  for (const i of ['st', 'sp']) $(i).value = '';
  await start();
});

$('lo').onclick = run(async () => { await api('logout', {}); me = null; view(); say('已登出'); $('lu').focus(); });
$('cp').onclick = () => {
  if (!me.must) $('pass').hidden = !$('pass').hidden;
  if (!$('pass').hidden) { window.scrollTo({ top: 0, behavior: 'smooth' }); $('po').focus(); }
};

$('pass').onsubmit = run(async () => {
  if ($('pn').value !== $('pn2').value) { say('两次输入的新密码不一样', true); return; }
  await api('password', { old: $('po').value, pw: $('pn').value });
  for (const i of ['po', 'pn', 'pn2']) $(i).value = '';
  $('pass').hidden = true;
  await start();
  say('密码已更新，其他设备已登出');
});

$('addf').onsubmit = run(async () => {
  const name = $('nu').value.trim().toLowerCase();
  const r = await api('add', { name });
  $('nu').value = '';
  await Promise.all([loadUsers(), loadLogs(true)]);
  await dialog(`已新增 ${name}，临时密码（只会显示这一次）：`, { code: r.temp, cancel: false });
});

$('only').onchange = run(() => loadLogs(true));
for (const b of document.querySelectorAll('#ltype .pill')) {
  b.onclick = run(async () => {
    logType = b.dataset.type;
    for (const x of document.querySelectorAll('#ltype .pill')) x.classList.toggle('active', x === b);
    await loadLogs(true);
  });
}
for (const a of document.querySelectorAll('#tabs a')) {
  a.onclick = e => { e.preventDefault(); showTab(a.dataset.tab); if (tab === 'search') $('q').focus(); };
}
$('clear').onclick = () => { $('q').value = ''; lookup(); $('q').focus(); };
$('pass-cancel').onclick = () => { if (me?.must) return; $('pass').hidden = true; };

// GMT+8 时钟（与 GJ 工具台一致）
const clockFmt = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Taipei', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
const tick = () => { $('clock').textContent = clockFmt.format(new Date()).replace(/\s+/, ' '); };
tick(); setInterval(tick, 1000);
$('more').onclick = run(() => loadLogs(false));

// 键盘快捷键：/ 聚焦搜索、Esc 清空
document.addEventListener('keydown', e => {
  if ($('app').hidden || $('dlg').open) return;
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName);
  if (e.key === '/' && !typing) { e.preventDefault(); $('q').focus(); $('q').select(); }
  if (e.key === 'Escape' && document.activeElement === $('q') && $('q').value) { $('q').value = ''; lookup(); }
});

// 切到后台时遮住密码
document.addEventListener('visibilitychange', () => { if (document.hidden) hidePw(); });

view();
start();
