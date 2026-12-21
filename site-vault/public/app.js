const $ = id => document.getElementById(id);
const REVEAL_MS = 20000;           // 顯示的密碼 20 秒後自動遮住

let me = null;
let cur = null;                    // 目前查詢到的站點資訊
let shownPw = null, hideTimer = 0;
let lookupSeq = 0, lookupTimer = 0;
let logCursor = 0;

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
    throw new Error(j.error || '操作失敗，請稍後再試');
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

// 對話框：取代 confirm / alert，可顯示臨時密碼並一鍵複製
function dialog(text, { code = null, cancel = true } = {}) {
  const d = $('dlg');
  $('dlg-text').textContent = text;
  $('dlg-code').hidden = !code; $('dlg-code').textContent = code || '';
  $('dlg-copy').hidden = !code;
  $('dlg-copy').onclick = () => copyText(code).then(() => say('已複製'));
  $('dlg-cancel').hidden = !cancel;
  d.returnValue = '';
  d.showModal();
  return new Promise(res => d.addEventListener('close', () => res(d.returnValue === 'ok'), { once: true }));
}

const fmt = t => new Date(t).toLocaleString('zh-TW', { hour12: false });

async function copyText(textOrPromise) {
  // Safari 需要在點擊當下呼叫 clipboard.write，所以讓它接受 Promise
  if (window.ClipboardItem && navigator.clipboard?.write) {
    const blob = Promise.resolve(textOrPromise).then(t => new Blob([t], { type: 'text/plain' }));
    await navigator.clipboard.write([new ClipboardItem({ 'text/plain': blob })]);
  } else {
    await navigator.clipboard.writeText(await textOrPromise);
  }
}

// ---------------------------------------------------------------- 畫面切換
function view(setup = false) {
  const authed = !!me;
  $('setup').hidden = authed || !setup;
  $('login').hidden = authed || setup;
  $('top').hidden = !authed;
  $('pass').hidden = !(authed && me.must);
  $('must').hidden = !(authed && me.must);
  $('app').hidden = !authed || me.must;
  if (!authed) {
    cur = null; hidePw();
    for (const id of ['log', 'users', 'sitelist']) $(id).replaceChildren();
    $('q').value = ''; $('new').value = '';
    return;
  }
  $('me').textContent = me.name + (me.admin ? '（管理員）' : '');
  $('admin').hidden = !me.admin;
  $('ltype').hidden = !me.admin;
}

async function start() {
  const r = await fetch('/api/me', { cache: 'no-store' });
  const j = await r.json().catch(() => ({}));
  me = r.ok ? j : null;
  const setup = !r.ok && !!j.setup;
  view(setup);
  if (!me) { (setup ? $('st') : $('lu')).focus(); return; }
  if (me.must) { say('第一次登入，請先設定自己的密碼'); $('po').focus(); return; }
  await Promise.all([loadSites(), loadLogs(true), me.admin && loadUsers()]);
  const fromHash = decodeURIComponent(location.hash.slice(1));
  if (fromHash) $('q').value = fromHash;
  lookup();
  $('q').focus();
}

// ---------------------------------------------------------------- 站點查詢
const siteName = () => $('q').value.replace(/\s/g, '').toLowerCase();

async function loadSites() {
  const { sites } = await api('sites');
  $('sitelist').replaceChildren(...sites.map(s =>
    el('option', { value: s.site, label: `${s.updated_by} · ${fmt(s.updated_at)}` })));
}

function hidePw() {
  shownPw = null; clearTimeout(hideTimer);
  $('pw').textContent = cur?.exists ? '••••••••' : (cur ? '未收錄' : '—');
  $('eye').textContent = '顯示';
}

