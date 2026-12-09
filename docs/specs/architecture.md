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

2026-12 用 cloudflared 2026.12.0 實測 tunnel，結果如下：

- cloudflared 轉給 reverse proxy 的 request 保留原本的 `Host` header，所以後端讀到的 `Host` header 是 `TUNNEL_HOST`。
- 瀏覽器打開 tunnel 網址時，Cloudflare 不顯示警告頁，直接把 request 轉給 reverse proxy。
- 用過 prod 的 Taigu 的瀏覽器打開 tunnel 網址時，request 會同時帶著 prod 的後端設在 `.taigu.tw` 的 `csrftoken` 與 dev 後端設的 `csrftoken`。Dev 後端收到 prod 的 `csrftoken` 時沿用它的值，所以兩個 cookie 的值相同，登出與登入測試帳號的 request 都通過 CSRF 檢查。
- 在桌面 Chrome 用真實的 Google 帳號，從 `dev.taigu.tw` 登入與更換綁定的 Google 帳號時，Google 接受 dev 的 OAuth client 登記的 tunnel 網址，後端也帶著它換到了 token。Prod 的後端產生的授權網址把 redirect URI 換成 tunnel 網址時，Google 顯示 `redirect_uri_mismatch`。

> 設計理由：其他裝置透過 tunnel 連進來，不在 Wi-Fi 下直接連開發者本機的 IP，因為直接連的話，每台裝置都要另外安裝 mkcert 的 CA 並設定 `local.taigu.tw` 的 DNS，而且用行動網路的裝置連不到開發者本機的 IP。

##### 用 Cloudflare Tunnel 開 Tunnel

`make tunnel` 用 Cloudflare Tunnel 的 named tunnel，`cloudflared` service 只靠 `.env` 的 `TUNNEL_TOKEN` 啟動 tunnel。Tunnel 收到 request 之後轉給哪個服務，設定在 Cloudflare 的後台：開發者在後台把 `TUNNEL_HOST` 收到的 request 轉給 `https://reverse-proxy:443`，並打開 Disable TLS certificate verification，因為 cloudflared 不信任簽發 reverse proxy 憑證的 mkcert CA。每位開發者的 tunnel 與子網域都要在 Cloudflare 的後台建立，所以要由能管理 `taigu.tw` 的 Cloudflare 帳號來建。

> 設計理由：Cloudflare Tunnel 每個方案都能用，不另外收費，Cloudflare 的文件也沒有寫傳輸額度，而且 `taigu.tw` 的 DNS 本來就由 Cloudflare 管理，子網域不用另外買。不用 ngrok 的免費方案，因為它有每月的傳輸額度，用完之後 tunnel 就不能用。不用 trycloudflare.com 的 quick tunnel，因為它的網址每次都不同，後端就沒辦法只多接受一個固定的子網域（見「後端只多接受 `TUNNEL_HOST` 這個子網域」）。不用 Tailscale Funnel，因為它有不公開、也不能調整的頻寬上限。

##### Tunnel 網址沒有存取限制

打開 tunnel 網址之前，不用先輸入帳號密碼或用 Google 登入。子網域不加上隨機字串，可以用 `dev.taigu.tw` 這類常見的名稱。

> 設計理由：這是專案負責人的決定，讓開發者在其他裝置上打開網址就能開始測試。代價是 tunnel 開著的期間，知道網址的人都能登入測試帳號，也連得到前端的 Vite dev server、`/design/` 的草稿，以及 `DEBUG` 開啟時 Django 的錯誤頁，所以開發者只在需要時執行 `make tunnel`，用完就執行 `make stop-tunnel` 關掉。網址每次都一樣，而且 `dev.taigu.tw` 這類常見的子網域名稱，別人用子網域字典掃描 `taigu.tw` 就找得到，不必等網址外流。專案負責人接受這個代價。

##### 後端只多接受 `TUNNEL_HOST` 這個子網域

`.env` 沒有設定 `TUNNEL_HOST` 時，`make tunnel` 不會開啟 tunnel。`ENV` 是 `dev` 時，後端在 `ALLOWED_HOSTS` 與 `CSRF_TRUSTED_ORIGINS` 裡只多加上 `TUNNEL_HOST` 這個子網域。

> 設計理由：後端只多接受開發者自己的子網域，不接受 `taigu.tw` 底下的所有子網域，因為那樣的話，`taigu.tw` 底下其他網站的頁面也能通過 dev 後端的 CSRF origin 檢查。`TUNNEL_HOST` 是必填，因為子網域設定在 Cloudflare 的後台，`make tunnel` 從 `TUNNEL_TOKEN` 讀不出子網域。

##### Dev 與 Prod 用不同的 OAuth Client

Dev 的 `.env` 填的是 dev 專用的 OAuth client，這個 client 登記 `local.taigu.tw` 與每位開發者的 `TUNNEL_HOST` 的 redirect URI；prod 的 OAuth client 只登記 `taigu.tw` 的 redirect URI。

> 設計理由：後端不檢查前端送來的 `redirect_uri`，只靠 Google 拒絕 OAuth client 沒有登記的網址。如果 prod 的 OAuth client 也登記了 tunnel 網址，能收到 tunnel 網址 request 的人，例如持有 `TUNNEL_TOKEN` 的人，就能向 prod 的後端要一個 redirect URI 是 tunnel 網址的授權網址，騙使用者用它登入 Google，再把 tunnel 網址收到的 code 送回 prod 的後端，以那位使用者的身分登入 prod。Dev 用自己的 OAuth client 之後，dev 收到的 code 只能用 dev 的 client secret 換 token，prod 的後端換不到。另一個做法是讓後端拒絕不屬於自己環境的 `redirect_uri`，但這樣 dev 與 prod 仍共用 OAuth client，每位開發者的 `.env` 都要放 prod 的 client secret，安全也改成取決於後端這段檢查有沒有寫對，所以沒有採用。

### Scheduler 執行的 Cron Job

scheduler 沒有自己的 cron job 程式：它的 image 以同一個 tag 的 `api-server` image 為基礎，每個 cron job 都執行後端的一個 management command（放在 `api-server/main/<app>/management/commands/`）。所以要知道一個能力的資料由哪些 cron job 處理，要先從 `scheduler/main.py` 找到 command 名稱，再到 `api-server/main/<app>/management/commands/` 讀那個 command。

### 回補股票收盤價

股票收盤價平常只靠平日 15:00 的 cron job 寫入當天的收盤價（MKT-R8），所以保留期間（MKT-R9）延長時，新納入保留期間的那些較早的日期沒有收盤價。`backfill_all_stocks_history` 這個 management command 補上保留期間內缺少的收盤價，要由開發者在 prod 手動執行。

- 資料來源是證交所與櫃買中心依日期查詢全部個股收盤行情的 API，一個 request 取得一個市場一天的收盤價。2026-11 實測，休市日證交所的回應沒有 `tables` 欄位，櫃買中心的回應有 `tables`，但每個表格的 `data` 都是空的；沒有成交的股票，收盤價那一欄（證交所是 `收盤價`，櫃買中心是 `收盤`）的值是 `--` 或 `---`。
- 某個市場在某一天已經有任何一檔股票的收盤價時，command 跳過那個市場的那一天，所以 command 失敗後，開發者可以直接重新執行。
- Command 以 2 秒的間隔送出 request，在 dev 環境實測，回補一年約需 40 分鐘。

### 證券類型的資料來源與回補

證券類型（MKT-R23）存在 `Company` 的 `security_type`，`null` 代表未分類。

> 設計理由：後端只記下每檔股票的證券類型這個事實，不替每一檔股票記下稅率，因為證交稅率是法律依證券類型規定的，修法時也是整類一起改，而且停徵與減半都有起訖日期，修法後同一檔股票不同日期的交易可能適用不同稅率；每檔記一個稅率表達不出日期，修法時還要改上千筆資料。完整討論見 [0015](../plans/archive/0015-securities-tax-rates.md)。

資料來源是證交所的國際證券辨識號碼查詢，後端用到兩種頁面，2026-11 實測的行為如下：

- 單一證券的查詢頁 `https://isin.twse.com.tw/isin/single_main.jsp?owncode=<代號>` 是後端把股票加進股票清單時已經在抓的頁面，有價證券別在資料列的第 6 欄，緊接在市場別之後。查不到的代號沒有資料列。
- 「本國上市證券」與「本國上櫃證券」的一覽表 `https://isin.twse.com.tw/isin/C_public.jsp?strMode=2` 與 `strMode=4`，一個 request 就列出一個市場所有證券，用 MS950 編碼。表格依有價證券別分段，每一段的前面有一列只有一欄，寫著這一段的有價證券別；第一欄是代號與名稱，中間以全形空白隔開。上市與上櫃的一覽表合計約五萬七千列，大部分是認購（售）權證的列，不過股票清單上沒有權證，所以後端用不到權證的列。
- 單一證券的查詢頁與一覽表的有價證券別用同一組字串，2026-11 在上市與上櫃一覽表看到的有：`股票`、`創新板`、`特別股`、`ETF`、`ETN`、`臺灣存託憑證(TDR)`、`受益證券-不動產投資信託`、`受益證券-資產基礎證券`、`上市認購(售)權證`、`上櫃認購(售)權證`。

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

