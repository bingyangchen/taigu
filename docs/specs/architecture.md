# 技術架構

## 服務

### Prod 環境

```mermaid
flowchart LR
  browser("瀏覽器") --> cloudflare("Cloudflare")
  cloudflare --> pages("Cloudflare Pages<br/>前端：React、TypeScript")
  cloudflare --> proxy
  subgraph ec2 ["AWS EC2"]
    proxy("reverse-proxy<br/>Nginx") --> api("api-server<br/>Django")
    api --> db[("PostgreSQL")]
    api --> redis[("Redis")]
    scheduler("scheduler<br/>APScheduler") --> db
    scheduler --> redis
  end
```

### Dev 環境

```mermaid
flowchart LR
  browser("瀏覽器") --> proxy
  device("其他裝置") -->|tunnel 開著時| cloud("Cloudflare")
  cloud --> cloudflared
  subgraph local ["開發者的本機"]
    cloudflared("cloudflared") --> proxy
    proxy("reverse-proxy<br/>Nginx") -->|/api| api("api-server<br/>Django")
    proxy -->|/design/| design("design-server<br/>design/ 的草稿")
    proxy -->|其他路徑| frontend("前端的 dev server<br/>React、TypeScript")
    api --> db[("PostgreSQL")]
    api --> redis[("Redis")]
    scheduler("scheduler<br/>APScheduler") --> db
    scheduler --> redis
  end
```

Dev 環境的每個服務都是本機的 container，前端與後端都在 `local.taigu.tw` 這個網域，所以前端的 request 不像 prod 那樣跨網域（cookie 的設定見「登入」）。

#### 從其他裝置連到 Dev 環境

開發者執行 `make tunnel` 時，compose 的 `cloudflared` service 連上開發者在 Cloudflare 建好的 tunnel，Cloudflare 就把 `.env` 的 `TUNNEL_HOST` 這個 `taigu.tw` 子網域收到的 request 轉給 dev 的 reverse proxy。手機這類其他裝置不論用 Wi-Fi 還是行動網路，都能打開這個子網域的網址（以下稱 tunnel 網址），再按登入頁上登入測試帳號的按鈕（見「Dev 環境的測試帳號登入」），或用 Google 帳號登入。

Google 登入與更換綁定的 Google 帳號在 tunnel 網址上也能用，因為 dev 的 OAuth client 登記了 tunnel 網址的 `/login` 與 `/settings/account-binding` 這兩個 redirect URI（見「Dev 與 Prod 用不同的 OAuth Client」）。Google 只接受 OAuth client 事先登記的 redirect URI，所以每位開發者的 `TUNNEL_HOST`，都要由能管理 Taigu 的 Google Cloud 專案的人加進 dev 的 OAuth client。

綠界付款在 tunnel 網址上不能用，因為付款完成後，綠界把瀏覽器帶回 `local.taigu.tw` 底下的網址，其他裝置連不到這個網域。

用過 prod 的 Taigu 的瀏覽器打開 tunnel 網址時，request 會同時帶著 prod 的後端設在 `.taigu.tw` 的 `csrftoken` 與 dev 後端設的 `csrftoken`。實測時，dev 後端收到 prod 的 `csrftoken` 時沿用它的值，所以兩個 cookie 的值相同，登出與登入測試帳號的 request 都通過 CSRF 檢查。

> 設計理由：其他裝置透過 tunnel 連進來，不在 Wi-Fi 下直接連開發者本機的 IP，因為直接連的話，每台裝置都要另外安裝 mkcert 的 CA 並設定 `local.taigu.tw` 的 DNS，而且用行動網路的裝置連不到開發者本機的 IP。

##### 用 Cloudflare Tunnel 開 Tunnel

`make tunnel` 用 Cloudflare Tunnel 的 named tunnel，`cloudflared` service 只靠 `.env` 的 `TUNNEL_TOKEN` 啟動 tunnel。Tunnel 收到 request 之後轉給哪個服務，設定在 Cloudflare 的後台：開發者在後台把 `TUNNEL_HOST` 收到的 request 轉給 `https://reverse-proxy:443`，並打開 Disable TLS certificate verification，因為 cloudflared 不信任簽發 reverse proxy 憑證的 mkcert CA。每位開發者的 tunnel 與子網域都要在 Cloudflare 的後台建立，所以要由能管理 `taigu.tw` 的 Cloudflare 帳號來建。

> 設計理由：Cloudflare Tunnel 每個方案都能用，不另外收費，Cloudflare 的文件也沒有寫傳輸額度，而且 `taigu.tw` 的 DNS 本來就由 Cloudflare 管理，子網域不用另外買。不用 ngrok 的免費方案，因為它有每月的傳輸額度，用完之後 tunnel 就不能用。不用 trycloudflare.com 的 quick tunnel，因為它的網址每次都不同，後端就沒辦法只多接受一個固定的子網域（見「後端只多接受 `TUNNEL_HOST` 這個子網域」）。不用 Tailscale Funnel，因為它有不公開、也不能調整的頻寬上限。

##### Tunnel 網址沒有存取限制

打開 tunnel 網址之前，不用先輸入帳號密碼或用 Google 登入。子網域不加上隨機字串，可以用 `dev.taigu.tw` 這類常見的名稱。

> 設計理由：這是專案負責人的決定，讓開發者在其他裝置上打開網址就能開始測試。代價是 tunnel 開著的期間，知道網址的人都能登入測試帳號，也連得到前端的 Vite dev server、`/design/` 的草稿，以及 `DEBUG` 開啟時 Django 的錯誤頁，所以開發者只在需要時執行 `make tunnel`，用完就執行 `make stop-tunnel` 關掉。網址每次都一樣，而且 `dev.taigu.tw` 這類常見的子網域名稱，別人用子網域字典掃描 `taigu.tw` 就找得到，不必等網址外流。專案負責人接受這個代價。

##### 後端只多接受 `TUNNEL_HOST` 這個子網域

`.env` 沒有設定 `TUNNEL_HOST` 時，`make tunnel` 不會開啟 tunnel。`ENV` 是 `dev` 時，後端在 `ALLOWED_HOSTS` 與 `CSRF_TRUSTED_ORIGINS` 裡只多加上 `TUNNEL_HOST` 這個子網域，因為 cloudflared 轉給 reverse proxy 的 request 保留原本的 `Host` header（用 cloudflared 2026.12.0 實測），後端讀到的 `Host` header 就是 `TUNNEL_HOST`。

> 設計理由：後端只多接受開發者自己的子網域，不接受 `taigu.tw` 底下的所有子網域，因為那樣的話，`taigu.tw` 底下其他網站的頁面也能通過 dev 後端的 CSRF origin 檢查。`TUNNEL_HOST` 是必填，因為子網域設定在 Cloudflare 的後台，`make tunnel` 從 `TUNNEL_TOKEN` 讀不出子網域。

##### Dev 與 Prod 用不同的 OAuth Client

Dev 的 `.env` 填的是 dev 專用的 OAuth client，這個 client 登記 `local.taigu.tw` 與每位開發者的 `TUNNEL_HOST` 的 redirect URI；prod 的 OAuth client 只登記 `taigu.tw` 的 redirect URI。

> 設計理由：後端不檢查前端送來的 `redirect_uri`，只靠 Google 拒絕 OAuth client 沒有登記的網址。如果 prod 的 OAuth client 也登記了 tunnel 網址，能收到 tunnel 網址 request 的人，例如持有 `TUNNEL_TOKEN` 的人，就能向 prod 的後端要一個 redirect URI 是 tunnel 網址的授權網址，騙使用者用它登入 Google，再把 tunnel 網址收到的 code 送回 prod 的後端，以那位使用者的身分登入 prod。Dev 用自己的 OAuth client 之後，dev 收到的 code 只能用 dev 的 client secret 換 token，prod 的後端換不到；實測時，prod 的後端產生的授權網址把 redirect URI 換成 tunnel 網址時，Google 顯示 `redirect_uri_mismatch`。另一個做法是讓後端拒絕不屬於自己環境的 `redirect_uri`，但這樣 dev 與 prod 仍共用 OAuth client，每位開發者的 `.env` 都要放 prod 的 client secret，安全也改成取決於後端這段檢查有沒有寫對，所以沒有採用。

### Scheduler 執行的 Cron Job

scheduler 沒有自己的 cron job 程式：它的 image 以同一個 tag 的 `api-server` image 為基礎，每個 cron job 都執行後端的一個 management command（放在 `api-server/main/<app>/management/commands/`）。所以要知道一個能力的資料由哪些 cron job 處理，要先從 `scheduler/main.py` 找到 command 名稱，再到 `api-server/main/<app>/management/commands/` 讀那個 command。

### 回補股票收盤價

股票收盤價平常只靠平日 15:00 的 cron job 寫入當天的收盤價（MKT-R8），所以保留期間（MKT-R9）延長時，新納入保留期間的那些較早的日期沒有收盤價。`backfill_all_stocks_history` 這個 management command 補上保留期間內缺少的收盤價，要由開發者在 prod 手動執行。

- 資料來源是證交所與櫃買中心依日期查詢全部個股收盤行情的 API，一個 request 取得一個市場一天的收盤價。
- 某個市場在某一天已經有任何一檔股票的收盤價時，command 跳過那個市場的那一天，所以 command 失敗後，開發者可以直接重新執行。
- Command 以 2 秒的間隔送出 request，在 dev 環境實測，回補一年約需 40 分鐘。

### 證券類型的資料來源與回補

證券類型（MKT-R23）存在 `Company` 的 `security_type`，`null` 代表未分類。

