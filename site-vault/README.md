# 站點帳號密碼查詢（Site Vault）

團隊共用的站點帳密查詢工具：輸入站點名稱，就能看到後台網址、登入帳號與密碼，並可修改密碼、查看修改紀錄。
跑在 Cloudflare Workers + D1。

## 功能

- 輸入站點名稱（自動去空白、轉小寫）→ 依規則推算後台網址與帳號（規則在 `src/config.js`）
- 密碼預設遮住，按「顯示」20 秒後自動遮回；「複製」直接複製密碼
- 修改／新增站點密碼，可一鍵產生 16 碼隨機密碼
- 進階設定：不符合規則的站點可個別自訂帳號、網址，並加備註
- 修改紀錄：可只看目前站點、分頁載入
- 員工帳號：管理員可新增、重設密碼、停用／啟用、設為管理員；新帳號與重設後第一次登入必須改密碼
- 網址會記住目前站點（`/#dsgnb90`），可以直接分享連結給同事
- 快捷鍵：`/` 聚焦搜尋、`Esc` 清空

## 與原版相比的改進

| 項目 | 原版 | 這個版本 |
|---|---|---|
| 密碼傳輸 | 登入後一次把**所有站點密碼**下載到瀏覽器 | 只在按「顯示／複製」時取單一站點的密碼 |
| 密碼儲存 | — | 站點密碼以 AES-GCM 加密存放（金鑰為 Worker secret `VAULT_KEY`） |
| 修改紀錄 | 所有人都看得到新舊密碼明文 | 一般員工只看到「誰改了哪個站點」；管理員才能點開看前後密碼 |
| 稽核 | 無 | 誰查看／複製了哪個站點的密碼都有紀錄（管理員可篩選查看） |
| 登入防護 | — | 帳號連錯 5 次鎖 15 分鐘、同 IP 節流、PBKDF2 密碼雜湊、HttpOnly + SameSite=Strict cookie、Origin 檢查 |
| 帳號安全 | — | 停用或重設員工時立即踢出其登入；改密碼後登出其他裝置 |
| 站點清單 | 要記得站點名 | 輸入時自動提示已收錄的站點 |
| 不規則站點 | 只能靠程式規則 | 可個別自訂帳號、網址、備註 |
| 刪除站點 | 無 | 管理員可刪除（舊密碼保留在紀錄中可找回） |
| 對話框 | `alert`/`confirm`，臨時密碼要手抄 | 自訂對話框，臨時密碼可一鍵複製 |
| 介面風格 | 簡易單頁 | 與 GJ 運營工具台一致（簡體中文、奶白／石墨灰／信號橙） |

## 部署

```bash
cd site-vault
npm install
npx wrangler d1 create site-vault          # 把輸出的 database_id 貼到 wrangler.jsonc
npm run db:init                            # 建立資料表
openssl rand -base64 32 | npx wrangler secret put VAULT_KEY
npx wrangler secret put SETUP_TOKEN        # 自訂一組初始化金鑰
npm run deploy
```

部署後打開網址，會出現「建立第一個管理員」畫面，輸入 `SETUP_TOKEN` 建立管理員。之後 `SETUP_TOKEN` 可以刪除（`npx wrangler secret delete SETUP_TOKEN`）。

> ⚠️ `VAULT_KEY` 遺失就無法解開已存的密碼，請另外妥善保存。

## 本機開發

```bash
printf 'VAULT_KEY=%s\nSETUP_TOKEN=dev\n' "$(openssl rand -base64 32)" > .dev.vars
npm run db:init:local
npm run dev
```

## 檔案

- `src/index.js` — Worker API（登入、站點、紀錄、員工管理）
- `src/config.js` — 站點名稱 → 網址／帳號 的推算規則
- `schema.sql` — D1 資料表
- `public/` — 前端頁面（`_headers` 設定 CSP 等安全標頭）