前端的 Node 版本寫在 `frontend/.node-version`，CI 也讀這個檔案，`frontend/Dockerfile` 用的也是同一個版本。Cloudflare Pages 也讀這個檔案：2026-11 部署時，Pages 專案沒有設定環境變數 `NODE_VERSION`，build log 顯示安裝的是 22.14.0，不是 Cloudflare 預設的 22.23.4。`NODE_VERSION` 與 `.node-version` 同時存在時哪一個優先還沒有實測，所以 Pages 專案不設定 `NODE_VERSION`。

前端的 build target 寫在 `vite.config.ts`，是 Chrome 111、Edge 111、Firefox 114、Safari 16.4 與 iOS 16.4 以上的瀏覽器，跟 Vite 8 預設的 build target 相同，所以只能升到 iOS 15 的 iPhone（例如 iPhone 6s、iPhone 7）可能無法使用 Taigu。

> 設計理由：不加上 `@vitejs/plugin-legacy` 支援更舊的瀏覽器，因為它會另外產生附 polyfill 的 bundle，service worker 也要多 precache 這一份。完整討論見 [0010](../plans/archive/0010-frontend-vite-migration.md)。

前端的 SCSS 在有標準 CSS 屬性時只寫標準屬性，由 Autoprefixer 依 build target 的瀏覽器版本補上需要的前綴，例如 Safari 不支援 `user-select`，Autoprefixer 會補上 `-webkit-user-select`。Autoprefixer 的設定寫在 `vite.config.ts` 的 `css.postcss`。

> 設計理由：`vite build` 壓縮 CSS 時也會補前綴，但 dev server 不壓縮 CSS，少了 Autoprefixer，在 iPhone 上開發時看到的畫面會跟正式站不同。2026-12 在 iOS 26.2 模擬器的 Safari 實測，dev server 的頁面在長按清單時會選取整頁的文字，正式站的 build 不會。不在 SCSS 裡手寫前綴，因為新寫的屬性漏了前綴時，stylelint 抓不到。

### Service Worker 的更新

`vite-plugin-pwa` 把 `frontend/src/service-worker.ts` 另外 build 成 `/service-worker.js`，並把 `frontend/build/` 裡的 `index.html` 與 `assets/` 底下的檔案寫進 service worker 的 precache 清單，不過影片（`.mp4`）不進 precache，service worker 也不 cache 影片，一律向網路取得，因為 Safari 播放影片時用 Range request 分段取得檔案，而 Workbox 預設從 cache 回應整個檔案；影片不需要離線播放，所以不另外加上處理 Range request 的 `workbox-range-requests`。瀏覽器只會用註冊時的網址與 scope 更新已經安裝的 service worker，所以 service worker 的網址要維持 `/service-worker.js`，scope 要維持 `/`。

2026-11 在 macOS 的 Chrome 158 實測時，先讓本機的 reverse proxy 提供用 Create React App build 的舊版，等瀏覽器裝上舊的 service worker，再換成用 Vite build 的版本，結果如下：

- 再開啟 `/market` 時，瀏覽器裝好新的 service worker，舊版的前端接著把畫面換到首頁並重新載入，之後瀏覽器載入的是 Vite build 的 JavaScript，precache 裡只剩新版的檔案。
- 新的 service worker 接手之後，停掉 reverse proxy（沒有用 DevTools 的 Offline）讓每個 request 都失敗，再開啟 Taigu，前端從 precache 載入並顯示儀表板。這是做 ACCT-R18 之前的結果，做了 ACCT-R18 之後的畫面見 ACCT-R18。
- 再換回 Create React App build 的版本時，瀏覽器用同樣的流程換回舊的 service worker，所以在 Cloudflare Pages 把部署退回上一版時，已經更新的 Chrome 預期也會換回去。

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

2026-11 關掉 Mac 的 Wi-Fi 再打開，實測瀏覽器回報的網路狀態（ACCT-R18 的「瀏覽器的回報」）如下：

- macOS 的 Chrome：Wi-Fi 關掉後約 0.1 秒送出 `offline`；打開後約 1.5 秒送出 `online`，比實際連得上外部網站早 0.3 到 0.6 秒，所以實測時，前端在恢復網路 2 秒後重新抓行情，網路已經通了。分頁在背景時也照常送出這兩個事件。沒有網路時重新整理頁面，`navigator.onLine` 一開始就是 `false`，畫面顯示「沒有網路連線」，收到 `online` 之後前端讀到帳號資料並畫出頁面。
- iOS 26.2 模擬器（iPad mini）的 Safari 與加到主畫面的網頁 App：Wi-Fi 關掉後約 2 秒送出 `offline`，但打開之後一分鐘內都沒有送出 `online`，切到主畫面再切回、鎖定再解鎖時，`navigator.onLine` 也仍是 `false`，重新載入頁面才變回 `true`。

2026-11 在 macOS 的 Chrome 實測開發環境：前端經由跟前端同一個網域的 `https://local.taigu.tw/api/` 連到後端，只停掉 `api-server` 時，reverse proxy 約 3 秒後回 502，前端讀得到這個 response，所以畫面依 ACCT-R18.5 在約 3 秒後就顯示「無法連上 Taigu」，不會等 10 秒。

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

