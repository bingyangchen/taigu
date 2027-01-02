# 前端的 Build、Service Worker 與頁面的 Head

## 前端的 Build

### Cloudflare Pages 專案的設定

Cloudflare Pages 專案的設定不在 repo 裡，目前的設定如下：

- Build command：`npm run build`。
- 輸出目錄：`frontend/build/`。
- Build watch paths：`frontend/*`，所以只有 `frontend/` 底下的檔案改變時才 build。
- Node 版本：由 Pages 讀 `frontend/.node-version` 決定。實際部署時，build log 顯示安裝的是這個檔案寫的版本，不是 Cloudflare 的預設版本。

> 設計理由：Pages 專案不設定環境變數 `NODE_VERSION`，因為 `NODE_VERSION` 與 `.node-version` 同時存在時哪一個優先還沒有實測。

### 支援的瀏覽器

前端支援的瀏覽器版本寫在 `vite.config.ts` 的 `browserToMinVersion`，也是前端的 build target。iOS 最低要 16.4，所以只能升到 iOS 15 的 iPhone（例如 iPhone 6s、iPhone 7）可能無法使用 Taigu。

> 設計理由：不加上 `@vitejs/plugin-legacy` 支援更舊的瀏覽器，因為它會另外產生附 polyfill 的 bundle，service worker 也要多 precache 這一份。完整討論見 [0010](../../plans/archive/0010-frontend-vite-migration.md)。

前端的 SCSS 在有標準 CSS 屬性時只寫標準屬性，由 Autoprefixer 依 build target 的瀏覽器版本補上需要的前綴，例如 Safari 不支援 `user-select`，Autoprefixer 會補上 `-webkit-user-select`。

> 設計理由：不在 SCSS 裡手寫前綴，因為新寫的屬性漏了前綴時，stylelint 抓不到。

### 分批下載 JS 與 CSS

前端的 JS 與 CSS 依使用者什麼時候需要，分成以下幾個部分下載：

- 第一次載入的部分：每個人開啟 Taigu 時都會下載，包括不需要登入的頁面，以及各個頁面共用的程式碼。不需要登入的頁面用到的元件也都放在這裡，例如歡迎頁的安裝步驟說明，不等使用者點按鈕才下載，因為訪客的瀏覽器沒有 service worker 保留舊版的檔案，如果點了按鈕才下載，前端上線新版之後，還開著的舊版頁面就會下載失敗。
- 頁面程式（見 ACCT-R18）：`frontend/src/pages/loggedInPages.ts` 列出的所有頁面，由 `frontend/src/utils/loggedInPage.tsx` 一次下載。
- ECharts：放在獨立的檔案，跟頁面程式一起下載。前端改版時，只要 ECharts 的版本與用到的 ECharts 元件都沒有改變，這個檔案的檔名就不變，瀏覽器不用重新下載。
- 後台：見「後台的 Chunk」。

`vite.config.ts` 的 `checkFirstLoad` 在 build 時檢查第一次載入的 JS，裡面有 ECharts 或 `pages/Main`、`pages/Settings`、`pages/Admin` 底下的模組時，build 就會失敗。只要第一次載入的部分有一個檔案直接 import 了它們，所有訪客就會多下載這些程式碼，而畫面上看不出來，所以在 build 時擋下。PR 的檢查會 build 前端（見 deployment.md 的「Merge 前的檢查」），所以 build 失敗的 PR 不能 merge。

> 設計理由：頁面程式一次全部下載，不是每個頁面各自在使用者打開時才下載。各自下載的話，前端上線新版之後，還開著的舊版頁面可能下載不到其他頁面的檔案（service worker 還沒安裝完，或瀏覽器不能用 service worker 時，瀏覽器沒有保留舊版的檔案；新版在背景下載完之後，瀏覽器也會刪掉舊版的檔案，但是頁面可能還沒換版，見 UPDATE-R2），只能重新載入整頁，使用者填到一半的內容就不見了。一次全部下載的話，頁面畫出來之後，使用者在這些頁面之間切換都不用再下載。後台的程式碼不放進頁面程式，因為只有 superuser 會用到，放進去的話，每個使用者都要等後台的程式碼也下載完，才看得到頁面。

