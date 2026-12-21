// 站點名稱 → 後台網址 / 登入帳號 的推算規則。
// 規則與原站相同：dsgnb91 以後的站點直接用站點名當帳號，其他站點加上 zf349 前綴。
// 若某個站點不符合規則，可在頁面「進階設定」裡個別覆寫帳號與網址。

export const LOGIN_URL = 'https://www.pg-bo.net/#/login?code=';

export function deriveSite(site) {
  const m = site.match(/^dsgnb(\d+)$/);
  const late = m && Number(m[1]) >= 91;
  const account = (late ? '' : 'zf349') + site;
  return { account, url: LOGIN_URL + encodeURIComponent(account) };
}

// 站點名稱：去掉空白、轉小寫，只允許英數與 . _ -
export function normalizeSite(raw) {
  const s = String(raw ?? '').replace(/\s/g, '').toLowerCase();
  return /^[a-z0-9._-]{1,64}$/.test(s) ? s : null;
}
