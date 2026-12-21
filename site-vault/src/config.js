// 站点名称 → 后台网址 / 登录账号 的推算规则。
// 规则与原站相同：dsgnb91 以后的站点直接用站点名当账号，其他站点加上 zf349 前缀。
// 若某个站点不符合规则，可在页面「高级设置」里个别覆盖账号与网址。

export const LOGIN_URL = 'https://www.pg-bo.net/#/login?code=';

export function deriveSite(site) {
  const m = site.match(/^dsgnb(\d+)$/);
  const late = m && Number(m[1]) >= 91;
  const account = (late ? '' : 'zf349') + site;
  return { account, url: LOGIN_URL + encodeURIComponent(account) };
}

// 站点名称：去掉空白、转小写，只允许英数与 . _ -
export function normalizeSite(raw) {
  const s = String(raw ?? '').replace(/\s/g, '').toLowerCase();
  return /^[a-z0-9._-]{1,64}$/.test(s) ? s : null;
}