每個檔案都直接從共用元件自己的檔案 import 需要的元件。`frontend/src/components/` 底下沒有集中 export 所有元件的 `index.ts`，因為從那樣的檔案 import 任何一個元件，都會載入所有的共用元件，包括圖表。

## Service Worker

### 安裝與更新

使用者第一次進入要登入才能使用的頁面時，前端才安裝 service worker。

> 設計理由：前端不替還沒登入的訪客安裝 service worker，因為安裝時會下載 precache 清單上的所有檔案，連訪客用不到的頁面程式、ECharts 與後台也會下載。訪客在歡迎頁仍然可以安裝 Taigu：在 Chrome 159 實測，網站沒有 service worker 時，瀏覽器也會送出 `beforeinstallprompt`。

前端安裝 service worker 之後，瀏覽器每次載入整頁時，都會檢查 service worker 有沒有新版。載入整頁是指開啟或重新整理頁面，或前端呼叫 `location.reload()`；平常用 React Router 換頁時不會載入整頁，但是要換成新版的那一次換頁會（UPDATE-R2）。頁面開著時，前端也會定時請瀏覽器檢查（UPDATE-R1）。

Service worker 的檔案裡有 precache 清單，所以清單上的檔案或 service worker 自己的程式碼改變時，service worker 就有新版。只改後端或文件時，Cloudflare Pages 不會 build 前端，所以沒有新版。重新 build 同一份前端程式碼時，build 出來的檔案完全相同，也不會有新版。

瀏覽器發現新版時，先下載 precache 清單上的所有檔案，全部下載完才啟用新版的 service worker。任何一個檔案下載失敗時，瀏覽器就放棄這次更新，等下一次檢查再重新下載。啟用之後，每次載入整頁時，service worker 都用新版的前端回應，所以瀏覽器載入的一定是完整的一套前端。

新版的 service worker 啟用時，也會立刻接管已經開著的頁面（`controllerchange` 事件）。前端這時記下有新版，再依 UPDATE-R2 與 UPDATE-R4 決定什麼時候重新載入整頁。不過 service worker 接管頁面時，頁面不一定是舊版：

- 頁面原本沒有被 service worker 控制時，例如第一次安裝 service worker 時，service worker 接管頁面不算有新版。
- 使用者直接開啟公開頁面時，頁面本身可能已經是新版，但是前端分辨不出來，所以換頁時仍然會再重新載入一次。

> 設計理由：用 service worker 的更新機制發現並下載新版，不由前端自己比對版本、下載檔案，因為瀏覽器本來就會等整套檔案下載完才啟用新版。前端自己做的話，網路很慢時可能只拿到新版的 HTML，JS 還沒下載完，畫面就會空白。完整討論見 [0030](../../plans/archive/0030-auto-update-frontend.md)。

前端因為被後端拒絕而換版時（UPDATE-R4），先確認連得上 Cloudflare Pages，再取消註冊 service worker 並重新載入整頁。這時瀏覽器直接向 Cloudflare Pages 要頁面，所以拿到的一定是目前上線的前端，之後前端再照常安裝 service worker。使用者如果還開著另一個分頁，前端這時再安裝 service worker，瀏覽器會恢復使用舊版的 service worker（在 Chrome 159 實測）。所以在新版下載完之前，使用者再載入整頁時，拿到的可能又是舊版，前端被拒絕之後會再換版一次。

> 設計理由：前端被拒絕時，不等瀏覽器在背景下載完新版，因為只要有一個檔案一直下載失敗（例如裝置空間不足，或檔案被公司的網路擋下），瀏覽器裡的前端就會一直是太舊的版本，使用者完全不能用 Taigu。用 Chrome 159 與 iOS 26.2 模擬器的 Safari 實測，取消註冊之後重新載入，瀏覽器會直接向網站要頁面。完整討論見 [0030](../../plans/archive/0030-auto-update-frontend.md)。

頁面與 service worker 可能不是同一版。舊版頁面換版之前，由新版的 service worker 控制；使用者從公開頁面開啟 Taigu 時，新版頁面也可能暫時由舊版的 service worker 控制。所以修改頁面與 service worker 之間的訊息時（例如 `CLEAR_ACCOUNT_DATA`），要遵守以下規則：