前端將返回網址存在 sessionStorage，保留 path、query string 與最初記住網址的時間。[瀏覽器文件](https://developer.mozilla.org/en-US/docs/Web/API/Window/sessionStorage) 說明頁面還原可能保留 sessionStorage，有 opener 的新分頁也可能取得一份副本。因此前端接受瀏覽器還原或複製分頁時帶回的紀錄，仍依 ACCT-R3 的原期限判定；一般另開分頁不共用紀錄。2026-10 在 Linux ARM64 的 Chromium 156.0.8078.47 實測，一般新分頁不共用返回紀錄，有 opener 的新分頁則取得相同的網址與原始時間。瀏覽器選單的還原與複製分頁尚未實測。

跨分頁協調使用同源的 Web Locks API；沒有使用新版協調機制的舊頁面不會遵守這把鎖，因此與舊版頁面並存時仍可能觸發 ACCT-R6。瀏覽器未提供 Web Locks API 時，前端停止需要鎖的操作，避免在無法協調時送出並行的 access token 更新 request。

2026-10 在上述 Chromium，以 production build、service worker 與本機後端實測時，結果如下：

- 2 個與 4 個分頁同時需要更新 access token 時，各分頁都成功讀取資料，沒有因正常更新觸發 replay detection。
- 登出時，其他分頁重新開啟登入頁；清除暫停期間，其他分頁等待同一輪清除，登入版本只改變一次。執行清除的分頁關閉後，其他分頁能沿用同一個登入版本完成清除。
- 帳號 A 的 API 回應延遲 5 秒才完成時，登入版本改變後不會把資料寫回帳號 B 使用的 API cache。IndexedDB、舊 API cache、最近點選股票與舊返回網址都會清除；帳號 B 離線時沒有讀到帳號 A 的資料。這項檢查以固定的成功登入回應與測試帳號 cookie 代替 Google 授權。這是做 ACCT-R18 之前的結果，做了 ACCT-R18 之後，沒有網路時開啟不會畫出頁面。
- 以不回覆帳號資料隔離訊息、使用舊 cache 名稱的 worker 模擬舊版時，前端停止寫入並提示重新整理；換回新版 worker 後，操作成功。這項檢查沒有涵蓋所有舊版前端與 worker 的組合。

實際 Google 授權、更換綁定的 Google 帳號與更新 access token 同時發生，以及安裝後的 PWA，仍需要依手動檢查確認。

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

Google 與瀏覽器在這個流程裡的行為如下：

- Google 接受 web application 類型、帶 client secret 的 OAuth client 使用 PKCE。2026-10 實測時，授權網址帶 `code_challenge_method=S256` 時 Google 照常換到選擇帳號的畫面，帶不支援的值時 Google 顯示 `invalid_request`；token endpoint 同時收到 client secret 與 `code_verifier` 時，用不存在的 `code` 得到的是 `invalid_grant`，不是跟 PKCE 有關的錯誤。在桌面 Chrome 用真實的 Google 帳號執行 ACCT-R12.4 時，後端帶著 code verifier 換到了 token，使用者完成登入。
- 在桌面 Chrome 用真實的 Google 帳號，以及在 Chromium（Playwright 1.64）實測時，頁面從 Google 或其他網站被帶回 Taigu 之後，前端送給後端的 request 仍帶著 SameSite 為 `Strict` 的 cookie，這個 cookie 是頁面換到其他網站之前存下的。Prod 的前端與後端分別在 `taigu.tw` 與 `api.taigu.tw`，屬於同一個 site，所以 SameSite 的規則跟 dev 環境一樣。
- 在桌面 Chrome 實測時，使用者在 Google 的畫面取消授權之後，Google 帶回 Taigu 的網址有 `error=access_denied` 與 `state`，沒有 `code`。依 [Google 的文件](https://developers.google.com/identity/protocols/oauth2/web-server)，其他錯誤（例如 `redirect_uri_mismatch`、`admin_policy_enforced`）顯示在 Google 自己的錯誤頁，不會帶回 Taigu。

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
- 側邊欄的「新增」與「搜尋」開啟的視窗由 `Main` 管理。2026-11 在 macOS 的 Chrome 實測，以 768 × 1024 的可用畫面從圖示列開啟新增現金股利的編輯器視窗，填了入帳金額之後把可用畫面縮成 390 × 844，編輯器視窗與填好的金額都還在。

  > 設計理由：可用畫面跨到窄版時側邊欄會消失，所以這些視窗如果放在 `MainSideBar` 裡，就會跟著關掉，使用者填好的內容也一起丟掉。

- 2026-12 在 iOS 26.2 模擬器的 iPhone 17 Pro 實測，Safari 與加到主畫面的網頁 App 橫放時都是窄版。
- 2026-11 在 iOS 26.2 模擬器的 iPad mini（A17 Pro）實測的結果如下：
  - iPad 直立時，Safari 的版面是寬版、顯示圖示列；橫放時顯示展開的側邊欄。
  - iPad 橫放時，螢幕鍵盤蓋住一半以上的畫面，版面仍是寬版，因為鍵盤彈出時 layout viewport 的高度不變。
  - Safari 不理會 `index.html` 的 `user-scalable=0`，仍可以雙指縮放，放大期間版面不在窄版與寬版之間切換；加到主畫面的網頁 App 則不能雙指縮放。
  - 在網頁 App 裡點設定頁的「隱私權政策」，畫面在同一個 App 裡換到隱私權政策頁，按返回按鈕之後畫面回到設定頁。
- App 的頁面，也就是 `Main`、設定頁與管理後台，依以下規則顯示瀏覽器的選單：
  - 使用者在 Safari 長按這些頁面裡的連結與圖片時，不會出現預覽與選單。從頁面開啟的視窗、bottom sheet 與 toast 裡的連結與圖片也一樣，例如儀表板的卡片、導覽列的項目與安裝提示的 App 圖示。
  - 使用者在其他瀏覽器按右鍵或長按這些連結與圖片時，也不會出現選單。
  - 使用者長按或按右鍵可以選取的文字時，例如文字欄位裡的文字與綁定帳號頁的 email，仍會出現複製與貼上的選單。
  - 歡迎頁、登入頁、法律頁面與找不到頁面不在 app 裡，保留瀏覽器原本的選單。

  > 設計理由：只在 app 的頁面關掉選單，因為 app 裡的連結是卡片、導覽列這類操作介面，使用者長按或按右鍵時，跟使用原生 App 時一樣，預期的不是瀏覽器的連結選單，要在新分頁開啟時仍可以按著 Cmd 或 Ctrl 點擊；而歡迎頁與法律頁面上的連結是一般的網頁連結，訪客可能想用選單複製網址或 email。
- App 的頁面開著時，前端用 `body` 上的 `app-page` class 設定 `-webkit-touch-callout: none` 來關掉 Safari 的選單，並用掛在 `document` 上的 listener 取消 `contextmenu` 事件，但事件目標的 `user-select` 不是 `none` 時不取消。視窗、bottom sheet 與 toast 畫在 `#root` 外面，但仍在 `body` 裡，所以會繼承 `body` 的樣式，它們的事件也會傳到 `document`。

  > 設計理由：`app-page` class 加在 `body` 上、取消 `contextmenu` 事件的 listener 掛在 `document` 上，而不是個別元件或頁面的根元素上，因為 app 裡每個連結都要關掉選單，在每個元件各自設定時，之後新增的連結可能沒有設定到；而且畫在 `#root` 外面的元素不會繼承頁面根元素的樣式，管理後台的離線提示，以及檢查權限時的載入中與載入失敗畫面，也不在後台頁面的根元素裡，所以設在頁面的根元素上時，這些地方仍會出現選單。
- 2026-12 實測長按與按右鍵時出現的選單，結果如下：
  - 在 iOS 26.2 模擬器的 iPad mini（A17 Pro）的 Safari，沒有 `-webkit-touch-callout: none` 時，長按儀表板的「費用與稅(-)」卡片，Safari 顯示費用與稅頁的預覽，以及「Open in Background」「Copy Link」等選項。
  - 同一台 iPad mini 有這條樣式時，長按這張卡片、圖示列的「市場」與設定頁的 Google 圖示，Safari 都不顯示預覽與選單；把 Safari 的頁面縮放調大、讓版面變成窄版後，長按底部導覽列的「市場」也一樣。長按「大盤指數」卡片約 1.5 秒後放開，畫面仍停在儀表板，點一下才會換到大盤指數頁。長按歡迎頁的「查看方案」，Safari 仍顯示預覽與選單。
  - 在 iOS 26.2 模擬器的 iPhone 17 Pro 實測，結果如下：
    - 長按儀表板的「大盤指數」卡片與安裝提示的 App 圖示，Safari 都不顯示預覽與選單。
    - 長按綁定帳號頁的 email，Safari 會選取文字並出現「Copy」等選項。
    - 點問題回報頁的文字欄位裡的游標，Safari 會出現「Paste」「AutoFill」，跟文字欄位另外設回 `-webkit-touch-callout: default` 時一樣。
    - 在同一個欄位輸入文字後全選，Safari 會出現「Cut」「Copy」「Paste」等選項。
    - 在加到主畫面的網頁 App 長按「大盤指數」卡片約 1.5 秒後放開，畫面換到大盤指數頁，沒有留下預覽或選單。
- 寬版市場頁的表格捲動時，表頭停在卡片頂端。表頭的背景是卡片的半透明顏色疊在頁面漸層上，漸層用 `background-attachment: fixed` 固定在可用畫面上，所以表頭不透明，顏色又跟同一個高度的卡片一樣。2026-12 在 iOS 26.2 模擬器的 iPad Pro 11 吋（M5）實測，Safari 有套用 `fixed`：把漸層暫時換成由紅到藍，表頭量到的顏色是 RGB (224, 153, 184)，跟下方卡片的 (221, 153, 187) 連續，而不套用 `fixed` 時表頭會是漸層頂端的紅色疊上卡片的顏色，也就是 (255, 153, 153)。不套用 `fixed` 的瀏覽器上，表頭的顏色會跟卡片差一點。
- 窄版的 `Main` 依以下規則替 `body` 加上 class，並設定 `body` 的背景：
  - `shouldUseWhiteMobileShell` 成立時加上 `main-page-white-shell-scroll`，背景是 `--color-bg-page`。
  - `shouldUseSurfaceMobileShell` 成立時加上 `main-page-surface-shell-scroll`，背景是 `--color-bg-surface`。
  - `shouldUseWhiteMobileShell` 與 `shouldUseSurfaceMobileShell` 都不成立時加上 `main-page-gradient-scroll`，背景色隨整頁的捲動進度，從窄版儀表板漸層頂端的顏色（`--color-bg-shell-narrow-top`）漸漸變成底端的顏色（`--color-bg-shell-narrow-bottom`）。

    這個變化用 CSS 的 scroll-driven animation（`animation-timeline: scroll(root)`）做，不支援 scroll-driven animation 的瀏覽器（例如 iOS 26 以前的 Safari）背景維持頂端的顏色。

  2026-11 在 iOS 26.2 模擬器加到主畫面的網頁 App 實測，狀態列顯示的是 `body` 的背景色，不是 `theme-color`，也不是頁面外框元素的背景色，所以背景是 `--color-bg-page` 的頁面都要讓 `shouldUseWhiteMobileShell` 成立，背景是 `--color-bg-surface` 的頁面（目前只有收益分析頁）都要讓 `shouldUseSurfaceMobileShell` 成立，狀態列才會和頁面同色。

  2026-12 在 iOS 26.2 模擬器的 Safari 與加到主畫面的網頁 App 實測，結果如下：
  - 頁面捲到頂端或底端再往外拉時，Safari 在露出的空白只畫 `body` 的背景色，不會把元素的背景圖（包括畫在 `body` 上的漸層）與 `box-shadow` 畫到這片空白。
  - `position: fixed` 的元素在往外拉的期間跟著頁面內容移動，下緣最多只到 layout viewport 的底部（`innerHeight`），蓋不到 Safari 工具列底下的區域。
  - 頁面底部有半透明的 fixed 元素（例如底部導覽列）時，Safari 工具列底下的區域是頁面載入時的 `body` 背景色，之後不論用 scroll-driven animation 還是 JavaScript 改 `body` 的背景色，這塊區域都不會跟著變；不過底部的 fixed 元素不透明時，這塊區域是那個元素的顏色。
  - 網頁 App 裡 `@media (display-mode: standalone)` 的規則有作用，規則裡的 `animation-timeline: view()` 也照 CSS 規格依捲動改變 `body` 的背景色。

  > 設計理由：`main-page-gradient-scroll` 的背景色跟著捲動進度變，因為上面的實測顯示往外拉時露出的空白只畫 `body` 的背景色，背景色如果固定是漸層頂端的顏色，捲到底再往上拉時，漸層底端的顏色下面會露出頂端的顏色。
  >
  > 在網頁 App 裡，狀態列與往外拉時露出的空白都顯示 `body` 的背景色，所以前端只能在兩件事之間選一件：讓狀態列跟底下的內容同色，或讓往外拉時露出的空白接上漸層底端。前端在網頁 App 裡也讓 `body` 的背景色跟著捲動進度變，讓往外拉時露出的空白接上漸層底端，不改用畫面頂端那一點在漸層上的顏色（`view()`，範圍從 `contain 0%` 到 `exit 100%`），因為實測時狀態列雖然跟底下的內容同色，捲到底再往上拉時，漸層底端的顏色（`#feedff`）下面卻露出一段畫面頂端那一點的顏色（`#eaedff`，偏藍），接縫很明顯。
  >
  > 這個做法有兩個代價：
  >
  > - 網頁 App 的狀態列是漸層在捲動進度那一點的顏色，狀態列底下的頁面內容卻是漸層在內容所在位置的顏色，所以往下捲之後，狀態列比底下的內容更接近漸層底端的顏色，頁面越短差得越多。例如頁面約 1.2 個畫面高時，捲到底的狀態列是漸層底端的顏色，底下的內容卻接近漸層頂端的顏色。
  > - 頁面短到不能捲動時，scroll-driven animation 不作用，背景維持頂端的顏色，所以往上拉時底下露出的仍是頂端的顏色。
  >
  > 前端沒有替不支援 scroll-driven animation 的瀏覽器另外用 JavaScript 隨捲動進度改 `body` 的背景色，因為這些瀏覽器的背景維持漸層頂端的顏色，跟 `main-page-gradient-scroll` 的背景色還沒隨捲動進度變色時一樣。
- 窄版的底部導覽列（`Footer`）用不透明的 `--color-bg-surface` 當背景。

  > 設計理由：導覽列半透明時，依上一項的實測，Safari 工具列底下的區域停在頁面載入時的漸層頂端顏色，捲到底時跟頁面底部的顏色接不上；導覽列不透明時，這塊區域是導覽列的顏色，看起來是導覽列往下延伸。
- 2026-11 在 iOS 26.2 模擬器加到主畫面的網頁 App 實測，搜尋框的螢幕鍵盤開著時拖動頁面，鍵盤不會自己收起，頁面在鍵盤上方捲動，固定在底部的導覽列與加號選單會被帶到鍵盤上方。所以 `SearchKeywordInput` 在使用者拖動頁面時讓搜尋框失去焦點，收起鍵盤。前端依 ACCT-R18 在螢幕鍵盤開著時收起提示，也是這個原因。

  > 設計理由：選擇拖動時收起鍵盤，跟原生 App 的清單一樣。不採用鍵盤開著時隱藏導覽列與加號選單，因為頁面仍會在鍵盤上方捲動，畫面上的位置還是跟著鍵盤跑。iOS 不支援 viewport 的 `interactive-widget` 與 VirtualKeyboard API，所以也不能用這兩者讓版面避開鍵盤。

- 在窄版的編輯頁，`RecordEditor` 也在使用者拖動頁面時讓有焦點的欄位失去焦點，收起鍵盤，跟 `SearchKeywordInput` 一樣用 `frontend/src/utils/useDismissKeyboardOnDrag.ts`。不過以下兩種拖動不收起鍵盤：
  - 從「股票」欄位的建議清單或搜尋結果開始的拖動，因為 `StockPicker` 在欄位失去焦點時會關掉清單，使用者就不能捲動畫面瀏覽清單找股票。

    `StockPicker` 在包住欄位與清單的元素上加 `data-keyboard-field`，`SearchKeywordInput` 在包住搜尋框與清除按鈕的元素上加，從加了這個屬性的元素裡、欄位以外的地方開始的拖動都不收起鍵盤。

  - 長按欄位之後的拖動，因為 iOS 這時是在移動游標。

  2026-12 在 iOS 26.2 模擬器的 Safari 實測，在交易紀錄的編輯頁裡，鍵盤開著時拖動頁面，鍵盤會收起；在「最近記過」清單上拖動時，清單捲動，鍵盤與清單都留著；長按「成交股數」之後拖動時，鍵盤留著。

- `Main` 把發布到 Redux 的 `scrollTop` 限制在 0 到可捲動的最大值之間，因為 Safari 回彈時捲動位置會超過這個最大值：2026-11 在 iOS 26.2 模擬器的 iPhone 17 Pro 實測，Safari 的窄版儀表板可捲動的最大值是 723，快滑到底部回彈時 `window.scrollY` 最高到 1136。在窄版歷史紀錄頁只往下快滑到底部時，回彈的後半段會被 `ScrollAwareFloatingControls` 當成往上捲，讓搜尋框浮出；`Main` 把 `scrollTop` 限制在最大值以內之後，搜尋框就不再浮出。同一次實測中，頁面在頂端與捲到底部時，`document.documentElement.clientHeight` 與 `window.innerHeight` 都是 714，所以用 `clientHeight` 算出的最大值就是頁面實際能捲到的最大值。
- `Main` 還原捲動位置時，例如使用者按上一頁回到前一個頁面時，把 `isScrollTopRestored` 設成 true，使用者捲動時設成 false。`isScrollTopRestored` 是 true 時，`ScrollAwareFloatingControls` 清掉之前累計的捲動方向與距離，從搜尋框在原位的狀態重新判斷搜尋框要留在原位、收起還是浮出，所以搜尋框的狀態跟使用者從頁面頂端捲到這個位置時一樣。

  > 設計理由：還原捲動位置時，頁面從前一頁的捲動位置直接跳到這一頁的位置，如果 `ScrollAwareFloatingControls` 把這次跳躍算成捲動，或沿用跳躍之前搜尋框的狀態，搜尋框收起或浮出就會取決於使用者在前一頁捲得多深。不在換頁時重設 `ScrollAwareFloatingControls` 記下的捲動位置，因為 `Main` 要等這一頁的內容載入之後才還原捲動位置，換頁時就重設的話，之後還原時的跳躍仍會被當成捲動。

- 市場頁依名稱排序（見 FAV-R8）時用 `Intl.Collator("zh-Hant")` 比較名稱。CLDR 對 zh-Hant 預設的排序是依筆畫，2026-12 在 Node 22（ICU 76.1）、macOS 版 Chrome 158、macOS 的 JavaScriptCore（Safari 的 JavaScript 引擎）與 iOS 26.2 模擬器的 Safari 實測，「中華電、台塑、台積電、聯發科、鴻海」都依這個順序排列；Android 版 Chrome 與 Firefox 沒有實測。

Redux 只存交易紀錄的手續費總和，前端每次讀取淨手續費（見 FEE-R1）時，才用這個總和減掉手續費折讓的總和算出來。

### 安裝 Taigu

前端只在一處接收瀏覽器的 `beforeinstallprompt` 事件，安裝提示、設定頁與歡迎頁共用這個事件，並用這個事件的 `prompt()` 叫出安裝視窗。

`manifest.json` 的 `id` 是 `/`。

> 設計理由：`navigator.install()` 要求 manifest 有 `id`，所以先設好 `id`，之後改用 `navigator.install()` 時就不用再改 manifest；`/` 跟沒有 `id` 時瀏覽器用 `start_url` 算出來的值相同，所以已經安裝的 PWA 不受影響。

前端把使用者依 INSTALL-R2 選的「不再顯示」存在瀏覽器的 localStorage。關閉提示的紀錄只在使用者關閉提示的那個分頁有效，存在 sessionStorage，重新整理頁面或瀏覽器重新載入分頁時仍然保留，新的分頁或視窗則從空的 sessionStorage 開始。2026-12 在 iOS 26.2 模擬器（iPhone 17）實測 Safari：測試的人結束分頁的 WebContent process 之後（Safari 把背景分頁移出記憶體時也會結束這個 process），Safari 重新載入分頁時 sessionStorage 仍然保留；測試的人結束整個 Safari 再開啟之後，Safari 雖然還原分頁，sessionStorage 卻清空了。

#### 判斷能直接安裝

前端收到 `beforeinstallprompt` 之後，才判斷成能直接安裝（INSTALL-R1）。2026-12 在 macOS 的 Chrome 158 實測，Chrome 有 `navigator.install()`；Taigu 已經安裝時，Chrome 不送出 `beforeinstallprompt`，這時前端呼叫 `navigator.install()`，Chrome 會顯示選擇用哪個 app 開啟的視窗，而且回傳的 promise 一直沒有結束，所以前端不能用 `navigator.install()` 判斷能不能安裝。

前端不用 `navigator.install()` 叫出安裝視窗，因為 2026-12 在 macOS 的 Chrome 158 實測，使用者在 `navigator.install()` 叫出的安裝視窗點「取消」之後，Chrome 沒有再送出 `beforeinstallprompt`，設定頁與歡迎頁的安裝按鈕就一直不出現；而 web.dev 的 [How to provide your own in-app install experience](https://web.dev/articles/customize-install) 說明，使用者關閉 `prompt()` 叫出的安裝視窗之後，Chrome 通常會馬上再送出 `beforeinstallprompt`。

一個 `beforeinstallprompt` 只能叫出一次安裝視窗，所以前端依下列情況判斷還能不能直接安裝：

- 安裝視窗在畫面上時，設定頁與歡迎頁的安裝按鈕留著。
- 使用者在安裝視窗點「安裝」之後，前端判斷成不提供安裝。
- 使用者點「取消」之後，前端等 Chrome 再送出 `beforeinstallprompt` 最多 1 秒。收到的話安裝按鈕繼續顯示，前端用新的事件叫出安裝視窗；沒收到的話前端判斷成不提供安裝，直到 Chrome 再送出 `beforeinstallprompt`，這樣安裝按鈕就不會顯示著卻點了沒有反應。
- `prompt()` 丟出 `DOMException` 時，例如事件已經用過，前端判斷成不提供安裝，直到 Chrome 再送出 `beforeinstallprompt`。
- Chrome 送出 `appinstalled`，或頁面改成以 PWA 顯示（`display-mode: standalone`）時，前端判斷成不提供安裝，提示依 INSTALL-R3 消失。

使用者在提示顯示時從 Chrome 自己的網址列安裝 Taigu，之後再點提示上的「安裝」時，`prompt()` 會丟出錯誤還是沒有反應，還沒有實測；前端在這兩種情況下都會在收到 `appinstalled` 時判斷成不提供安裝。

> 設計理由：使用者點「取消」之後，前端等 Chrome 再送出 `beforeinstallprompt` 最多 1 秒，是為了不讓安裝按鈕先消失、再馬上出現。

在 Android Chrome 與桌面 Chrome 上，設定頁的「關於」區塊出現「安裝 Taigu」，就表示前端已經收到 `beforeinstallprompt`，測試的人可以用這一列確認前端什麼時候變成能直接安裝。

#### 判斷 iPhone 與 iPad 的 Safari 與 Chrome

前端依 User-Agent、`navigator.maxTouchPoints` 與螢幕較短的一邊判斷照步驟安裝的瀏覽器：

- 裝置：User-Agent 有 `iPhone` 或 `iPod` 是 iPhone，有 `iPad` 是 iPad。有 `Macintosh` 而且 `maxTouchPoints` 大於 1 時，是送出 Mac 的 User-Agent 的 iPad 或 iPhone，因為 Mac 沒有觸控螢幕；iPadOS 的 Safari 預設送出 Mac 的 User-Agent，iPhone 的 Safari 在頁面選單選「切換為電腦版網站」時也是。這時螢幕較短的一邊至少 600px 是 iPad，否則是 iPhone，因為最小的 iPad（iPad mini）是 744px，最大的 iPhone 是 440px。2026-12 在 iOS 26.2 模擬器實測，iPhone 17 的 Safari 切換為電腦版網站之後，送出 Mac 的 User-Agent，`maxTouchPoints` 是 5，`screen` 仍然是 402 × 874。
- 瀏覽器：有 `CriOS/` 是 Chrome，不過前端在 iPad 的 Chrome 不提供安裝（理由見 INSTALL-R1 的設計理由）；有 `Version/…` 而且之後有 `Safari/` 是 Safari。iPad 的 Chrome 送出的 User-Agent 沒有 `CriOS/` 而跟 Safari 一樣時，前端顯示 Safari 的步驟說明，理由同下面的 Brave。iPhone 的 Chrome 切換為電腦版網站之後，前端也依 User-Agent 判斷：有 `CriOS/` 就顯示 Chrome 的步驟說明，沒有就顯示 Safari 的步驟說明。iOS 上其他 app 用的 WebView 沒有 `Version/` 與 `Safari/`，所以前端不提供安裝。
- 排除：User-Agent 有 `FxiOS`、`EdgiOS`、`OPiOS`、`OPT`、`GSA`、`Line`、`DuckDuckGo`、`YaBrowser`、`Instagram`、`MicroMessenger`、`KAKAOTALK`、`FBAV`、`FBIOS` 或 `FBAN` 時，前端不提供安裝，因為這些瀏覽器與 app 內建的瀏覽器雖然送出像 Safari 的 User-Agent，使用者在裡面卻沒辦法照 Safari 或 Chrome 的步驟操作。
- 分不出的瀏覽器：Brave、其他 app 開啟連結時用的 SFSafariViewController，以及 User-Agent 跟 Safari 一樣的其他 iOS 瀏覽器，前端分不出它們跟 Safari，所以顯示 Safari 的步驟說明（見 INSTALL-R1）。

2026-12 在 iOS 26.2 模擬器實測，iPhone 17 的 Safari 判斷成 iPhone 的 Safari，iPad mini（A17 Pro）的 Safari 送出 Mac 的 User-Agent，判斷成 iPad 的 Safari。

#### 判斷螢幕鍵盤有沒有打開

螢幕鍵盤打開時，INSTALL-R3 的安裝提示暫時隱藏。前端用兩個訊號判斷：`visualViewport` 的高度變小（iOS 的 Safari），或 `navigator.virtualKeyboard.boundingRect` 的高度大於 0（Android Chrome）。Android Chrome 要用 `navigator.virtualKeyboard.boundingRect`，因為 `frontend/src/index.tsx` 在有 VirtualKeyboard API 的瀏覽器把 `overlaysContent` 設成 `true`，這時鍵盤蓋在頁面上，`visualViewport` 的高度不會變。

#### 在 Safari 加入主畫面的步驟

2026-12 在 iOS 26.2 模擬器（繁體中文介面）實測，在 Safari 加入主畫面的步驟如下：

- 使用者在 iOS 的「設定 > App > Safari > 標籤頁」選預設的「精簡」時，iPhone 17 的 Safari 在網址列旁只有「⋯」，點開之後才有「分享」；選「下方」或「上方」時，下方工具列中間直接有「分享」。iPad mini（A17 Pro）的 Safari 把「分享」直接放在工具列右上角。
- 分享選單有兩個「更多」：App 那一排最右邊的「更多」列出其他 app，動作那一排（最下面一排）最右邊的「更多」才列出「加入主畫面」。分享選單一開始顯示的動作裡沒有「加入主畫面」。
- 點「加入主畫面」之後，「打開為網頁 App」預設是開啟的，點右上角的「加入」就完成；加入時用的網址是 manifest 的 `start_url`。

### 頁面的 Head

每個頁面用 `PageMeta`（`frontend/src/components/PageMeta/PageMeta.tsx`）render React 19 原生的 `<title>`、`<meta>`、`<link>`，React 把這些 tag 放進 head，換到其他頁面時移除舊頁面的 tag。Prerender 也用這些頁面產生 HTML 裡的 head tag，所以頁面的 metadata 只寫在頁面裡。

> 設計理由：Metadata 不抽成頁面與 prerender 共用的常數，因為以後新增公開頁面時，要記得同時把 metadata 登記到 prerender。也不用 `react-helmet-async`，因為要改寫全部用到 `PageMeta` 的頁面，以後升級 React 時也要等這個套件支援新版。完整討論見 [0010](../plans/archive/0010-frontend-vite-migration.md)。

#### 前端啟動時移除預設的 Head Tag

`index.html` 的 head 裡寫著歡迎頁版本的頁面標題、頁面說明、canonical 與分享預覽的 tag（PUB-R7）。前端在第一次 render 之前，移除 head 裡 `PageMeta` 會 render 的每一種 tag（`PageMeta.tsx` 的 `PAGE_META_TAGS`），所以每個頁面都要用 `PageMeta` 寫出頁面標題。Prerender 產生的 HTML 也一樣，前端先移除這幾種 tag，再由 React 插入頁面用 `PageMeta` 寫的 tag。

2026-11 在 macOS 的 Chrome 158 以 React 19.3 實測，head 裡沒有 `<title>` 時，React 把 `<title>`、`<meta>`、`<link>` 加在 head 的最後面。不過 head 裡已經有 `<title>` 時，React 把自己的 `<title>` 插在既有的 `<title>` 前面，`document.title` 是 React 的版本，而 `<meta>` 與 canonical 仍然加在 head 的最後面，不會取代既有的同名 tag，所以 head 裡會有兩個 canonical。

> 設計理由：`index.html` 要保留預設的 tag，因為不執行 JavaScript 的 client 抓取非公開頁面的網址時，要讀到歡迎頁的版本（PUB-R7）；前端要在第一次 render 之前移除這些 tag，因為 React 不會取代既有的同名 tag。不在預設的 tag 加上標記、等 React 插入同名的 tag 之後再移除，因為第一次 render 之前移除就能讓 head 裡只有一組 tag，不用另外判斷 React 插入了哪些 tag。完整討論見 [0010](../plans/archive/0010-frontend-vite-migration.md)。

### 交易紀錄、現金股利紀錄、買賣計畫與手續費折讓的編輯器

交易紀錄、現金股利紀錄、買賣計畫與手續費折讓的編輯器（`frontend/src/components/TradeRecordEditor/`、`CashDividendRecordEditor/`、`TradePlanEditor/`、`HandlingFeeDiscountEditor/`）共用 `frontend/src/components/RecordEditor/` 的段落、日期欄位、金額摘要與完成畫面。交易紀錄、現金股利紀錄與買賣計畫的編輯器的「股票」欄位都是 `StockPicker`，MKT-R20 的處理寫在 `StockPicker` 裡面。

- REC-R22 到 REC-R24 用到的庫存股數、「持股」與「最近記過」列出的股票，以及累計現金股利，前端都從 Redux 裡已經載入的交易紀錄與現金股利紀錄算出，不另外向後端要。REC-R23 的「前端還沒載入完使用者的紀錄」，指的是 slice 的 `hasLoaded` 還是 false 的時候。
- REC-R25 的昨收價是 `current-stock-info` 回應的 `close` 減去 `fluct_price`；使用者選好股票時，前端向後端要這檔股票的價格。
- REC-R3 的證交稅率表寫在前端的程式碼裡，交易紀錄與買賣計畫的編輯器（PLAN-R7）共用同一個試算函式；前端從後端的股票資料拿到每檔股票的證券類型（MKT-R23）。

  > 設計理由：稅率表放在前端的程式碼，不放在資料庫，也不由後端計算。預設手續費是使用者在編輯器裡打字時同步算出來的試算值，後端不計算也不驗證手續費，放在後端就得每改一個欄位問一次後端，或把規則再傳給前端；稅率表只在修法時才改，改了要有測試、經過 review 再上線，放在資料庫反而要另做管理介面。完整討論見 [0015](../plans/archive/0015-securities-tax-rates.md)。

- 成交股數上次用的單位存在 localStorage 的 `record_editor_quantity_unit`，不過這個單位是這個瀏覽器的設定、不是帳號資料，所以登出時不清除。
- 後端回額度不足時，前端先關掉最先開啟、而且沒有設定 `staysOpenOnQuotaExceeded` 的視窗，再顯示 `PlanUpsellModal`（見 BILL-R9）；交易紀錄、現金股利紀錄、買賣計畫與手續費折讓的編輯器視窗都設定了 `staysOpenOnQuotaExceeded`（REC-R7、PLAN-R5；手續費折讓不受額度限制，見 FEE-R13）。使用者在 `PlanUpsellModal` 點「查看 Standard 方案」時，前端關掉所有視窗再換頁，編輯器這時不顯示「捨棄變更？」。
- 窄版的編輯頁用 `visualViewport` 判斷鍵盤有沒有開著（`frontend/src/utils/useKeyboardViewport.ts`），`visualViewport` 的高度比 `document.documentElement.clientHeight` 少 150px 以上時，前端判斷鍵盤開著，把編輯頁固定在 `visualViewport` 的範圍內，讓主要按鈕留在鍵盤上方。

  > 設計理由：判斷鍵盤時跟 `clientHeight` 比，不跟 `window.innerHeight` 比，因為 iOS 26.2 模擬器的 Safari 為了讓被鍵盤蓋住的欄位露出來，會把頁面捲過文件的底端，`innerHeight` 也跟著少掉捲過頭的距離。2026-12 在 iOS 26.2 模擬器的 Safari 實測，鍵盤開著時，選好股票之後前端把焦點移到被鍵盤蓋住的「成交股數」，Safari 把頁面捲過文件的底端 176px，`innerHeight` 從 714 變成 538，`visualViewport` 的高度是 404，`innerHeight` 只比 `visualViewport` 的高度多 134px，不到 150px，所以跟 `innerHeight` 比時，前端判斷鍵盤沒開，金額摘要仍顯示所有內容，主要按鈕被鍵盤蓋住；這段期間 `clientHeight` 一直是 714。

- 2026-12 在 iOS 26.2 模擬器實測，交易紀錄、現金股利紀錄、買賣計畫與手續費折讓的編輯頁在 Safari 裡，以及交易紀錄、現金股利紀錄與買賣計畫的編輯頁在加到主畫面的網頁 App 裡，鍵盤開著時，主要按鈕都在鍵盤上方，有焦點的欄位與「股票」欄位的清單都沒有被金額摘要蓋住。實測的操作包括選好股票之後焦點自動移到「成交股數」、點開編輯頁裡收合的段落、在 Safari 裡用鍵盤上方的箭頭換到下一個欄位，以及用注音輸入法在「股票」欄位搜尋股票。Android Chrome 還沒有實測，要測的項目記在 roadmap 的「介面回饋與導覽修正」。
- 編輯器的 `.body`（窄版編輯頁與可用寬度不到 960px 時的捲動區）或它的子元素大小改變時，前端把超出可捲範圍的 `scrollTop` 拉回範圍內（`frontend/src/utils/useClampScrollTop.ts`），因為 iOS 的 WebKit 在手指按著捲動區時不一定會自己拉回。2026-12 在 iOS 26.2 模擬器加到主畫面的網頁 App 裡實測，窄版的新增交易紀錄編輯頁打開「股票」的建議清單、往下捲到 `scrollTop` 是 359 之後，在清單外拖動讓鍵盤收起：可捲範圍先因為編輯頁變高縮成 133，接著 `StockPicker` 在欄位失去焦點 100ms 後收起清單，可捲範圍又縮成 0，`scrollTop` 卻一直停在 359，編輯頁不能再捲，畫面就卡在往上偏移的位置。可捲範圍一次就縮到 0 時，WebKit 會把 `scrollTop` 重設成 0，所以只有內容在手指按著時分兩次縮短才會卡住。等 WebKit 在這種情況會自己把 `scrollTop` 拉回範圍內，就可以拿掉這個 hook。
- 日期欄位是 `type="date"` 的 input，前端在 `change` 事件的值是空字串時，把欄位恢復成原本的日期。2026-11 在 macOS 的 Chrome 158 實測，焦點在日期欄位時按 Backspace，Chrome 會清空年、月、日其中一格，並觸發值是空字串的 `change` 事件，恢復之後欄位仍是原本的日期；iOS Safari 與 Android Chrome 的日期選擇器的「清除」還沒有實測，要測的項目記在 roadmap 的「介面回饋與導覽修正」。

### Bottom Sheet

前端依下面的實測，處理窄版的 bottom sheet（`frontend/src/components/BottomSheet/`）遇到螢幕鍵盤、觸控與焦點時的行為：

- iOS 的鍵盤開著時（跟編輯頁一樣用 `useKeyboardViewport` 判斷），前端把 bottom sheet 的底部貼在 `visualViewport` 的底端，最大高度是 `visualViewport` 的高度減 20px。2026-12 在 iOS 26.2 模擬器的 Safari 實測，iPhone 17 Pro 的鍵盤開著時，`visualViewport` 的高度是 377px，底端在 Safari 網址列的上緣；網址列、鍵盤上方的工具列與鍵盤都是半透明的，會透出 bottom sheet 下方的頁面，所以前端讓 bottom sheet 往下延伸一塊跟 bottom sheet 同色的背景，蓋住 `visualViewport` 底端以下的區域。Android Chrome 的鍵盤蓋在頁面上（見「判斷螢幕鍵盤有沒有打開」），所以前端在 Android Chrome 改用 `env(keyboard-inset-height)` 讓 bottom sheet 留在鍵盤上方，這項行為還沒有實測，要測的項目記在 roadmap 的「介面回饋與導覽修正」。
- 同一次實測中，使用者點 bottom sheet 裡的文字框時，Safari 為了讓文字框露在鍵盤上方，在鍵盤彈出的同時把頁面往下捲 410px，bottom sheet 後面的頁面因此跳動，而 bottom sheet 本來就會貼在鍵盤上方，不需要這次捲動。實測時前端在 `focus` 事件裡把文字框移到畫面頂端，Safari 照樣捲動 410px，所以捲動的距離看來跟文字框當下的位置無關。因此使用者點 bottom sheet 裡還沒取得焦點、可以輸入文字的欄位時，前端在 `touchend` 事件裡呼叫 `preventDefault()`，改用 `focus({ preventScroll: true })` 讓欄位取得焦點，再用 `document.caretPositionFromPoint` 把游標放在點的位置；瀏覽器不支援 `document.caretPositionFromPoint` 時，前端把游標放在文字最後。這樣做之後，鍵盤彈出時頁面與 `visualViewport` 都不捲動。長按與拖動仍由 Safari 處理。

  > 設計理由：前端不等 Safari 捲動之後再把頁面捲回原位，因為頁面會先往下再往上，使用者看得到這次跳動。

  bottom sheet 打開時，前端不用 React 的 `autoFocus` 讓欄位取得焦點，因為 `autoFocus` 呼叫的 `focus()` 也會讓 Safari 捲動頁面；改由 Radix 的 Dialog 在打開時用 `preventScroll` 讓第一個欄位取得焦點。

- 鍵盤開著時，使用者的手指一碰到 bottom sheet 的頂端，前端就讓有焦點的欄位失去焦點，收起鍵盤，跟原生 App 拖動 bottom sheet 時一樣。拖動時 bottom sheet 的頂端跟著手指移動，不會先落到鍵盤收起之後的位置。2026-12 在 iOS 26.2 模擬器的 Safari 實測，個股筆記的 bottom sheet 開著鍵盤時，點一下 bottom sheet 的頂端，鍵盤收起，bottom sheet 回到頁面底部。Android Chrome 還沒有實測，要測的項目記在 roadmap 的「介面回饋與導覽修正」。

- Radix 的 Dialog 在觸控時，等手指離開之後的 `click` 事件才判斷這次點擊是不是在 Dialog 外面。同一次實測中，在個股筆記的 bottom sheet 上方的「捨棄變更？」確認視窗點「繼續編輯」時，確認視窗在 `click` 事件之前就關閉了，bottom sheet 把這次點擊當成點在自己外面，又顯示一次「捨棄變更？」。所以 `click` 事件的 target 已經不在 DOM 裡時，bottom sheet 與 `Modal` 不把這次點擊當成點在外面（`frontend/src/utils/modal.ts` 的 `isTapOnClosedLayer`）。

- 視窗（`Modal`）或 bottom sheet 關閉時，前端把焦點還給打開之前有焦點的元素（`frontend/src/utils/useReturnFocusOnClose.ts`），規則如下：
  - 這個元素有一部分看得到時，前端用 `focus({ preventScroll: true })`，頁面不捲動。

    前端判斷這個元素看不看得到時，同時看 viewport 的上下範圍，以及每一層裁切這個元素的捲動容器（例如寬版買賣計畫頁的列表）的上下範圍。

    2026-12 在 iOS 26.2 模擬器的 Safari 實測，從交易紀錄的編輯頁返回歷史紀錄頁之後，有焦點的是比螢幕高的內容區；這時打開 bottom sheet（當時長按一列會打開 bottom sheet），再點 bottom sheet 外面關閉，焦點回到內容區時 Safari 把頁面往下捲了 65px，列表因此往上移。前端加上 `preventScroll` 之後，Safari 不再捲動頁面。

  - 這個元素整個看不到時，前端不加 `preventScroll`，讓瀏覽器把頁面捲到這個元素。

    例如使用者在寬版的編輯器視窗改了買賣計畫的目標價，這筆計畫的那一列重新排序之後，被排到列表的捲動範圍以外。

  > 設計理由：這個元素整個看不到時，前端仍讓瀏覽器捲動，因為用鍵盤操作的使用者要看得到焦點在哪裡（ui-guidelines.md 的「焦點位置清楚可見」），瀏覽器不捲動的話，焦點會停在畫面外的元素上。

### 確認視窗與上一頁

前端在視窗（`Modal`）或 bottom sheet 開啟時，各自在瀏覽紀錄加上一筆；使用者按上一頁離開這一筆時，前端照視窗的取消按鈕或 bottom sheet 的關閉處理。處理後視窗仍開著時（例如編輯器先顯示「捨棄變更？」確認視窗），前端再加回這一筆，讓使用者下一次按上一頁時仍先由這個視窗處理。

前端不替開在編輯器、bottom sheet 或編輯頁上方的確認視窗（`manageHistory={false}` 的 `Modal`，例如「捨棄變更？」與從編輯器開啟的刪除確認）另外加一筆，而是用 React Router 的 `useBlocker` 攔下上一頁：Router 先把網址退回原本的那一筆，前端再照確認視窗的取消按鈕處理，所以下面的編輯器或頁面不會收到這次上一頁。使用者按下確認視窗的送出按鈕之後，前端就不再攔，因為在窄版的編輯頁選「捨棄變更」時，前端會用上一頁回到開啟編輯頁之前的頁面。`useBlocker` 只在 data router 裡能用，所以測試要用 `frontend/src/testing/router.tsx` 的 `TestRouter`，不能用 `MemoryRouter`。

2026-12 在 iOS 26.2 模擬器的 Safari 實測，窄版編輯頁的「捨棄變更？」、從編輯頁開啟的刪除確認，以及個股筆記 bottom sheet 上方的「捨棄變更？」開著時，按 Safari 工具列的上一頁，確認視窗關閉，下面的編輯頁或 bottom sheet 維持原樣，畫面沒有先退回上一頁再回來。從畫面左緣滑動返回的手勢，模擬器的觸控操作觸發不了，還沒有實測。

> 設計理由：前端不替確認視窗另外加一筆瀏覽紀錄，因為如果加了，確認視窗跟下面的編輯器同時關閉時（例如使用者按「捨棄變更」），兩者都要退回自己加的那一筆，但編輯器關閉時網址還停在確認視窗加的那一筆，前端只退得回一筆，瀏覽紀錄裡會多留一筆。

### 圖表

前端的 ECharts 圖表一律透過 `Chart`（`frontend/src/components/Chart/`）render，不直接使用 `echarts-for-react`。圖表顯示 tooltip 時，使用者在圖表以外的地方按下（`pointerdown`），`Chart` 就對這張圖表的 zrender 依序送出落在圖表外的 `mousemove` 與 `mouseout`，ECharts 收到這兩個事件後，收起 tooltip、指示線與點到的資料點標記，長條與扇形也恢復原狀。不過使用者在圖表上按下時，`Chart` 不送這兩個事件，由 ECharts 改顯示按到的那一點。ECharts 在游標移出圖表時才收起 tooltip、指示線與資料點標記，觸控沒有移出這個動作，使用者按下圖表以外的地方時，瀏覽器也不會把這次的 pointer 事件送到圖表，所以沒有 `Chart` 時，觸控叫出的 tooltip 會一直留在畫面上。2026-12 在 iOS 26.2 模擬器的 iPhone 17 Pro 上，用 Safari 實測，在儀表板點投入金額的折線圖，叫出 tooltip 之後點下方時間區間切換列左側的空白處，tooltip、指示線與資料點標記都收起；點市值圓餅的一塊、點圖表以外的地方，再點同一塊，tooltip 出現，扇形也再次放大。

> 設計理由：`Chart` 不用 ECharts 的 `hideTip` action，因為 `hideTip` 只收起 tooltip，指示線與資料點標記會留著。`Chart` 也不只送 `mouseout`，因為 zrender 收到 `mouseout` 後，不會清掉它記錄的游標所在元件，使用者再點同一塊扇形時，tooltip 會出現，扇形卻不會放大；先送一次落在圖表外的 `mousemove`，zrender 才會清掉這筆紀錄。

ECharts 在 canvas 上畫文字，不套用頁面的 CSS `font-family`，所以 `Chart` 從 `body` 讀出 `font-family`，透過 theme 的 `textStyle.fontFamily` 交給 ECharts，圖表的文字與 tooltip 才會跟頁面用同一套字型（見 `ui-guidelines.md` 的「Design Token、共用元件與圖示」）。圖表先畫好、字型檔才下載完成時，canvas 上的文字會一直是後備的系統字型，所以 `Chart` 在 `document.fonts` 發出 `loadingdone` 時呼叫 `resize()` 重畫圖表。

2026-12 在 macOS 的 Chrome 實測時，用沒有任何 cache 的瀏覽器設定檔開啟儀表板，並讓每個字型檔延遲 4 秒才回應，圖表都在字型檔下載完成前就畫好，結果如下：

- 拿掉 `Chart` 在 `loadingdone` 時重畫圖表的處理時，投入金額折線圖的刻度（包括「日」與「M」）一直是系統字型。
- 保留這個處理時，字型檔下載完成後，刻度換成 Chiron GoRound TC，跟字型檔存進 HTTP cache 之後重新載入時畫出的刻度相同。

同月在 iOS 26.2 模擬器的 iPhone 17 Pro 上，用 Safari 第一次開啟改用這套字型的儀表板，頁面文字與投入金額折線圖的刻度都是 Chiron GoRound TC。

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

2026-10 在綠界的 stage 環境（測試特店 3002607）實測的結果如下：

- `QueryCreditCardPeriodInfo` 回傳的 `TotalSuccessTimes` 算進第一次扣款，`ExecLog` 也列出第一次扣款，所以剛付款的定期扣款，`TotalSuccessTimes` 是 1。
- 請綠界終止已經終止的定期扣款時，`CreditCardPeriodAction` 回傳 `RtnCode` `90100149`（「該訂單狀態為停用中」），後端照 BILL-R22 算成終止成功；查詢這份定期扣款時，`RtnCode` 是 1，`ExecStatus` 是 `0`。
- 查詢與終止不存在的定期扣款時，分別回傳 `RtnCode` `10200047` 與 `90100150`。
- 綠界每期的扣款日從第一次授權的日期起算，還是從結帳建立的時間（`MerchantTradeDate`）起算、在扣款日的哪個時段扣款，以及第二期以後 `PeriodReturnURL` 送來的 `TotalSuccessTimes` 是不是跟查詢的結果一樣算進第一次扣款，都還沒有實測，因為 stage 環境要等一個月才會扣第二期。要測的項目記在 roadmap 的「訂閱流程少見情況的修正」。

### 付款紀錄

後端用 `SubscriptionPayment` 記下每一筆付款與每期扣款，下面這些機制跨了好幾個檔案：

- `BillingProfile.initial_payment` 指向讓訂閱變成自動續訂中的那筆付款。這筆付款的 `provider_subscription_id`（綠界的 `MerchantTradeNo`）就是 BILL-R27 所說訂閱自己的定期扣款，`paid_at` 則是 BILL-R14 推算每期結束時間的起點。自動續訂中的訂閱一定有 `initial_payment`；沒有的話，後端不知道要向綠界查詢或終止哪一份定期扣款，所以停止自動續訂時回錯誤，每天的到期處理也不處理這份訂閱，只記下錯誤。
- 定期扣款成功的紀錄，`provider_request_id` 是「第一次付款的 `MerchantTradeNo`」加上 `P` 與 `TotalSuccessTimes`。後端從 `PeriodReturnURL` 的通知記下扣款，或照 BILL-R22 從查詢的結果記下扣款時，都用這個編號，所以只要兩邊的 `TotalSuccessTimes` 一樣算進第一次扣款，同一次扣款不論先從哪一邊記下，另一邊都會對到同一筆紀錄，本期只延後一次（BILL-R20）；通知這一邊還沒有實測（見「綠界的定期扣款」）。扣款失敗的紀錄改用 `F` 加上通知裡的 `Gwsr`（沒有 `Gwsr` 時用 `TradeNo`）。
- 訂閱已經是自動續訂中時，若另一筆付款成功（BILL-R27），後端會將這筆付款的 `provider_subscription_termination_pending` 欄位設為 true，直到綠界終止這筆付款的定期扣款。每天的到期處理依這個欄位再請綠界終止。
- 每天的到期處理逐份處理等待期內的訂閱，處理其中一份時綠界回傳錯誤的話，這份訂閱留到下一次再處理，不影響其他訂閱。

### 等待期的判定

等待期內的訂閱何時、依什麼判定這一期有沒有扣款成功，見 BILL-R21 與 BILL-R22。

> 設計理由：不依定期扣款失敗的通知判定，因為綠界文件對扣款失敗時會不會通知寫得前後不一致，依失敗通知判定的路徑可能永遠不會執行，仍要靠查詢處理沒收到通知的情況。在本期結束日的隔天查詢的代價是，本期在 00:00 結束的使用者，等待期最長約 27 小時 40 分。完整討論見 [0006](../plans/archive/0006-billing-fixes.md)。

### 等待期內停止自動續訂

等待期內停止自動續訂的處理見 BILL-R23。

> 設計理由：等待期內不能停止的話，知道卡片刷不過的使用者最多要等約一天才能重新訂閱；停止之前不查詢的話，後端漏收這一期的成功通知時，已經付了這一期的使用者會被當成未訂閱。完整討論見 [0006](../plans/archive/0006-billing-fixes.md)。

### 從綠界付款頁回到方案頁

2026-10 在 macOS 的 Chrome（headless）以 dev 環境實測，從綠界的付款頁按上一頁時，瀏覽器重新載入方案頁，沒有從 bfcache 還原。重新載入的網址帶著「確認訂閱 Standard」視窗加上的 `##`，下一個開啟的視窗再加上 `##` 時，新的歷史紀錄跟目前的網址相同，設定頁（`frontend/src/pages/Settings/Settings.tsx`）會從這筆重複的紀錄往回退，視窗因此一開啟就關閉，所以前端在 Router 初始化前，用 `replaceState` 清除重新載入後留下的 `##`、加號選單的 `#@` 與底部操作選單的 `#!`，保留路徑、查詢參數與 history state，且只在初始化時清除，避免影響操作中開啟的視窗與選單；其他網址片段保留。從 bfcache 還原的情況還沒有實測：前端在 `pageshow` 事件的 `persisted` 是 true 時關閉視窗，並讓付款週期的按鈕可以再點選（BILL-R17.2），這段處理只用手動觸發的 `pageshow` 事件確認過，要測的項目記在 roadmap 的「訂閱流程少見情況的修正」。

### 白名單

白名單存在 `standard_whitelist` 資料表，一位使用者一列，另外記錄加入的原因（`note`）與加入的時間。

> 設計理由：白名單不存成 `BillingProfile` 的欄位，因為後端有些地方會讀出整筆 `BillingProfile` 再整筆存回去，白名單存在同一列的話，開發者修改白名單時，修改可能被同時進行的這些處理蓋掉。分開存的代價是每次判定方案都要多查一次 `standard_whitelist`，不過這次查詢只是用 user id 透過 index 找出一筆資料。完整討論見 [0002](../plans/archive/0002-standard-whitelist.md)。

開發者用 management command `standard_whitelist` 把使用者加入或移出白名單，以及列出白名單上的使用者。

> 設計理由：白名單不用 Django admin 或 Taigu 裡的管理頁面維護，因為後端沒有啟用 Django admin，`User` 也沒有 `is_staff` 欄位，要另外做 staff 的權限與登入方式；也不寫在設定檔或環境變數裡，因為那樣每次修改白名單都要重新部署，或改 prod 的 `.env` 再重新啟動後端。完整討論見 [0002](../plans/archive/0002-standard-whitelist.md)。

## 使用統計

使用紀錄（USAGE-R1）存在 `daily_activity` 資料表，帳號刪除時一併刪除（USAGE-R2）。前端在 USAGE-R1 規定的時候呼叫 `open-session`，並帶上 `platform` 參數。舊版前端呼叫 `open-session` 時不會帶 `platform` 參數，後端照樣記下這一天，這一列的 `platform` 欄位是空的；同一位使用者同一天，`platform` 欄位是空的列也只有一列。

`open-session` 的 request 沒通過 CSRF 檢查時，前端依 ACCT-R16 處理，提示則依 USAGE-R1。

2026-10 在 macOS 的桌面 Chrome 實測時，瀏覽器的行為如下：

- 前端在 Chrome 的分頁裡執行時，`display-mode: standalone` 不成立，所以記成網頁。
- 從其他分頁切回 Taigu 的分頁時，頁面觸發 `visibilitychange`，前端呼叫 `open-session`，後端記下使用紀錄。
- 後端存下的 User-Agent 跟瀏覽器的 `navigator.userAgent` 相同，request 經過 Cloudflare 與 Nginx 之後沒有被改掉。

其他平台與情況還沒有實測，要測的項目記在 roadmap 的「依平台分開的統計」。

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

問題回報頁判斷內容有沒有超過 4 行（ADMIN-R12）時，先用 `-webkit-line-clamp: 4` 截斷內容，再比較截斷後的 `clientHeight` 與完整內容的 `scrollHeight`，`scrollHeight` 比 `clientHeight` 多超過 1px 才算截斷。2026-10 在 macOS 的 Chrome 156（headless）實測時，內容是 5 行、10 行，或是在 390px 寬的畫面上沒有換行的 600 個字時，`scrollHeight` 大於 `clientHeight`；內容剛好是 4 行短句時，兩者相同。其他瀏覽器還沒有實測。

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
