# Dev 環境

## 從其他裝置連到 Dev 環境

開發者執行 `make tunnel` 時，Cloudflare 把 `.env` 的 `TUNNEL_HOST` 這個 `taigu.tw` 子網域（以下稱 tunnel 網址）收到的 request 轉給 dev 的 reverse proxy，tunnel 的設定步驟寫在 [`docs/guides/development.md`](../../guides/development.md)。其他裝置在 tunnel 網址上可以登入測試帳號（見「Dev 環境的測試帳號登入」）。

Google 登入與更換綁定的 Google 帳號在 tunnel 網址上也能用，因為 dev 的 OAuth client 登記了 tunnel 網址的 `/login` 與 `/settings/account-binding` 這兩個 redirect URI（見「Dev 與 Prod 用不同的 OAuth Client」）。

綠界付款在 tunnel 網址上不能用，因為付款完成後，綠界把瀏覽器帶回 `local.taigu.tw` 底下的網址，其他裝置連不到這個網域。

> 設計理由：其他裝置透過 tunnel 連進來，不在 Wi-Fi 下直接連開發者本機的 IP，因為直接連的話，每台裝置都要另外安裝 mkcert 的 CA 並設定 `local.taigu.tw` 的 DNS，而且用行動網路的裝置連不到開發者本機的 IP。

### 用 Cloudflare Tunnel 開 Tunnel

`make tunnel` 用 Cloudflare Tunnel 的 named tunnel，每位開發者各自有一個 tunnel 與子網域。

> 設計理由：Cloudflare Tunnel 每個方案都能用，不另外收費，Cloudflare 的文件也沒有寫傳輸額度，而且 `taigu.tw` 的 DNS 本來就由 Cloudflare 管理，子網域不用另外買。不用 ngrok 的免費方案，因為它有每月的傳輸額度，用完之後 tunnel 就不能用。不用 trycloudflare.com 的 quick tunnel，因為它的網址每次都不同，後端就沒辦法只多接受一個固定的子網域（見「後端只多接受 `TUNNEL_HOST` 這個子網域」）。不用 Tailscale Funnel，因為它有不公開、也不能調整的頻寬上限。

### Tunnel 網址沒有存取限制

打開 tunnel 網址之前，不用先輸入帳號密碼或用 Google 登入。子網域不加上隨機字串，可以用 `dev.taigu.tw` 這類常見的名稱。

> 設計理由：這是專案負責人的決定，讓開發者在其他裝置上打開網址就能開始測試。代價是 tunnel 開著的期間，知道網址的人都能登入測試帳號，也連得到前端的 Vite dev server、`/design/` 的草稿，以及 `DEBUG` 開啟時 Django 的錯誤頁，所以開發者只在需要時執行 `make tunnel`，用完就執行 `make stop-tunnel` 關掉。網址每次都一樣，而且 `dev.taigu.tw` 這類常見的子網域名稱，別人用子網域字典掃描 `taigu.tw` 就找得到，不必等網址外流。專案負責人接受這個代價。

### 後端只多接受 `TUNNEL_HOST` 這個子網域

`.env` 沒有設定 `TUNNEL_HOST` 時，`make tunnel` 不會開啟 tunnel。`ENV` 是 `dev` 時，後端在 `ALLOWED_HOSTS` 與 `CSRF_TRUSTED_ORIGINS` 裡只多加上 `TUNNEL_HOST` 這個子網域。後端要加上這個子網域，是因為 cloudflared 轉給 reverse proxy 的 request 保留原本的 `Host` header（用 cloudflared 2026.12.0 實測），所以後端讀到的 `Host` header 是 `TUNNEL_HOST`。

> 設計理由：後端只多接受開發者自己的子網域，不接受 `taigu.tw` 底下的所有子網域，因為那樣的話，`taigu.tw` 底下其他網站的頁面也能通過 dev 後端的 CSRF origin 檢查。`TUNNEL_HOST` 是必填，因為子網域設定在 Cloudflare 的後台，`make tunnel` 從 `TUNNEL_TOKEN` 讀不出子網域。

### Dev 與 Prod 用不同的 OAuth Client

Dev 的 `.env` 填的是 dev 專用的 OAuth client，這個 client 登記 `local.taigu.tw` 與每位開發者的 `TUNNEL_HOST` 的 redirect URI；prod 的 OAuth client 只登記 `taigu.tw` 的 redirect URI。

> 設計理由：後端不檢查前端送來的 `redirect_uri`，只靠 Google 拒絕 OAuth client 沒有登記的網址。如果 prod 的 OAuth client 也登記了 tunnel 網址，能收到 tunnel 網址 request 的人，例如持有 `TUNNEL_TOKEN` 的人，就能向 prod 的後端要一個 redirect URI 是 tunnel 網址的授權網址，騙使用者用它登入 Google，再把 tunnel 網址收到的 code 送回 prod 的後端，以那位使用者的身分登入 prod。Dev 用自己的 OAuth client 之後，dev 收到的 code 只能用 dev 的 client secret 換 token，prod 的後端換不到；實測時，開發者把 prod 的後端產生的授權網址裡的 redirect URI 換成 tunnel 網址，Google 顯示 `redirect_uri_mismatch`。另一個做法是讓後端拒絕不屬於自己環境的 `redirect_uri`，但這樣 dev 與 prod 仍共用 OAuth client，每位開發者的 `.env` 都要放 prod 的 client secret，安全也改成取決於後端這段檢查有沒有寫對，所以沒有採用。

## Dev 環境的測試帳號登入

Dev 環境的登入頁多一個按鈕，不經過 Google 授權，直接登入一個綁定假 Google 帳號的測試帳號，讓開發者與 agent 不用真實的 Google 帳號就能在瀏覽器操作要登入才能使用的頁面。這個測試帳號第一次登入時才由後端建立，並照 BILL-R2 開始試用期，所以 dev 的資料庫重建之後也能直接登入。

這個登入方式只能存在於 dev 環境，前端與後端各自擋一次：

- 後端的 `POST /api/account/dev-login` 只在 `ENV` 是 `dev` 時處理 request，其他環境一律回 404，這個檢查在 CSRF 檢查之前執行，所以沒有 CSRF token 的 request 也得到 404。這是唯一的安全邊界：任何人都能直接對 prod 的後端送 request，不會經過前端。
- 前端只在 `import.meta.env.DEV` 是 true 時 render 這個按鈕。Prod 的前端由 Cloudflare Pages 用 `vite build` 產生，這個值在 build 時就是 false，按鈕的程式碼不會進到 prod 的 bundle。

> 設計理由：前端不用 `Env` 判斷網域是不是 `local.taigu.tw` 來決定顯示按鈕，因為那是執行時的判斷，按鈕的程式碼仍會進到 prod 的 bundle，讓人從 bundle 看到這個 endpoint。