> 設計理由：後端只記下每檔股票的證券類型這個事實，不替每一檔股票記下稅率，因為證交稅率是法律依證券類型規定的，修法時也是整類一起改，而且停徵與減半都有起訖日期，修法後同一檔股票不同日期的交易可能適用不同稅率；每檔記一個稅率表達不出日期，修法時還要改上千筆資料。完整討論見 [0015](../plans/archive/0015-securities-tax-rates.md)。

資料來源是證交所的國際證券辨識號碼查詢：後端把股票加進股票清單時，從單一證券的查詢頁讀出證券類型，`backfill_security_types` 則一次下載「本國上市證券」與「本國上櫃證券」兩份一覽表。

股票清單上既有的股票由 `backfill_security_types` 這個 management command 補上證券類型，要由開發者在 prod 手動執行：Command 下載上市與上櫃兩份一覽表，替每一檔 `security_type` 還是 `null` 的股票寫入證券類型，一覽表上找不到的股票（例如已經下市的股票）維持未分類。因為 command 只寫入 `security_type` 還是 `null` 的股票，command 失敗後，開發者可以直接重新執行。

> 設計理由：回補不寫成 Django 的 data migration，因為 migration 也會在 CI 與測試這些不該連外部服務的環境執行。完整討論見 [0015](../plans/archive/0015-securities-tax-rates.md)。

## 部署

```mermaid
flowchart LR
  repo("GitHub 上的 repo") --> pages("Cloudflare Pages<br/>Build 前端並提供網頁")
  repo --> actions("GitHub Actions<br/>Push 到 main 時 build image") --> hub("Docker Hub") --> ec2("AWS EC2<br/>開發者執行 make deploy")
```

因為前端在 Cloudflare Pages build 完就自動上線，後端（`api-server` 與 scheduler 的 container）則要等開發者執行 `make deploy` 才上線，所以前端與後端的新版本不會同時上線，修改 API 或資料庫時，要讓 prod 上的前端在後端部署前後都能正常運作。`make deploy` 先執行 migration 再重啟 container，所以從 migration 完成到 container 重啟之前，舊版的後端會用新的資料庫結構執行，資料庫的修改也要讓舊版的後端正常運作。

### 前端的 Build

前端用 Vite 啟動 dev server 與 build，用 Vitest 執行 unit test。`npm run build` 先用 `tsc` 檢查型別再執行 `vite build`，因為 Vite build 時不檢查型別。Build 出來的檔案放在 `frontend/build/`，這是 Cloudflare Pages 上設定的輸出目錄。

前端的 Node 版本寫在 `frontend/.node-version`，CI 也讀這個檔案，`frontend/Dockerfile` 用的也是同一個版本。Cloudflare Pages 也讀這個檔案：實際部署時，Pages 專案沒有設定環境變數 `NODE_VERSION`，build log 顯示安裝的是這個檔案寫的版本，不是 Cloudflare 的預設版本。`NODE_VERSION` 與 `.node-version` 同時存在時哪一個優先還沒有實測，所以 Pages 專案不設定 `NODE_VERSION`。

前端的 build target 寫在 `vite.config.ts`，是 Chrome 111、Edge 111、Firefox 114、Safari 16.4 與 iOS 16.4 以上的瀏覽器，跟 Vite 8 預設的 build target 相同，所以只能升到 iOS 15 的 iPhone（例如 iPhone 6s、iPhone 7）可能無法使用 Taigu。

> 設計理由：不加上 `@vitejs/plugin-legacy` 支援更舊的瀏覽器，因為它會另外產生附 polyfill 的 bundle，service worker 也要多 precache 這一份。完整討論見 [0010](../plans/archive/0010-frontend-vite-migration.md)。

前端的 SCSS 在有標準 CSS 屬性時只寫標準屬性，由 Autoprefixer 依 build target 的瀏覽器版本補上需要的前綴，例如 Safari 不支援 `user-select`，Autoprefixer 會補上 `-webkit-user-select`。Autoprefixer 的設定寫在 `vite.config.ts` 的 `css.postcss`。

> 設計理由：`vite build` 壓縮 CSS 時也會補前綴，但 dev server 不壓縮 CSS，少了 Autoprefixer，在 iPhone 上開發時看到的畫面會跟正式站不同。在 iOS 26.2 模擬器的 Safari 實測，dev server 的頁面在長按清單時會選取整頁的文字，正式站的 build 不會。不在 SCSS 裡手寫前綴，因為新寫的屬性漏了前綴時，stylelint 抓不到。

### Service Worker 的更新

`vite-plugin-pwa` 把 `frontend/src/service-worker.ts` 另外 build 成 `/service-worker.js`，並把 `frontend/build/` 裡的 `index.html` 與 `assets/` 底下的檔案寫進 service worker 的 precache 清單，不過影片（`.mp4`）不進 precache，service worker 也不 cache 影片，一律向網路取得，因為 Safari 播放影片時用 Range request 分段取得檔案，而 Workbox 預設從 cache 回應整個檔案；影片不需要離線播放，所以不另外加上處理 Range request 的 `workbox-range-requests`。瀏覽器只會用註冊時的網址與 scope 更新已經安裝的 service worker，所以 service worker 的網址要維持 `/service-worker.js`，scope 要維持 `/`。

字型檔（`.woff2`）也不進 precache。前端用的 Chiron GoRound TC 依 `unicode-range` 切成 118 個字型檔，瀏覽器只下載頁面上出現的字所在的檔案。Service worker 在瀏覽器第一次取得某個字型檔時把它存進 `fonts` cache，之後從 cache 回應，所以離線時只有下載過的字型檔可用，其他字以系統字型顯示。

> 設計理由：不把字型檔放進 precache，因為 precache 會在安裝 service worker 時下載全部 118 個字型檔，共約 17 MB，瀏覽器就不能再依 `unicode-range` 只下載頁面用到的字型檔。後台的 chunk 為了避免舊版頁面載入失敗而留在 precache（見「後台」），但字型檔不必留在 precache，因為字型套件升版之後，舊版頁面要求的舊字型檔即使已經不在 Cloudflare Pages 上，也只是這些舊字型檔涵蓋的字改用系統字型顯示。

### 公開頁面的 Prerender

Cloudflare Pages 用 `npm run build` build 前端（這是 Cloudflare Pages 上的設定）。Build 完成後，`postbuild` 執行 `frontend/scripts/prerender.mjs`，用 Vite 的 SSR build 把 `frontend/src/prerender.tsx` build 成在 Node 執行的程式，再用 `renderToString` 產生 `/welcome`、`/privacy-policy`、`/terms-of-service` 三個頁面的內容與 head tag，寫進 `index.html` 的副本，存成 `welcome.html` 這類 HTML 檔。Cloudflare Pages 直接用這些檔案回應這三個網址，其他網址都回 `index.html`（使用者看到的結果見 PUB-R7）。

這三個網址列在 `frontend/src/publicPages.ts`，prerender 依這份清單產生 HTML，`service-worker.ts` 也依這份清單讓 service worker 不用 app shell 回應這三個網址。

> 設計理由：Prerender 用 Vite 的 SSR build 產生 HTML，不用 headless Chrome 擷取 build 出來的頁面，因為 SSR build 與 client build 用同一份 Vite 設定，產生的 class name 與 asset 的網址都相同，而且 build 時不用安裝 Chrome。完整討論見 [0010](../plans/archive/0010-frontend-vite-migration.md)。

這三個頁面在 Node 裡 render，所以頁面與它們 import 的模組在載入與 render 時，都不能讀取 `window`、`localStorage`、IndexedDB 這類只有瀏覽器才有的 API，讀取時 `npm run build` 會失敗。

這三個頁面直接 import 用到的 component，不經過 `frontend/src/components/index.ts`，因為那個檔案會載入 Redux store，而 store 與它 import 的模組載入時會讀取 `localStorage`。

#### 前端接手 Prerender 的 HTML

前端用 `createRoot` render，JavaScript 載入之後重新 render 整頁，取代 prerender 產生的 DOM。

> 設計理由：不用 `hydrateRoot` 沿用 prerender 的 DOM，因為 hydrate 時，prerender 產生的 HTML 與前端在瀏覽器裡第一次 render 的結果要完全相同，而頁面裡有會隨時間改變的內容，例如頁尾用 `new Date().getFullYear()` 算出的年份，跨年之後，build 時算出的年份就與前端算出的不同。代價是前端重新 render 時，歡迎頁已經播過的進場動畫會再播一次。完整討論見 [0010](../plans/archive/0010-frontend-vite-migration.md)。

## 登入

### 登入 Cookie

後端把 JWT 放在 HTTP-only cookie，前端的 JavaScript 讀不到；會修改資料的 request，前端從 CSRF cookie 讀出 CSRF token，放進 header。

Prod 的前端在 `taigu.tw`、後端在 `api.taigu.tw`，dev 環境的兩者都在 `local.taigu.tw`，所以 prod 的 CSRF cookie 設在 `.taigu.tw`，前端才讀得到，放 JWT 的 cookie 則只屬於後端的網域。

### 跨分頁更新 Access Token

登入狀態維持多久，以及 refresh token 的 rotation，見 ACCT-R5 與 ACCT-R6。

Access token 過期時，前端用 refresh token 向後端取得新的 access token，後端同時替換 refresh token。

更新 access token 與更換綁定的 Google 帳號都會修改目前瀏覽器的登入 cookie，因此前端跨分頁協調這兩種操作，同一時間只由一個分頁執行。多個分頁需要更新 access token 時的流程如下圖。