function render() {
  const s = siteName();
  const c = cur && cur.site === s ? cur : null;
  $('url').textContent = c ? c.url : '—';
  if (c) $('url').href = c.url; else $('url').removeAttribute('href');
  $('acc').textContent = c ? c.account : '—';
  if (!shownPw) hidePw();
  $('note').hidden = !c?.note; $('note').textContent = c?.note || '';
  $('meta').textContent = c?.exists ? `最後更新：${c.updated_by}，${fmt(c.updated_at)}` : '';
  $('status').textContent = !s ? '' : !c ? '查詢中…' : c.exists ? '' : '此站點尚未收錄，可以在下方直接新增密碼。';
  $('edit-title').textContent = c && !c.exists ? `新增站點 ${s}` : '修改站點密碼';
  $('save').textContent = c && !c.exists ? '新增' : '儲存';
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

// ---------------------------------------------------------------- 紀錄
const ACTION = {
  create: l => `新增了 ${l.site} 的密碼`,
  update: l => `修改了 ${l.site} 的密碼`,
  info: l => `修改了 ${l.site} 的帳號／網址／備註`,
  delete: l => `刪除了站點 ${l.site}`,
  view: l => `查看／複製了 ${l.site} 的密碼`,
  user_add: l => `新增員工帳號 ${l.target}`,
  user_reset: l => `重設了 ${l.target} 的登入密碼`,
  user_toggle: l => `停用／啟用了 ${l.target}`,
  user_role: l => `變更了 ${l.target} 的管理員權限`,
};

async function loadLogs(reset) {
  if (reset) { logCursor = 0; $('log').replaceChildren(); }
  const p = new URLSearchParams();
  const s = siteName();
  if ($('only').checked && s) p.set('site', s);
  if (me.admin && $('ltype').value) p.set('type', $('ltype').value);
  if (logCursor) p.set('before', logCursor);
  const { logs, more } = await api('logs?' + p);
  $('log').append(...logs.map(l => {
    const li = el('li', {}, el('time', { textContent: fmt(l.at) }), `${l.who} ${(ACTION[l.action] || (() => l.action))(l)}`);
    if (l.detail) {
      li.append(el('button', {
        type: 'button', className: 'ghost', textContent: '查看前後密碼',
        onclick: run(async () => {
          const d = await api('log-detail', { id: l.id });
          await dialog(`${l.site}：${d.old ? '舊密碼 ' + d.old : '（新增）'} → ${d.new ? '新密碼 ' + d.new : '（已刪除）'}`, { cancel: false });
        }),
      }));
    }
    return li;
  }));
  if (!logs.length && reset) $('log').append(el('li', { className: 'hint', textContent: '目前沒有紀錄' }));
  logCursor = logs.length ? logs[logs.length - 1].id : logCursor;
  $('more').hidden = !more;
}

// ---------------------------------------------------------------- 員工管理
async function loadUsers() {
  const { users } = await api('users');
  $('users').replaceChildren(...users.map(u => {
    const tags = [u.admin && '管理員', u.off && '已停用', u.must && '待改密碼'].filter(Boolean)
      .map(t => el('span', { className: 'tag', textContent: t }));
    const row = el('div', { className: 'row' }, el('span', {}, u.name, ...tags));
    if (u.name !== me.name) {
      const btn = (text, cls, fn) => el('button', { type: 'button', className: cls, textContent: text, onclick: run(fn) });
      row.append(
        btn('重設密碼', 'ghost', async () => {
          if (!await dialog(`確定要重設 ${u.name} 的登入密碼？對方會被登出。`)) return;
          const r = await api('reset', { name: u.name });
          await dialog(`${u.name} 的臨時密碼（只會顯示這一次）：`, { code: r.temp, cancel: false });
          await loadUsers();
        }),
        btn(u.admin ? '取消管理員' : '設為管理員', 'ghost', async () => {
          if (!await dialog(`確定要${u.admin ? '取消' : '給予'} ${u.name} 管理員權限？`)) return;
          await api('role', { name: u.name }); await loadUsers();
        }),
        btn(u.off ? '啟用' : '停用', u.off ? '' : 'danger', async () => {
          if (!await dialog(`確定要${u.off ? '啟用' : '停用'} ${u.name}？`)) return;
          await api('toggle', { name: u.name }); await loadUsers();
        }),
      );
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
    say(what === 'pw' ? '密碼已複製' : '已複製');
  });
}

$('eye').onclick = run(async () => {
  if (shownPw) { hidePw(); return; }
  shownPw = await fetchPw();
  $('pw').textContent = shownPw;
  $('eye').textContent = '隱藏';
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
  if (!cur.exists && !pw) { say('新增站點請填寫密碼', true); $('new').focus(); return; }
  if (cur.exists && !pw && !advOpen) { say('請填寫新密碼', true); $('new').focus(); return; }
  const msg = cur.exists
    ? (pw ? `確定把 ${s} 的密碼改成「${pw}」？` : `確定更新 ${s} 的進階設定？`)
    : `確定新增站點 ${s}，密碼為「${pw}」？`;
  if (!await dialog(msg)) return;
  const body = { site: s };
  if (pw) body.pw = pw;
  if (advOpen) Object.assign(body, { account: $('xa').value, url: $('xu').value, note: $('xn').value });
  const r = await api('save', body);
  $('new').value = '';
  say(r.changed ? `已儲存 ${s}` : '內容沒有變更');
  await Promise.all([loadSites(), loadLogs(true)]);
  lookup();
});

$('del').onclick = run(async () => {
  const s = cur.site;
  if (!await dialog(`確定要刪除站點 ${s}？刪除後密碼只能從紀錄中由管理員找回。`)) return;
  await api('delete-site', { site: s });
  say(`已刪除 ${s}`);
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
$('cp').onclick = () => { if (!me.must) $('pass').hidden = !$('pass').hidden; if (!$('pass').hidden) $('po').focus(); };

$('pass').onsubmit = run(async () => {
  if ($('pn').value !== $('pn2').value) { say('兩次輸入的新密碼不一樣', true); return; }
  await api('password', { old: $('po').value, pw: $('pn').value });
  for (const i of ['po', 'pn', 'pn2']) $(i).value = '';
  $('pass').hidden = true;
  await start();
  say('密碼已更新，其他裝置已登出');
});

$('addf').onsubmit = run(async () => {
  const name = $('nu').value.trim().toLowerCase();
  const r = await api('add', { name });
  $('nu').value = '';
  await Promise.all([loadUsers(), loadLogs(true)]);
  await dialog(`已新增 ${name}，臨時密碼（只會顯示這一次）：`, { code: r.temp, cancel: false });
});

$('only').onchange = run(() => loadLogs(true));
$('ltype').onchange = run(() => loadLogs(true));
$('more').onclick = run(() => loadLogs(false));

// 鍵盤快捷鍵：/ 聚焦搜尋、Esc 清空
document.addEventListener('keydown', e => {
  if ($('app').hidden || $('dlg').open) return;
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName);
  if (e.key === '/' && !typing) { e.preventDefault(); $('q').focus(); $('q').select(); }
  if (e.key === 'Escape' && document.activeElement === $('q') && $('q').value) { $('q').value = ''; lookup(); }
});

// 切到背景時遮住密碼
document.addEventListener('visibilitychange', () => { if (document.hidden) hidePw(); });

view();
start();