- 不改變既有訊息的名稱與回覆的格式。
- 新增一種訊息時，舊版的 service worker 不認得，也不會回覆，所以頁面沒有收到回覆時也要能照常運作，例如改送既有的訊息。
- 前端不再送出某個訊息時，service worker 處理這個訊息的程式要先留著。等到後端拒絕所有還會送出這個訊息的舊版前端（見 deployment.md 的「不相容的 API 修改」），才能刪掉這段程式。

Service worker 啟用時，以及前端請 service worker 清除帳號資料時（見 login.md 的「Service Worker 與帳號資料」），service worker 都會刪除自己沒有用到的所有 cache，所以改名或不再使用某個 cache 時，不用另外寫程式刪除舊的 cache。

### Precache 的檔案

`vite-plugin-pwa` 把 `frontend/build/` 裡的 `index.html` 與 `assets/` 底下的檔案寫進 service worker 的 precache 清單，影片、字型檔與 `assets/404.html` 除外。

影片（`.mp4`）不進 precache，service worker 也不 cache 影片，因為 Safari 播放影片時用 Range request 分段取得檔案，而 Workbox 預設從 cache 回應整個檔案。影片不需要離線播放，所以不另外加上處理 Range request 的 `workbox-range-requests`。

瀏覽器要求 `assets/` 底下不存在的檔案時，Cloudflare Pages 要回 404，靠的是 `frontend/public/assets/404.html` 這個檔案。沒有這個檔案的話，Cloudflare Pages 會回 200 與 `index.html`。瀏覽器正在下載新版時，如果前端又上線另一個新版，要下載的檔案可能已經不存在，瀏覽器就會把 `index.html` 當成 JS 或 CSS 存進 precache，使用者重新整理之後，頁面仍然是壞的。

`404.html` 不能直接放在 `frontend/public/` 底下，否則使用者開啟 `/records` 這類網址時，Cloudflare Pages 也會回 404，而不是 `index.html`。

字型檔（`.woff2`）不進 precache。前端用的 Chiron GoRound TC 依 `unicode-range` 切成很多個字型檔，瀏覽器只下載頁面上出現的字所在的檔案。Service worker 在瀏覽器第一次取得某個字型檔時把它存進 `fonts` cache，之後從 cache 回應，所以離線時只有下載過的字型檔可用，其他字以系統字型顯示。

> 設計理由：不把字型檔放進 precache，因為 precache 會在安裝 service worker 時下載全部 118 個字型檔，共約 17 MB，瀏覽器就不能再依 `unicode-range` 只下載頁面用到的字型檔。後台的 chunk 為了避免舊版頁面載入失敗而留在 precache（見「後台的 Chunk」），但字型檔不必留在 precache，因為字型套件升版之後，舊版頁面要求的舊字型檔即使已經不在 Cloudflare Pages 上，也只是這些舊字型檔涵蓋的字改用系統字型顯示。

`vite-plugin-pwa` 用 `workbox-build` 產生 precache 清單，`workbox-build` 再用 `glob` 找出要放進清單的檔案。`frontend/package.json` 用 `overrides` 換掉 `workbox-build` 帶的 `glob`，因為那個版本有已知的漏洞。修改相關套件時，要注意以下幾點：

- 升級 `vite-plugin-pwa` 時，如果新版帶的 `glob` 已經修正這些漏洞，就刪掉這項設定。
- 把 `glob` 換成另一個大版本時，要比對更換前後的 precache 清單，因為 `overrides` 指定的版本不在 `workbox-build` 宣告支援的範圍內。如果 `workbox-build` 和新版的 `glob` 不相容，build 可能照樣成功，清單卻多了或少了檔案。

#### 後台的 Chunk

前端的後台頁面用 lazy load 載入，所以一般使用者開啟其他頁面時不會載入或執行後台的程式碼；不過 service worker 照常 precache 後台的 chunk。

> 設計理由：後台的 chunk 不排除在 precache 之外，因為 service worker 用 cache 裡的舊版 `index.html` 回應頁面載入，排除的話，前端每次上線新版之後，舊版頁面要求的舊版後台 chunk 已經不在 Cloudflare Pages 上，後台會載入失敗。完整討論見 [0004](../../plans/archive/0004-admin-console.md)。

## 公開頁面的 Prerender