```mermaid
sequenceDiagram
  participant A as 分頁 A
  participant B as 分頁 B
  participant C as 跨分頁協調
  participant S as 後端
  A->>C: 等待執行權
  C-->>A: 取得執行權
  B->>C: 等待執行權
  A->>S: 確認目前登入狀態
  alt 仍需更新 access token
    A->>S: 更新 access token
    S-->>A: 更新登入 cookie
  end
  A->>C: 釋放執行權
  C-->>B: 取得執行權
  B->>S: 確認目前登入狀態
  S-->>B: 登入狀態已由其他分頁更新
  B->>C: 釋放執行權
  A->>S: 使用最新 cookie 與重新組合的 CSRF header 重送原 request
  B->>S: 使用最新 cookie 與重新組合的 CSRF header 重送原 request
```

> 設計理由：多分頁更新 access token 時由前端協調，後端仍依 ACCT-R6 拒絕已失效的 refresh token。不提供允許舊 token 再使用的短暫期間，因為那也會允許遭竊的舊 token 在這段期間繼續使用。後端已發出新的 token，但瀏覽器沒收到回應時，使用者仍可能需要重新登入。完整討論見 [0005](../plans/archive/0005-login-account-fixes.md)。

登入狀態檢查只驗證 access token，不讀取完整帳號資料，也不占用帳號資料讀取的 rate limit。

### CSRF 失敗與重試

後端在 CSRF 檢查失敗時回傳錯誤原因，前端依 ACCT-R16 決定是否重試。取得 CSRF cookie 的 GET 不要求有效的 access token，因此 access token 過期時仍能恢復 refresh request；取得 cookie 不會登入、更換綁定的 Google 帳號或修改帳號資料。被 CSRF middleware 拒絕的 request 不進入原本的 view，也不消耗 OAuth state。

```mermaid
flowchart TD
  send("送出 request") --> result{"結果"}
  result -->|CSRF token 缺少或不一致| recover("取得 CSRF token")
  recover -->|成功| retry("重新組合 header 並重送一次")
  recover -->|失敗| failure("依原操作顯示失敗")
  retry --> after{"結果"}
  after -->|成功| done("完成操作")
  after -->|再次 CSRF 失敗| failure
  after -->|確認登入失效| cleanup("依 ACCT-R5 處理")
  result -->|來源失敗或其他 CSRF 原因| failure
  result -->|成功| done
```

### 更換綁定的 Google 帳號時替換 Refresh Token Family

更換綁定的 Google 帳號時，後端在同一個資料庫 transaction 內更新帳號資料、撤銷目前 refresh token 的舊 family，並建立沿用舊 family 到期時間的新 family。其他瀏覽器的 family 不變，access token 的驗證方式也不變。

> 設計理由：更換綁定的 Google 帳號時建立新的 family，舊 family 的 token 再被使用時只影響已作廢的舊 family，避免連帶撤銷新 family 的 refresh token。其他裝置的登出屬於另一個功能，不在更換綁定的 Google 帳號時加入。完整討論見 [0005](../plans/archive/0005-login-account-fixes.md)。

### 登入後的返回網址

前端把登入後要返回的網址與儲存當下的時間存進原分頁的 sessionStorage。前端依 ACCT-R3 判定能否使用，先移除紀錄再換頁。前端載入時會清除舊版存在 localStorage、沒有期限的返回網址，不把舊紀錄轉成新的有效紀錄。

### 開啟要登入才能使用的頁面時確認登入狀態

ACCT-R3 裡要登入才能使用的頁面，都放在同一個 layout route 底下，前端用這個 route 的 loader（`frontend/src/utils/loginCheck.ts` 的 `requireLogin`）讀取帳號資料，確認登入狀態，等 loader 結束之後才畫出底下的頁面。等待期間的畫面依以下規則決定：

- 整頁載入時，例如開啟 Taigu 或重新整理頁面，畫面顯示 `LoadingScreen`，沒有網路或連不上後端時依 ACCT-R18 顯示。之後換成頁面自己顯示的 `LoadingScreen` 時，例如儀表板讀取交易紀錄時，前端讓 `LoadingScreen` 的動畫從原本的進度接著播放。
- 從登入頁、歡迎頁這類不需要登入的頁面換過來時，畫面也顯示 `LoadingScreen`，沒有網路或連不上後端時依 ACCT-R18 顯示。

  > 設計理由：從不需要登入的頁面換過來時也顯示 `LoadingScreen`，不照 React Router 的預設停在原本的頁面，因為從歡迎頁換到前台時，`LoadingScreen` 會從確認登入一路接到 `Main` 讀取開頁資料，畫面不會先停在歡迎頁再跳出 `LoadingScreen`；連不上後端時，使用者也不會在原本的頁面等 10 秒都沒有任何回應。完整討論見 [0013](../plans/archive/0013-offline-screen.md)。

前端依讀取帳號資料的結果處理：

- 讀到帳號資料時，畫出頁面。
- 後端回 401 時，前端依 ACCT-R5 把畫面換到歡迎頁，並且取代瀏覽紀錄裡原本開啟的網址，所以使用者按上一頁時不會再開啟那個頁面。
- 其他失敗時，畫面依 ACCT-R18 顯示，不畫出頁面。前端無法開始讀取帳號資料時，例如 service worker 沒有確認支援帳號資料隔離（見「Service Worker 的帳號資料隔離」），畫面跟讀取失敗時一樣依 ACCT-R18 顯示，只是使用者點「重試」時，前端重新載入整頁。

整頁載入時，`LoginCheckScreen`（依 ACCT-R18 的狀態顯示 `LoadingScreen` 的元件）是這個 layout route 的 `HydrateFallback`；從不需要登入的頁面換過來時，React Router 不會畫出 `HydrateFallback`，所以 loader 還在確認登入時，root route 的 element（`LoginCheckLayout`）會把 `LoginCheckScreen` 疊在原本的頁面上。

前端依 `Api` 在 `fetch` 本身失敗時丟出的 `ConnectionError` 判斷 ACCT-R18 的「連不上後端」，後端回了表示錯誤的 status code 時不算。

ACCT-R18 的畫面要靠 service worker 與 precache 才會出現：瀏覽器清掉 service worker 與 precache 時（例如 Safari 清除網站資料），使用者沒有網路時開啟 Taigu，會看到瀏覽器自己的離線頁面。

#### 換頁時不重新確認登入狀態

使用者在要登入才能使用的頁面之間切換時，前端不會重新執行 layout route 的 loader。

> 設計理由：使用者已經在要登入才能使用的頁面裡時，頁面送出的 request 收到 401，前端就會依 ACCT-R5 處理登入失效，所以換頁時再執行 loader 只會讓每次換頁多等一次 request。

#### 頁面使用 Loader 讀到的帳號資料

前台（`Main`）或後台掛載時，store 裡已經有帳號資料的話，前端直接使用這份資料，例如前台用它讀取交易紀錄，後台用它判斷使用者是不是 superuser。接著前端在背景重新讀取一次帳號資料，不過在後台，只有使用者是 superuser 時才重新讀取。

> 設計理由：前端沒有在 loader 剛讀過帳號資料時讓頁面跳過重新讀取，因為前端得另外記錄帳號資料是不是剛由 loader 讀到的，而背景多讀的這一次不會讓使用者多等。

#### 換到歡迎頁時不重新載入整頁

前端在 loader 確認未登入時，用 React Router 換到歡迎頁，不重新載入整頁。不過前端在頁面畫出來之後才確認登入已失效時（ACCT-R5），會重新載入整頁，換到歡迎頁。

> 設計理由：前端在 loader 確認未登入時不必重新載入整頁，因為這時頁面還沒讀取任何帳號資料，而且前端清除帳號資料時，Redux store 也會回到初始狀態。

### 跨分頁清除帳號資料

主動登出與登入失效時的清除規則見 ACCT-R17。登入時，前端也會清除殘留的舊帳號資料，並保留原分頁有效的返回紀錄。這些操作共用以下跨分頁清除機制。

前端會一併清除 IndexedDB、localStorage、sessionStorage、service worker cache 與記憶體中的帳號資料，避免仍開著的分頁把舊資料重新寫回。

前端在送出 request、重試、處理回應與寫入交易紀錄前檢查登入版本，並透過 Redux 忽略清除前開始的非同步操作結果。跨分頁清除與失敗後接手的流程如下：

```mermaid
sequenceDiagram
  participant A as 執行清除的分頁
  participant B as 其他分頁
  participant L as 清除用的 Web Lock
  participant S as localStorage
  A->>L: 等待清除鎖
  L-->>A: 取得清除鎖
  A->>S: 設定待清除標記並更新登入版本
  S-->>B: 通知登入版本已改變
  B->>B: 重新載入登入頁
  B->>L: 等待同一輪清除
  alt 原分頁完成清除
    A->>A: 清除帳號資料
    A->>S: 移除待清除標記
    A->>L: 釋放清除鎖
    L-->>B: 取得清除鎖
    B->>S: 確認已沒有待清除標記
    B->>L: 釋放鎖並繼續讀寫
  else 原分頁關閉或清除失敗
    A-->>L: 釋放清除鎖
    L-->>B: 取得清除鎖
    B->>S: 讀取待清除標記與既有登入版本
    B->>B: 沿用既有版本完成剩餘清除
    B->>S: 移除待清除標記
    B->>L: 釋放鎖並繼續讀寫
  end
```

### Service Worker 的帳號資料隔離

前端送出 API request 前，依下圖確認目前的 service worker 是否支援帳號資料隔離：

```mermaid
flowchart TD
  check{"目前有 service worker 嗎？"}
  check -->|沒有| send("前端向後端送出 request")
  check -->|有| confirm("前端詢問是否支援帳號資料隔離")
  confirm -->|2 秒內確認支援| send
  confirm -->|2 秒內未確認支援| stop("前端停止操作並提示重新整理")
```

支援帳號資料隔離的 service worker 收到清除通知後，依下圖完成清除：