`npm run build` 完成後，`postbuild` 執行 `frontend/scripts/prerender.mjs`，用 Vite 的 SSR build 把 `frontend/src/prerender.tsx` build 成在 Node 執行的程式，再用 `renderToString` 產生 `/welcome`、`/privacy-policy`、`/terms-of-service` 三個頁面的內容與 head tag，寫進 `index.html` 的副本，存成 `welcome.html` 這類 HTML 檔。Cloudflare Pages 直接用這些檔案回應這三個網址，其他頁面的網址都回 `index.html`（使用者看到的結果見 PUB-R7）。

這三個網址列在 `frontend/src/publicPages.ts`，prerender 依這份清單產生 HTML，`service-worker.ts` 也依這份清單讓 service worker 不用 app shell 回應這三個網址。

> 設計理由：Prerender 用 Vite 的 SSR build 產生 HTML，不用 headless Chrome 擷取 build 出來的頁面，因為 SSR build 與 client build 用同一份 Vite 設定，產生的 class name 與 asset 的網址都相同，而且 build 時不用安裝 Chrome。完整討論見 [0010](../../plans/archive/0010-frontend-vite-migration.md)。

這三個頁面在 Node 裡 render，所以頁面與它們 import 的模組在載入與 render 時，都不能讀取 `window`、`localStorage`、IndexedDB 這類只有瀏覽器才有的 API，讀取時 `npm run build` 會失敗。

## 頁面的 Head

每個頁面用 `PageMeta`（`frontend/src/components/PageMeta/PageMeta.tsx`）render React 19 原生的 `<title>`、`<meta>`、`<link>`，React 把這些 tag 放進 head，換到其他頁面時移除舊頁面的 tag。Prerender 也用這些頁面產生 HTML 裡的 head tag，所以頁面的 metadata 只寫在頁面裡。

> 設計理由：Metadata 不抽成頁面與 prerender 共用的常數，因為以後新增公開頁面時，要記得同時把 metadata 登記到 prerender。也不用 `react-helmet-async`，因為要改寫全部用到 `PageMeta` 的頁面，以後升級 React 時也要等這個套件支援新版。完整討論見 [0010](../../plans/archive/0010-frontend-vite-migration.md)。

### 前端啟動時移除預設的 Head Tag

`index.html` 的 head 裡寫著歡迎頁版本的頁面標題、頁面說明、canonical 與分享預覽的 tag（PUB-R7）。前端在第一次 render 之前，移除 head 裡 `PageMeta` 會 render 的每一種 tag（`PageMeta.tsx` 的 `PAGE_META_TAGS`），所以每個頁面都要用 `PageMeta` 寫出頁面標題。Prerender 產生的 HTML 也一樣，前端先移除這幾種 tag，再由 React 插入頁面用 `PageMeta` 寫的 tag。

> 設計理由：`index.html` 要保留預設的 tag，因為不執行 JavaScript 的 client 抓取非公開頁面的網址時，要讀到歡迎頁的版本（PUB-R7）；前端要在第一次 render 之前移除這些 tag，因為 React 不會取代既有的同名 tag：以 React 19.3 實測，head 裡已經有 canonical 時，React 把自己的 canonical 加在 head 的最後面，head 裡就有兩個 canonical。在預設的 tag 加上標記、等 React 插入同名的 tag 之後再移除有標記的 tag 也可行，但第一次 render 之前就移除的話，head 裡只會有一組 tag，不用另外判斷 React 插入了哪些 tag。完整討論見 [0010](../../plans/archive/0010-frontend-vite-migration.md)。

### 封面圖的版本號

分享預覽的封面圖網址帶有版本號（PUB-R8）。換掉 `frontend/public/cover.jpg` 時，要同時把 `index.html` 裡 `og:image` 與 `twitter:image` 的版本號加一。

> 設計理由：圖片的網址沒變時，Facebook 會沿用之前抓過的圖，所以[官方文件](https://developers.facebook.com/docs/sharing/webmasters/images)要求換圖時也換網址。版本號放在 query string，不放在檔名裡，這樣 `https://taigu.tw/cover.jpg` 這個舊網址也會回傳新圖。

## `manifest.json` 的 `id`

`manifest.json` 的 `id` 是 `/`。

> 設計理由：`navigator.install()` 要求 manifest 有 `id`，所以先設好 `id`，之後改用 `navigator.install()` 時就不用再改 manifest；`/` 跟沒有 `id` 時瀏覽器用 `start_url` 算出來的值相同，所以已經安裝的 PWA 不受影響。