```mermaid
sequenceDiagram
  participant F as 執行清除的分頁
  participant W as Service Worker
  participant P as 其他分頁
  F->>W: 通知清除帳號資料
  W->>P: 重新開啟登入頁
  W->>W: 清除 API cache
  alt 確認清除完成
    W-->>F: 回覆清除完成
  else 未確認清除完成
    F->>F: 保留待清除標記並停止操作
  end
```

新版 service worker 使用獨立名稱的 API cache，不讀取舊 worker 可能繼續寫入的 cache。前端為可放入 API cache 的 GET request 加上 `_account_session` 查詢參數，以登入版本區分 cache key；後端忽略這個參數。即使舊回應在清除後才完成寫入，新登入的 request 也不會讀到舊版本的 key。

### 分頁儲存與版本相容性

前端將返回網址存在 sessionStorage，保留 path、query string 與最初記住網址的時間。[瀏覽器文件](https://developer.mozilla.org/en-US/docs/Web/API/Window/sessionStorage) 說明頁面還原可能保留 sessionStorage，有 opener 的新分頁也可能取得一份副本。因此前端接受瀏覽器還原或複製分頁時帶回的紀錄，仍依 ACCT-R3 的原期限判定；一般另開分頁不共用紀錄。在 Chromium 156 實測，一般新分頁不共用返回紀錄，有 opener 的新分頁則取得相同的網址與原始時間。

跨分頁協調使用同源的 Web Locks API；沒有使用新版協調機制的舊頁面不會遵守這把鎖，因此與舊版頁面並存時仍可能觸發 ACCT-R6。瀏覽器未提供 Web Locks API 時，前端停止需要鎖的操作，避免在無法協調時送出並行的 access token 更新 request。

### Google 授權

登入（ACCT-R1）與更換綁定的 Google 帳號（ACCT-R11）的 request 照下圖的順序處理，授權要通過的檢查見 ACCT-R12：

```mermaid
sequenceDiagram
  participant B as 前端
  participant A as 後端
  participant G as Google
  B->>A: 開始 Google 授權
  A-->>B: 回傳 Google 的授權網址，並把 state 與 code verifier 存進簽章的 cookie
  B->>G: 開啟授權網址
  G-->>B: 使用者同意授權之後，帶著 code 與 state 回到 Taigu
  B->>A: 送出 code 與 state，並帶上 cookie
  opt 更換綁定的 Google 帳號時 access token 已經過期
    A-->>B: 回 401，不刪除 cookie
    B->>A: 更新 access token 之後，重送同一個 request
  end
  alt state 跟 cookie 裡的不一致，或沒有 cookie
    A-->>B: 回 400 與 ACCT-R13 的錯誤提示
  else state 一致
    A->>A: 刪除 cookie
    A->>G: 用 code 與 code verifier 換 token
    alt Google 接受授權結果
      G-->>A: 回傳 ID token
      A-->>B: 完成登入或更換綁定的 Google 帳號
    else Google 不接受授權結果，或連不上 Google
      A-->>B: 回 400 或 502 與 ACCT-R13 的錯誤提示
    end
  end
```

放 `state` 與 PKCE 的 code verifier 的 cookie 由 Django 的 `SECRET_KEY` 簽章，而且是 HTTP-only，只屬於後端的網域，SameSite 是 `Strict`；cookie 的期限，以及同一個瀏覽器開始好幾次授權時哪一次能通過檢查，見 ACCT-R12。

> 設計理由：`state` 與 code verifier 存在後端簽章的 cookie，而不是 Django session 或前端的 sessionStorage。不用 Django session，是因為後端用 JWT cookie 維持登入，沒有用 Django session，存進 Django session 的話，每次開始授權都要在資料庫寫一筆 session，還要另外清掉過期的 session；不存在前端的 sessionStorage、由前端比對 `state`，是因為這樣後端仍然會拿任何送來的 `code` 去換 token，而且 code verifier 會變成 JavaScript 讀得到的值。完整討論見 [0001](../plans/archive/0001-oauth-state-check.md)。

授權沒有完成時，後端把 ACCT-R13 的錯誤提示放在回應的 `message`，前端把 `message` 顯示成錯誤提示。回應的 status code 依原因而不同：

- 沒通過 `state` 的檢查、Google 不接受授權結果，或無法確認 ID token 真的來自 Google 時，後端回 400。
- 連不上 Google 或 Google 回 5xx 時，後端回 502。
- Google 的 token endpoint 回 `invalid_grant` 以外的錯誤（例如 client secret 錯誤時的 `invalid_client`）時，後端不處理這些錯誤，request 會得到 500，因為這些錯誤代表後端的設定有問題，不是這次授權的問題。

上面這些授權失敗都不能回 401 或 403，因為前端收到 401 時會先更新 access token，403 則保留給 CSRF 檢查失敗，由 ACCT-R16 處理。Google 帶回的 `error` 只由前端處理，不會送到後端。

這個流程依賴下面這些 Google 與瀏覽器的行為：

- Google 接受 web application 類型、帶 client secret 的 OAuth client 使用 PKCE。在桌面 Chrome 用真實的 Google 帳號實測，後端帶著 code verifier 換到了 token。
- 頁面從 Google 被帶回 Taigu 之後，前端送給後端的 request 仍帶著頁面換到其他網站之前存下、SameSite 為 `Strict` 的 cookie（在桌面 Chrome 與 Playwright 1.64 的 Chromium 實測）。Prod 的前端與後端分別在 `taigu.tw` 與 `api.taigu.tw`，屬於同一個 site，所以 SameSite 的規則跟 dev 環境一樣。
- 使用者在 Google 的畫面取消授權時，Google 帶回 Taigu 的網址有 `error=access_denied` 與 `state`，沒有 `code`（在桌面 Chrome 實測）。依 [Google 的文件](https://developers.google.com/identity/protocols/oauth2/web-server)，其他錯誤（例如 `redirect_uri_mismatch`、`admin_policy_enforced`）顯示在 Google 自己的錯誤頁，不會帶回 Taigu。

### Dev 環境的測試帳號登入

Dev 環境的登入頁多一個按鈕，不經過 Google 授權，直接登入一個綁定假 Google 帳號的測試帳號，讓開發者與 agent 不用真實的 Google 帳號就能在瀏覽器操作要登入才能使用的頁面。這個測試帳號第一次登入時才由後端建立，並照 BILL-R2 開始試用期，所以 dev 的資料庫重建之後也能直接登入。

這個登入方式只能存在於 dev 環境，前端與後端各自擋一次：

- 後端的 `POST /api/account/dev-login` 只在 `ENV` 是 `dev` 時處理 request，其他環境一律回 404，這個檢查在 CSRF 檢查之前執行，所以沒有 CSRF token 的 request 也得到 404。這是唯一的安全邊界：任何人都能直接對 prod 的後端送 request，不會經過前端。
- 前端只在 `import.meta.env.DEV` 是 true 時 render 這個按鈕。Prod 的前端由 Cloudflare Pages 用 `vite build` 產生，這個值在 build 時就是 false，按鈕的程式碼不會進到 prod 的 bundle。

> 設計理由：前端不用 `Env` 判斷網域是不是 `local.taigu.tw` 來決定顯示按鈕，因為那是執行時的判斷，按鈕的程式碼仍會進到 prod 的 bundle，讓人從 bundle 看到這個 endpoint。

### 需要登入的 Endpoint 的 Rate Limit

需要登入的 endpoint 都先確認登入狀態，再套用 rate limit，所以未登入的 request 在確認登入狀態時就得到 401，不會用掉 rate limit 的額度。

> 設計理由：Rate limit 把所有未登入的 request 算在同一個 key，所以 rate limit 放在確認登入狀態之前的話，access token 過期的 request 會跟其他未登入的 request 共用額度，剛好有其他未登入的 request 用完額度時，這個 request 會得到 429，前端也不會更新 access token 再重送。沒有改成在遇到未登入的 request 時用 IP 當 key，因為同一個 IP 後面的使用者（例如同一個公司網路裡的人）仍會共用 rate limit 的額度，而且 access token 過期的 request 會先用掉一次額度、得到 401，更新 access token 之後重送時再用一次。完整討論見 [0001](../plans/archive/0001-oauth-state-check.md)。

## 前端

- 持股與投資績效由前端計算，後端不存這些結果。逐筆累計交易紀錄的部分，例如庫存與投入成本，在 Web Worker（`frontend/src/workers/tradeRecordWorker.ts`）裡算；其他數字，例如市值、年化報酬率與已實現損益（PERF-R12、PERF-R13），由各頁面在主執行緒用 Web Worker 的結果算出。
- 庫存與持股的判斷有三份實作，HOLD-R1 或 HOLD-R2 改變時，三份都要跟著改：
  - `frontend/src/workers/tradeRecordWorker.ts`：前端各頁面的庫存與持股。
  - `frontend/src/workers/histogramChartWorker.ts`：個股詳情頁的「庫存分佈」（STOCK-R7），從交易紀錄另外算一次庫存。
  - `api-server/main/billing/services/entitlements.py`：後端為了 BILL-R6 的持股檔數額度，判斷哪些股票是持股。
- 交易紀錄存在瀏覽器的 IndexedDB。後端用 `DataChangeLog` 記錄使用者每次新增、修改或刪除交易紀錄，前端記下最後同步到的 revision，之後只向後端要這個 revision 之後變動的紀錄。大盤指數的歷史收盤指數也存在 IndexedDB，前端只向後端要最新一筆之後的資料。
- 歷史收盤指數使用交易所日期。舊版曾依瀏覽器時區換算日期，寫入 IndexedDB。新版使用新的 key 前綴，從後端重新取得資料，讓新舊版分頁可各自讀寫歷史行情。IndexedDB 無法讀寫時，前端仍可使用後端回應。
- 大盤指數頁會並行查詢加權指數與櫃買指數的歷史收盤指數，並分別記錄查詢狀態。歷史查詢每秒補回 2 筆 rate limit 額度，單一帳號最多累積 4 筆，讓兩個分頁可以各查兩個市場。
- 盤中行情回應的 `dates` 欄位提供各指數的行情日期，`date` 欄位保留給舊版前端。新版前端依 MKT-R14 與 MKT-R15 使用這些日期。
- Service worker 先向後端查詢大盤指數的盤中行情或歷史收盤指數。網路請求失敗且有可用的 API cache 時，service worker 會在回應加上 `X-Taigu-Cache-Fallback`，前端據此把這次查詢當作失敗（見 MKT-R13、MKT-R14）。畫面已有盤中行情時，前端分別比較各指數的行情日期與最後一筆的時間，只採用比畫面上更新的 cache 資料。
- 前端新增、修改或刪除資料時都要連上後端。IndexedDB 讓前端只向後端讀取有變動的交易紀錄與歷史收盤指數（見這一節的第一項）；service worker 的 API cache 對 `frontend/src/utils/cache.ts` 的 `API_CACHE_PATHS` 列出的 API 先向後端讀取，request 因連線失敗結束，或後端（大盤指數以外的 API）超過 3 秒才回應時，改用上次的回應，例如 REC-R19 的現金股利紀錄與 MKT-R13 的大盤指數。兩者都不是為了讓 Taigu 離線可用：沒有網路時畫面依 ACCT-R18 顯示，所以使用者不會在沒有網路時修改資料，也就不會跟後端上的資料衝突。

  > 設計理由：做了 ACCT-R18 之後仍保留 service worker 的 API cache，因為前端讀到帳號資料之後，後端仍可能回應太慢，前端也可能連不上後端，這時 API cache 讓前端先顯示上次存下的現金股利紀錄（REC-R19），大盤指數也依 MKT-R13 顯示上次的行情。完整討論見 [0013](../plans/archive/0013-offline-screen.md)。
- 窄版的 `Main`（編輯頁以外的頁面）與 `Settings` 用整頁捲動：前端在窄版替 `body` 加上 `main-page-document-scroll` 或 `settings-page-document-scroll`，可用畫面跨過窄版與寬版的分界時，前端也跟著加上或拿掉這兩個 class。寬版的捲動容器是 `Main` 的 `<main>`，不過可用寬度至少 960px 時，捲動容器改成側邊欄旁的內容區；`Main.module.scss` 設定 `overflow`，以及 `Main.tsx` 存下與還原捲動位置時，都依這幾個條件選捲動容器。頁面自己的捲動容器（標了 `data-page-scroll` 的元素，例如歷史紀錄頁的列表）什麼時候捲動由各頁的樣式決定，不捲動時樣式讓它的 `overflow-y` 維持 `visible`，`Main.tsx` 依這個值判斷要不要把它當成捲動容器。
- `Main` 把發布到 Redux 的 `scrollTop` 限制在 0 到可捲動的最大值之間，因為 Safari 回彈時捲動位置會超過最大值，`ScrollAwareFloatingControls` 會把回彈的後半段當成往上捲，讓搜尋框浮出。
- `Main` 還原捲動位置時，例如使用者按上一頁回到前一個頁面時，把 `isScrollTopRestored` 設成 true，使用者捲動時設成 false。`isScrollTopRestored` 是 true 時，`ScrollAwareFloatingControls` 清掉之前累計的捲動方向與距離，從搜尋框在原位的狀態重新判斷搜尋框要留在原位、收起還是浮出，所以搜尋框的狀態跟使用者從頁面頂端捲到這個位置時一樣。

  > 設計理由：還原捲動位置時，頁面從前一頁的捲動位置直接跳到這一頁的位置，如果 `ScrollAwareFloatingControls` 把這次跳躍算成捲動，或沿用跳躍之前搜尋框的狀態，搜尋框收起或浮出就會取決於使用者在前一頁捲得多深。

- 側邊欄的「新增」與「搜尋」開啟的視窗由 `Main` 管理，不放在 `MainSideBar`。

  > 設計理由：可用畫面跨到窄版時側邊欄會消失，所以這些視窗如果放在 `MainSideBar` 裡，就會跟著關掉，使用者填好的內容也一起丟掉。

- `frontend/src/index.tsx` 在有 VirtualKeyboard API 的瀏覽器（例如 Android Chrome）把 `navigator.virtualKeyboard.overlaysContent` 設成 `true`，這時螢幕鍵盤蓋在頁面上，`visualViewport` 的高度不會變，所以安裝提示在這些瀏覽器改讀 `navigator.virtualKeyboard.boundingRect`，bottom sheet、視窗與表單的樣式用 `env(keyboard-inset-height)`。只讀 `visualViewport` 的 `useKeyboardViewport` 在這些瀏覽器判斷不到鍵盤，所以窄版編輯頁固定在鍵盤上方的處理，以及 ACCT-R18 在鍵盤開著時收起提示，在這些瀏覽器都不會作用。
- App 的頁面，也就是 `Main`、設定頁與管理後台，依以下規則顯示瀏覽器的選單：
  - 使用者在 Safari 長按這些頁面裡的連結與圖片時，不會出現預覽與選單。從頁面開啟的視窗、bottom sheet 與 toast 裡的連結與圖片也一樣，例如儀表板的卡片、導覽列的項目與安裝提示的 App 圖示。
  - 使用者在其他瀏覽器按右鍵或長按這些連結與圖片時，也不會出現選單。
  - 使用者長按或按右鍵可以選取的文字時，例如文字欄位裡的文字與綁定帳號頁的 email，仍會出現複製與貼上的選單。
  - 歡迎頁、登入頁、法律頁面與找不到頁面不在 app 裡，保留瀏覽器原本的選單。

  > 設計理由：只在 app 的頁面關掉選單，因為 app 裡的連結是卡片、導覽列這類操作介面，使用者長按或按右鍵時，跟使用原生 App 時一樣，預期的不是瀏覽器的連結選單，要在新分頁開啟時仍可以按著 Cmd 或 Ctrl 點擊；而歡迎頁與法律頁面上的連結是一般的網頁連結，訪客可能想用選單複製網址或 email。
- App 的頁面開著時，前端用 `body` 上的 `app-page` class 設定 `-webkit-touch-callout: none` 來關掉 Safari 的選單，並用掛在 `document` 上的 listener 取消 `contextmenu` 事件，但事件目標的 `user-select` 不是 `none` 時不取消。視窗、bottom sheet 與 toast 畫在 `#root` 外面，但仍在 `body` 裡，所以會繼承 `body` 的樣式，它們的事件也會傳到 `document`。

  > 設計理由：`app-page` class 加在 `body` 上、取消 `contextmenu` 事件的 listener 掛在 `document` 上，而不是個別元件或頁面的根元素上，因為 app 裡每個連結都要關掉選單，在每個元件各自設定時，之後新增的連結可能沒有設定到；而且畫在 `#root` 外面的元素不會繼承頁面根元素的樣式，管理後台的離線提示，以及檢查權限時的載入中與載入失敗畫面，也不在後台頁面的根元素裡，所以設在頁面的根元素上時，這些地方仍會出現選單。
- 窄版的 `Main` 依以下規則替 `body` 加上 class，並設定 `body` 的背景：
  - `shouldUseWhiteMobileShell` 成立時加上 `main-page-white-shell-scroll`，背景是 `--color-bg-page`。
  - `shouldUseSurfaceMobileShell` 成立時加上 `main-page-surface-shell-scroll`，背景是 `--color-bg-surface`。
  - `shouldUseWhiteMobileShell` 與 `shouldUseSurfaceMobileShell` 都不成立時加上 `main-page-gradient-scroll`，背景色隨整頁的捲動進度，從窄版儀表板漸層頂端的顏色（`--color-bg-shell-narrow-top`）漸漸變成底端的顏色（`--color-bg-shell-narrow-bottom`）。

    這個變化用 CSS 的 scroll-driven animation（`animation-timeline: scroll(root)`）做，不支援 scroll-driven animation 的瀏覽器（例如 iOS 26 以前的 Safari）背景維持頂端的顏色。

  背景是 `--color-bg-page` 的頁面都要讓 `shouldUseWhiteMobileShell` 成立，背景是 `--color-bg-surface` 的頁面（目前只有收益分析頁）都要讓 `shouldUseSurfaceMobileShell` 成立，狀態列才會和頁面同色，因為加到主畫面的網頁 App 的狀態列顯示的是 `body` 的背景色，不是 `theme-color`，也不是頁面外框元素的背景色（在 iOS 26.2 模擬器實測）。

  > 設計理由：`main-page-gradient-scroll` 的背景色跟著捲動進度變，因為頁面捲到頂端或底端再往外拉時，Safari 在露出的空白只畫 `body` 的背景色，不畫元素的背景圖與 `box-shadow`（在 iOS 26.2 模擬器的 Safari 與網頁 App 實測）；背景色如果固定是漸層頂端的顏色，捲到底再往上拉時，漸層底端的顏色下面會露出頂端的顏色。
  >
  > 在網頁 App 裡，狀態列與往外拉時露出的空白都顯示 `body` 的背景色，所以前端只能在兩件事之間選一件：讓狀態列跟底下的內容同色，或讓往外拉時露出的空白接上漸層底端。前端在網頁 App 裡也讓 `body` 的背景色跟著捲動進度變，讓往外拉時露出的空白接上漸層底端，不改用畫面頂端那一點在漸層上的顏色（`view()`），因為實測時狀態列雖然跟底下的內容同色，捲到底再往上拉時，漸層底端的顏色下面卻露出一段偏藍的畫面頂端那一點的顏色，接縫很明顯。
  >
  > 這個做法有兩個代價：
  >
  > - 網頁 App 的狀態列是漸層在捲動進度那一點的顏色，狀態列底下的頁面內容卻是漸層在內容所在位置的顏色，所以往下捲之後，狀態列比底下的內容更接近漸層底端的顏色，頁面越短差得越多。例如頁面約 1.2 個畫面高時，捲到底的狀態列是漸層底端的顏色，底下的內容卻接近漸層頂端的顏色。
  > - 頁面短到不能捲動時，scroll-driven animation 不作用，背景維持頂端的顏色，所以往上拉時底下露出的仍是頂端的顏色。
  >
  > 前端沒有替不支援 scroll-driven animation 的瀏覽器另外用 JavaScript 隨捲動進度改 `body` 的背景色，因為這些瀏覽器的背景維持漸層頂端的顏色，跟 `main-page-gradient-scroll` 的背景色還沒隨捲動進度變色時一樣。

Redux 只存交易紀錄的手續費總和，前端每次讀取淨手續費（見 FEE-R1）時，才用這個總和減掉手續費折讓的總和算出來。

### 安裝 Taigu

前端只在一處接收瀏覽器的 `beforeinstallprompt` 事件，安裝提示、設定頁與歡迎頁共用這個事件，並用這個事件的 `prompt()` 叫出安裝視窗。

`manifest.json` 的 `id` 是 `/`。

> 設計理由：`navigator.install()` 要求 manifest 有 `id`，所以先設好 `id`，之後改用 `navigator.install()` 時就不用再改 manifest；`/` 跟沒有 `id` 時瀏覽器用 `start_url` 算出來的值相同，所以已經安裝的 PWA 不受影響。

### 頁面的 Head

每個頁面用 `PageMeta`（`frontend/src/components/PageMeta/PageMeta.tsx`）render React 19 原生的 `<title>`、`<meta>`、`<link>`，React 把這些 tag 放進 head，換到其他頁面時移除舊頁面的 tag。Prerender 也用這些頁面產生 HTML 裡的 head tag，所以頁面的 metadata 只寫在頁面裡。

> 設計理由：Metadata 不抽成頁面與 prerender 共用的常數，因為以後新增公開頁面時，要記得同時把 metadata 登記到 prerender。也不用 `react-helmet-async`，因為要改寫全部用到 `PageMeta` 的頁面，以後升級 React 時也要等這個套件支援新版。完整討論見 [0010](../plans/archive/0010-frontend-vite-migration.md)。

#### 前端啟動時移除預設的 Head Tag

`index.html` 的 head 裡寫著歡迎頁版本的頁面標題、頁面說明、canonical 與分享預覽的 tag（PUB-R7）。前端在第一次 render 之前，移除 head 裡 `PageMeta` 會 render 的每一種 tag（`PageMeta.tsx` 的 `PAGE_META_TAGS`），所以每個頁面都要用 `PageMeta` 寫出頁面標題。Prerender 產生的 HTML 也一樣，前端先移除這幾種 tag，再由 React 插入頁面用 `PageMeta` 寫的 tag。

> 設計理由：`index.html` 要保留預設的 tag，因為不執行 JavaScript 的 client 抓取非公開頁面的網址時，要讀到歡迎頁的版本（PUB-R7）；前端要在第一次 render 之前移除這些 tag，因為 React 不會取代既有的同名 tag：以 React 19.3 實測，head 裡已經有 canonical 時，React 把自己的 canonical 加在 head 的最後面，head 裡就有兩個 canonical。不在預設的 tag 加上標記、等 React 插入同名的 tag 之後再移除，因為第一次 render 之前移除就能讓 head 裡只有一組 tag，不用另外判斷 React 插入了哪些 tag。完整討論見 [0010](../plans/archive/0010-frontend-vite-migration.md)。

### 交易紀錄、現金股利紀錄、買賣計畫與手續費折讓的編輯器

交易紀錄、現金股利紀錄、買賣計畫與手續費折讓的編輯器（`frontend/src/components/TradeRecordEditor/`、`CashDividendRecordEditor/`、`TradePlanEditor/`、`HandlingFeeDiscountEditor/`）共用 `frontend/src/components/RecordEditor/` 的段落、日期欄位、金額摘要與完成畫面。交易紀錄、現金股利紀錄與買賣計畫的編輯器的「股票」欄位都是 `StockPicker`，MKT-R20 的處理寫在 `StockPicker` 裡面。

- REC-R22 到 REC-R24 用到的庫存股數、「持股」與「最近記過」列出的股票，以及累計現金股利，前端都從 Redux 裡已經載入的交易紀錄與現金股利紀錄算出，不另外向後端要。REC-R23 的「前端還沒載入完使用者的紀錄」，指的是 slice 的 `hasLoaded` 還是 false 的時候。
- REC-R25 的昨收價是 `current-stock-info` 回應的 `close` 減去 `fluct_price`；使用者選好股票時，前端向後端要這檔股票的價格。
- REC-R3 的證交稅率表寫在前端的程式碼裡，交易紀錄與買賣計畫的編輯器（PLAN-R7）共用同一個試算函式；前端從後端的股票資料拿到每檔股票的證券類型（MKT-R23）。

  > 設計理由：稅率表放在前端的程式碼，不放在資料庫，也不由後端計算。預設手續費是使用者在編輯器裡打字時同步算出來的試算值，後端不計算也不驗證手續費，放在後端就得每改一個欄位問一次後端，或把規則再傳給前端；稅率表只在修法時才改，改了要有測試、經過 review 再上線，放在資料庫反而要另做管理介面。完整討論見 [0015](../plans/archive/0015-securities-tax-rates.md)。

- 在搜尋框與窄版的編輯頁，使用者拖動頁面時，`frontend/src/utils/useDismissKeyboardOnDrag.ts` 讓有焦點的欄位失去焦點，收起鍵盤。不過從加了 `data-keyboard-field` 的元素裡、欄位以外的地方開始的拖動不收起鍵盤：`StockPicker` 把這個屬性加在包住欄位與清單的元素上，因為欄位失去焦點時清單會關掉，使用者就不能捲動清單找股票；`SearchKeywordInput` 加在包住搜尋框與清除按鈕的元素上。
- 成交股數上次用的單位存在 localStorage 的 `record_editor_quantity_unit`，不過這個單位是這個瀏覽器的設定、不是帳號資料，所以登出時不清除。
- 後端回額度不足時，前端先關掉最先開啟、而且沒有設定 `staysOpenOnQuotaExceeded` 的視窗，再顯示 `PlanUpsellModal`（見 BILL-R9）；交易紀錄、現金股利紀錄、買賣計畫與手續費折讓的編輯器視窗都設定了 `staysOpenOnQuotaExceeded`（REC-R7、PLAN-R5；手續費折讓不受額度限制，見 FEE-R13）。使用者在 `PlanUpsellModal` 點「查看 Standard 方案」時，前端關掉所有視窗再換頁，編輯器這時不顯示「捨棄變更？」。

### 確認視窗與上一頁

前端在視窗（`Modal`）或 bottom sheet 開啟時，各自在瀏覽紀錄加上一筆；使用者按上一頁離開這一筆時，前端照視窗的取消按鈕或 bottom sheet 的關閉處理。處理後視窗仍開著時（例如編輯器先顯示「捨棄變更？」確認視窗），前端再加回這一筆，讓使用者下一次按上一頁時仍先由這個視窗處理。

前端不替開在編輯器、bottom sheet 或編輯頁上方的確認視窗（`manageHistory={false}` 的 `Modal`，例如「捨棄變更？」與從編輯器開啟的刪除確認）另外加一筆，而是用 React Router 的 `useBlocker` 攔下上一頁：Router 先把網址退回原本的那一筆，前端再照確認視窗的取消按鈕處理，所以下面的編輯器或頁面不會收到這次上一頁。使用者按下確認視窗的送出按鈕之後，前端就不再攔，因為在窄版的編輯頁選「捨棄變更」時，前端會用上一頁回到開啟編輯頁之前的頁面。`useBlocker` 只在 data router 裡能用，所以測試要用 `frontend/src/testing/router.tsx` 的 `TestRouter`，不能用 `MemoryRouter`。

> 設計理由：前端不替確認視窗另外加一筆瀏覽紀錄，因為如果加了，確認視窗跟下面的編輯器同時關閉時（例如使用者按「捨棄變更」），兩者都要退回自己加的那一筆，但編輯器關閉時網址還停在確認視窗加的那一筆，前端只退得回一筆，瀏覽紀錄裡會多留一筆。

前端在 Router 初始化之前，用 `replaceState` 從網址拿掉視窗加上的 `##`、加號選單的 `#@` 與底部操作選單的 `#!`，保留路徑、查詢參數、history state 與其他網址片段，而且只在初始化時拿掉，不影響操作中開啟的視窗與選單。因為瀏覽器重新載入頁面時（例如從綠界的付款頁按上一頁回到方案頁），網址還帶著這些片段，下一個開啟的視窗再加上 `##` 時，新的瀏覽紀錄跟目前的網址相同，設定頁與 `Main` 會從這筆重複的紀錄往回退，視窗一開啟就關閉。

### 圖表

前端的 ECharts 圖表一律透過 `Chart`（`frontend/src/components/Chart/`）render，不直接使用 `echarts-for-react`，因為 `Chart` 讓觸控叫出的 tooltip 在使用者按下圖表以外的地方時收起，並讓圖表的文字跟頁面用同一套字型（見 `ui-guidelines.md` 的「Design Token、共用元件與圖示」）。

### Design Token

前端的樣式從 `frontend/src/styles/` 取值。Token 分成原始色與用途 token 兩層，`tokens/_palette.scss` 的原始色只給 `tokens/` 用，元件只用用途 token。每一類 token 都以 Sass map 定義，`base/_root.scss` 把它們在 `:root` 輸出成 CSS custom properties，元件寫 `var(--color-text-secondary)` 讀取。

`tokens.module.scss` 用 `:export` 把同一份 map 交給 TypeScript，ECharts 的選項與 SVG 圖示的顏色都從 `styles/tokens.ts` 讀取。

> 設計理由：Token 以 Sass map 定義，從同一份 map 輸出 CSS custom properties 與給 TypeScript 的值，透明色在 Sass 裡算成固定的值。不直接手寫 CSS custom properties、用 `color-mix()` 組出透明色，因為 TypeScript 用 `getComputedStyle` 讀到的是還沒算出結果的 `color-mix(...)` 字串，ECharts 無法使用，而且公開頁面的 prerender 在 Node 裡執行，沒有 `getComputedStyle`。不用 Style Dictionary 從 DTCG 格式的 JSON 產生 token，因為那要多一個 build 步驟與 dependency，而 `main` 上只有網頁一個平台。斷點只留在 Sass，因為 media query 裡不能用 `var()`。完整討論見 [0011](../plans/archive/0011-design-system.md)。

每個 SCSS 檔用 `@use "styles" as ds;` 載入 `styles/`，`ds` 只提供 CSS custom properties 做不到的部分：斷點的 `ds.down()`、`ds.up()`、`ds.breakpoint()`，窄版與寬版（見 ui-guidelines.md 的「版面」）的 `ds.narrow-layout` 與 `ds.wide-layout`，以及 `styles/mixins/` 裡的 mixin，例如 focus ring 與只讓 screen reader 讀到內容的 `ds.visually-hidden`。TypeScript 的 media query 由 `utils/mediaQuery.ts` 從同一組值產生，所以跟 SCSS 在同一個像素切換；元件用 `useIsNarrowLayout()` 判斷窄版。

> 設計理由：元件不透過 Sass function（例如 `ds.color(text-secondary)`）取值，因為 devtools 裡看到的 SCSS 寫法會跟輸出的 CSS 不同，設計稿也不能照抄元件的寫法。完整討論見 [0011](../plans/archive/0011-design-system.md)。

窄版的分界跟斷點表分開定義，寫在 `tokens/_breakpoints.scss` 的 `$narrow-layout-width` 與 `$narrow-layout-height`，斷點表只用在頁面依寬度調整內容的排列。

> 設計理由：窄版的判斷同時比較可用寬度與可用高度，而斷點表的 `ds.down()` 與 `ds.up()` 只比較寬度，所以窄版的分界不放進斷點表。

#### CSS 的分層

`styles/base/index.scss` 用 cascade layer 宣告兩層，先宣告的層優先順序較低：

- `base`：`:root` 的 token 與全域的元素樣式。
- `primitives`：`Button`、`RoundButton` 與 `NoticeText`。這些共用元件會被其他元件與頁面組合使用，caller 常要調整它們的尺寸或外觀。之後的共用元件也有這種用法時，同樣放進這一層，並在檔案開頭重複 `@layer base, primitives;`，讓不論哪個檔案先載入，兩層的順序都不變。

其他元件與頁面的樣式不放進任何一層，所以不論 selector 的 specificity 或 CSS 載入的順序，都會蓋過這兩層。頁面要調整 `primitives` 裡元件的尺寸或外觀時，傳 `className` 寫自己的樣式即可，不需要 `!important`。不過顏色優先用元件提供的 variant 調整，例如 `Button` 的 `dangerous`，讓同一種用途的按鈕在每個畫面長得一樣。Caller 自己寫的顏色與底色也會蓋過元件在 hover、停用與等待中的樣式，所以這類規則要用 `:not(:disabled, [data-disabled], [data-waiting])` 這類 selector 限定在一般狀態。

> 設計理由：用 cascade layer 而不靠提高 specificity 或 `!important`，因為 CSS Modules 的檔案在 build 之後的載入順序不固定，同樣 specificity 的兩條規則誰贏會隨頁面改變；`!important` 則會讓元件為了不被蓋過也加上 `!important`，互相疊加。`primitives` 放在 `base` 之上，是因為全域的 `button { font: inherit; }` 這類元素樣式不能蓋過元件。

#### Stylelint 擋下的寫法

`make test` 與 CI 執行 stylelint，在 `frontend/src/styles/` 以外擋下以下寫法：

- 顏色相關的屬性沒有用顏色 token，包括寫死的顏色、Sass 變數，以及 `rgba()`、`color-mix()`、`color.mix()` 這類算出顏色的函式。

  需要新的顏色時，在 `tokens/_color.scss` 新增一個用途 token。不過寫死的顏色與這些函式在 `styles/base/` 也會被擋下，只有 `styles/tokens/` 可以寫。

- `z-index` 用了 -3 到 3 以外的數字。

  0 到 3 只用在元件內部排列子元素，會蓋在其他頁面內容上的元素用 `--z-*` token。

- `transition` 與 `animation` 用了 480ms 以下寫死的時間。

  480ms 以上的動畫寫成元件裡的 Sass 變數。

- 字級、字重、行高與圓角沒有用 token。

- `margin`、`padding` 與 `gap` 用了 0 與 1px 以外寫死的長度，`margin` 與 `padding` 另外可以用 -1px。

  以 `%` 與 viewport 單位（`vw`、`dvh` 這類）寫的值不受限制，因為這些值隨畫面大小變化，本來就不屬於固定的 scale。

- `var()` 指到沒有定義的 custom property。

- 用了 `!important`。這一條在 `frontend/src/styles/` 裡也擋下。

Stylelint 不檢查 `calc()`、`clamp()` 這類函式裡的值，所以函式裡寫死的長度由 code review 檢查。

字級、字重、行高、圓角與間距可以用元件自己定義的 Sass 變數，並在變數宣告的上一行用註解寫明為什麼不用 scale 上的值；code review 時檢查這個理由。

## 付款與額度

- 綠界（ECPay）用 server 對 server 的通知，把第一次付款的結果送到 `ReturnURL`，把之後每期扣款的結果送到 `PeriodReturnURL`，後端回 `1|OK` 表示收到。後端對 `ReturnURL` 回 `0|ERROR` 時，綠界會在 5 到 15 分鐘後再送一次，當天共送 4 次（[綠界文件 2878](https://developers.ecpay.com.tw/2878/)）；`PeriodReturnURL` 每期只送一次通知（[綠界文件 5631](https://developers.ecpay.com.tw/5631/)），文件沒有寫到重送。
- 後端寫入資料之前，先用 `api-server/main/billing/services/entitlements.py` 檢查使用者的方案還有沒有額度，額度不足時回 402 與 `QUOTA_EXCEEDED`，前端收到這個回應時顯示 `PlanUpsellModal`（見 BILL-R9）。

### 綠界的定期扣款

後端依賴綠界定期扣款的這些行為：

- 每期的扣款日固定在第一次扣款的那一天，那個月沒有那一天時改在月底；扣款失敗時，沒有補授權的話，綠界要到下一期的扣款日才會再扣款（[綠界文件 2868](https://developers.ecpay.com.tw/2868/)）。BILL-R14 依此推算每期的結束時間，BILL-R22 依此在本期沒有扣款成功時結束訂閱。
- 授權時卡片已經到期，或連續 6 次扣款失敗時，綠界自動終止定期扣款（[綠界客服中心 16214](https://support.ecpay.com.tw/16214/)）。
- 終止的定期扣款不能重新啟用（[綠界文件 2900](https://developers.ecpay.com.tw/2900/)）。
- `QueryCreditCardPeriodInfo` 回傳的 `TotalSuccessTimes` 算進第一次扣款，所以剛付款的定期扣款，`TotalSuccessTimes` 是 1（在綠界的 stage 環境實測）。

### 付款紀錄

後端用 `SubscriptionPayment` 記下每一筆付款與每期扣款，下面這些機制跨了好幾個檔案：

- `BillingProfile.initial_payment` 指向讓訂閱變成自動續訂中的那筆付款。這筆付款的 `provider_subscription_id`（綠界的 `MerchantTradeNo`）就是 BILL-R27 所說訂閱自己的定期扣款，`paid_at` 則是 BILL-R14 推算每期結束時間的起點。自動續訂中的訂閱一定有 `initial_payment`；沒有的話，後端不知道要向綠界查詢或終止哪一份定期扣款，所以停止自動續訂時回錯誤，每天的到期處理也不處理這份訂閱，只記下錯誤。
- 定期扣款成功的紀錄，`provider_request_id` 是「第一次付款的 `MerchantTradeNo`」加上 `P` 與 `TotalSuccessTimes`。後端從 `PeriodReturnURL` 的通知記下扣款，或照 BILL-R22 從查詢的結果記下扣款時，都用這個編號，所以只要兩邊的 `TotalSuccessTimes` 一樣算進第一次扣款，同一次扣款不論先從哪一邊記下，另一邊都會對到同一筆紀錄，本期只延後一次（BILL-R20）；通知這一邊還沒有實測，要測的項目記在 roadmap 的「訂閱流程少見情況的修正」。扣款失敗的紀錄改用 `F` 加上通知裡的 `Gwsr`（沒有 `Gwsr` 時用 `TradeNo`）。
- 訂閱已經是自動續訂中時，若另一筆付款成功（BILL-R27），後端會將這筆付款的 `provider_subscription_termination_pending` 欄位設為 true，直到綠界終止這筆付款的定期扣款。每天的到期處理依這個欄位再請綠界終止。
- 每天的到期處理逐份處理等待期內的訂閱，處理其中一份時綠界回傳錯誤的話，這份訂閱留到下一次再處理，不影響其他訂閱。

### 等待期的判定

等待期內的訂閱何時、依什麼判定這一期有沒有扣款成功，見 BILL-R21 與 BILL-R22。

> 設計理由：不依定期扣款失敗的通知判定，因為綠界文件對扣款失敗時會不會通知寫得前後不一致，依失敗通知判定的路徑可能永遠不會執行，仍要靠查詢處理沒收到通知的情況。在本期結束日的隔天查詢的代價是，本期在 00:00 結束的使用者，等待期最長約 27 小時 40 分。完整討論見 [0006](../plans/archive/0006-billing-fixes.md)。

### 等待期內停止自動續訂

等待期內停止自動續訂的處理見 BILL-R23。

> 設計理由：等待期內不能停止的話，知道卡片刷不過的使用者最多要等約一天才能重新訂閱；停止之前不查詢的話，後端漏收這一期的成功通知時，已經付了這一期的使用者會被當成未訂閱。完整討論見 [0006](../plans/archive/0006-billing-fixes.md)。

### 白名單

白名單存在 `standard_whitelist` 資料表，一位使用者一列，另外記錄加入的原因（`note`）與加入的時間。

> 設計理由：白名單不存成 `BillingProfile` 的欄位，因為後端有些地方會讀出整筆 `BillingProfile` 再整筆存回去，白名單存在同一列的話，開發者修改白名單時，修改可能被同時進行的這些處理蓋掉。分開存的代價是每次判定方案都要多查一次 `standard_whitelist`，不過這次查詢只是用 user id 透過 index 找出一筆資料。完整討論見 [0002](../plans/archive/0002-standard-whitelist.md)。

開發者用 management command `standard_whitelist` 把使用者加入或移出白名單，以及列出白名單上的使用者。

> 設計理由：白名單不用 Django admin 或 Taigu 裡的管理頁面維護，因為後端沒有啟用 Django admin，`User` 也沒有 `is_staff` 欄位，要另外做 staff 的權限與登入方式；也不寫在設定檔或環境變數裡，因為那樣每次修改白名單都要重新部署，或改 prod 的 `.env` 再重新啟動後端。完整討論見 [0002](../plans/archive/0002-standard-whitelist.md)。

## 使用統計

使用紀錄（USAGE-R1）存在 `daily_activity` 資料表，帳號刪除時一併刪除（USAGE-R2）。前端在 USAGE-R1 規定的時候呼叫 `open-session`，並帶上 `platform` 參數。舊版前端呼叫 `open-session` 時不會帶 `platform` 參數，後端照樣記下這一天，這一列的 `platform` 欄位是空的；同一位使用者同一天，`platform` 欄位是空的列也只有一列。

`open-session` 的 request 沒通過 CSRF 檢查時，前端依 ACCT-R16 處理，提示則依 USAGE-R1。

只在 macOS 的桌面 Chrome 實測過這些行為：Chrome 的分頁裡 `display-mode: standalone` 不成立，所以記成網頁；從其他分頁切回 Taigu 的分頁時，頁面觸發 `visibilitychange`，前端呼叫 `open-session`；後端存下的 User-Agent 跟瀏覽器的 `navigator.userAgent` 相同，request 經過 Cloudflare 與 Nginx 之後沒有被改掉。

舊版前端有兩種：新版前端上線之前就開著的頁面，以及新版前端上線之後，使用者第一次開啟 Taigu 時 service worker 從 cache 提供的頁面。Service worker 從 cache 提供舊版前端時，同一位使用者那一天可能同時有 `platform` 欄位是空的與有值的兩列，順序如下圖：

```mermaid
sequenceDiagram
  participant SW as service worker
  participant Old as 舊版前端
  participant New as 新版前端
  participant A as 後端
  SW->>Old: 從 cache 提供舊版前端
  Old->>A: 呼叫 open-session，不帶 platform 參數
  A->>A: 新增一列，platform 欄位是空的
  SW->>New: 更新完成，頁面重新載入成新版前端
  New->>A: 呼叫 open-session，帶上 platform 參數
  A->>A: 新增一列，platform 欄位有值
```

## 後台

後端把後台的 endpoint 都放在 `/api/admin/` 底下，由 `api-server/main/admin_console/` 這個 app 處理，每支 endpoint 都用同一個權限檢查：先確認登入狀態，沒有登入時跟其他需要登入的 endpoint 一樣回 401（見 ACCT-R4），前端照常更新 access token 再重送；已經登入但不是 superuser 時回 404。會修改資料的 endpoint 先確認是不是 superuser，再檢查 CSRF token，所以不是 superuser 的 request 沒帶 CSRF token 時也回 404，不會因為 CSRF 檢查失敗而回 403。

> 設計理由：不是 superuser 時回 404，讓一般使用者看到的結果跟網址不存在時相同，看不出 Taigu 有後台。完整討論見 [0004](../plans/archive/0004-admin-console.md)。

使用者是不是 superuser，記在 `User` 從 Django 的 `AbstractUser` 繼承的 `is_superuser` 欄位，開發者用 management command `superuser` 設定 superuser（見 ADMIN-R2）。`me` 的回應帶有 `is_superuser`，前端用它決定要不要顯示後台的入口與頁面。

前端的後台頁面用 lazy load 載入，所以一般使用者開啟其他頁面時不會載入或執行後台的程式碼；不過 service worker 照常 precache 後台的 chunk。

> 設計理由：後台的 chunk 不排除在 precache 之外，因為 service worker 用 cache 裡的舊版 `index.html` 回應頁面載入，排除的話，前端每次上線新版之後，舊版頁面要求的舊版後台 chunk 已經不在 Cloudflare Pages 上，後台會載入失敗。完整討論見 [0004](../plans/archive/0004-admin-console.md)。

後台的統計在每次讀取時從 `daily_activity`、`User`、`BillingProfile`、`standard_whitelist` 與付款的資料表計算，不存每天的彙總數字。

> 設計理由：統計不存成每天的快照，因為帳號只會由開發者依使用者的要求刪除，刪除後過去的數字跟著變小的影響不大，而且留存與試用轉付費是依時間分批，就算每天存下快照，帳號刪除之後各批的數字還是會變。完整討論見 [0004](../plans/archive/0004-admin-console.md)。

各訂閱狀態的人數（ADMIN-R10）讀的是 `BillingProfile` 記下的 `subscription_status` 與 `cancel_at_period_end`；沒有 `BillingProfile` 的使用者，就是 ADMIN-R10 所說還沒記下訂閱狀態的使用者。

## Domain 規則

目前每個能力都有 spec，所以這一節沒有規則。

## 能力與網址對照

下表列出每項能力的網址與描述它的 spec。各網址對應的頁面元件寫在 `frontend/src/router.tsx`，後端的程式碼在 `api-server/main/` 底下。儀表板 `/` 沒有自己的 spec，畫面上的各區塊與新增交易紀錄的入口分屬交易紀錄與現金股利、持股、投資績效、手續費與市場行情這幾個能力，所以這幾列的網址都有 `/`。

| 能力 | 網址 | Spec |
| --- | --- | --- |
| 交易紀錄與現金股利 | `/`、`/records`、`/records/trade/new`、`/records/trade/:recordId/edit`、`/records/cash-dividend/new`、`/records/cash-dividend/:recordId/edit`、`/settings/data-controls` | [records.md](records.md) |
| 持股 | `/`、`/market`、`/market/holding/:sid` | [holdings.md](holdings.md) |
| 投資績效 | `/`、`/earning-analysis`、`/market`、`/market/:sid` | [performance.md](performance.md) |
| 費用與稅 | `/`、`/handling-fee`、`/handling-fee/discounts/new`、`/handling-fee/discounts/:discountId/edit` | [handling-fees.md](handling-fees.md) |
| 市場行情 | `/`、`/market-index`、`/search`、`/market`、`/market/:sid`，以及各編輯器的「股票」欄位 | [market-data.md](market-data.md) |
| 個股詳情 | `/market/:sid`、`/market/holding/:sid`、`/market/favorites/:sid` | [stock-details.md](stock-details.md) |
| 自選股 | `/market`、`/market/favorites/:sid` | [favorites.md](favorites.md) |
| 買賣計畫 | `/plans`、`/plans/new`、`/plans/:planId/edit`、`/market` | [trade-plans.md](trade-plans.md) |
| 前台導覽 | NAV-R2 列出的頁面 | [navigation.md](navigation.md) |
| 帳號 | `/login`、`/settings`、`/settings/user-info`、`/settings/account-binding`，以及 ACCT-R18 適用的頁面 | [account.md](account.md) |
| 方案與付款 | `/settings/current-plan` | [billing.md](billing.md) |
| 問題回報 | `/settings`、`/settings/issue-report` | [issue-reports.md](issue-reports.md) |
| 使用統計 | 要登入才能使用的頁面（見 ACCT-R3），後台 `/admin` 底下的頁面除外 | [usage-stats.md](usage-stats.md) |
| 安裝 Taigu | NAV-R2 列出的頁面、`/settings`、`/welcome` | [app-install.md](app-install.md) |
| 後台 | `/admin`、`/admin/usage`、`/admin/subscriptions`、`/admin/issue-reports`、`/settings` | [admin.md](admin.md) |
| 公開頁面 | `/welcome`、`/privacy-policy`、`/terms-of-service`，以及其他找不到的網址 | [public-pages.md](public-pages.md) |

## Data Model

- 證券代號在 API 與前端叫做 `sid`，在參照股票的資料表裡是 `company_id`，在 `Company` 自己的資料表裡則是主鍵 `stock_id`，型別都是字串，例如 `"2330"`、`"0050"`。
- `TradeRecord` 的 `handling_fee` 存的是券商手續費與證交稅的合計（REC-R3），沒有分開記錄證交稅的欄位。
- `TradeRecord` 沒有記錄買賣方向的欄位，`deal_quantity` 在買進時是正數，賣出時是負數，前端依正負號判斷買賣。
