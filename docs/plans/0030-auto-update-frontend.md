---
id: "0030"
title: auto-update-frontend
status: draft
specs:
  - docs/specs/architecture.md
  - docs/specs/architecture/deployment.md
  - docs/specs/architecture/frontend-build.md
  - docs/specs/architecture/frontend-data.md
  - docs/specs/capabilities/app-updates.md
  - docs/specs/capabilities/public-pages.md
depends_on: []
---

# 0030 前端自動換成新版

## 目標

前端上線新版之後，瀏覽器會在背景下載新版，使用者換頁或重新開啟 Taigu 時就換成新版，平常不會打斷正在看或填寫的畫面。後端也能拒絕太舊的前端，所以修改 API 時，後端只需要暫時支援舊的用法，新版前端上線一天之後就能刪掉，不用再留著長期向下相容的程式。

## 範圍

- 前端：
  - 頁面開著時，定時請瀏覽器檢查 service worker 有沒有新版（UPDATE-R1）。
  - 使用者換頁時換成新版；頁面還沒畫出來時，新版下載完就立刻換（UPDATE-R2）。現在的前端在 `controllerchange` 事件發生時就換到 `/` 並重新載入，這段程式要拿掉。
  - 每個送給後端的 request 都帶上 API 版本號。後端拒絕 request 時，前端照 UPDATE-R4 處理。
  - Service worker 啟用時，刪除自己沒有用到的所有 cache，取代現在寫死舊 cache 名稱的 `OLD_API_CACHE_NAMES`。
  - IndexedDB 改用資料庫的版本號判斷格式（見 frontend-data.md 的「資料的格式改變時」），並移除 `tradeRecordsCacheVersion` 與大盤指數的 key 前面的 `exchange-date:`。
  - 加上 `frontend/public/assets/404.html`，讓 `assets/` 底下不存在的檔案回 404（見 frontend-build.md 的「Precache 的檔案」）。
- 後端：檢查 API 版本號，拒絕太舊的前端（UPDATE-R3）。
- 開發工具：在 `make test` 與 PR 的檢查裡，比對前端的 API 版本號與後端接受的最低 API 版本號（見 deployment.md 的「不相容的 API 修改」）。

### 刻意不做的事

- 不在上線的那一刻就讓所有頁面換成新版。使用者一直停在同一頁時，會繼續用舊版；上線之後第一次開啟 Taigu 時，看到的也可能是舊版。後端會拒絕太舊的前端，所以不影響刪掉舊的用法。
- 瀏覽器沒有安裝 service worker 時（例如訪客開著歡迎頁或登入頁），不在背景下載新版。這時每次開啟頁面，用的都是目前上線的前端；頁面開著太久，在登入時被後端拒絕的話，畫面會請使用者換頁或重新整理，換頁時前端會重新載入整頁（UPDATE-R4）。
- 換版之後不還原選好的分頁、搜尋文字與捲動位置，跟使用者自己重新整理一樣。
- 不改變部署的流程與順序。前端仍然比後端早上線，不相容的 API 修改分成三個 PR 上線。
- 資料庫的修改仍然要向下相容。部署失敗時 container 會回到上一個版本，上一個版本的後端也要能用新的資料庫結構正常運作。
- 不處理 Mobile App，已經記在 roadmap 的「Mobile App」。

## 決策

### 怎麼保證後端不用一直支援舊版前端

- 選項：
  1. 只靠前端自己換成新版。
  2. 後端拒絕太舊的前端，前端平常也會自己換成新版。
  3. 前端跟後端保持連線（例如 WebSocket），上線新版時由後端通知。
- 取捨：
  - 第 1 種做法一定會有漏掉的頁面，例如使用者一直沒有換頁或關閉的頁面。這些頁面仍會用舊的用法呼叫後端。
  - 第 3 種做法要讓 1 GB 記憶體的主機替每個開著的頁面維持一條連線，而且連線中斷時一樣收不到通知，所以還是要有第 2 種做法。
- 結論：選 2。後端拒絕太舊的前端，才能保證舊的用法不會再被呼叫；前端自己換成新版，則讓大多數頁面不會被拒絕。

### 什麼時候換成新版

- 選項：
  1. 新版下載完就立刻重新載入。
  2. 使用者換頁或重新開啟時才換。
  3. 顯示「有新版，請重新整理」，讓使用者自己決定。
- 取捨：
  - 用第 1 種做法的話，畫面會在使用者眼前自己重新載入，而且會很常發生，因為 2026-11-27 到 2026-12-27 之間，前端的修改就 merge 了 84 次。前端還要判斷使用者是不是正在操作，並在重新載入之後還原選好的分頁、搜尋文字與捲動位置。
  - 用第 2 種做法的話，使用者一直停在同一頁時，會繼續用舊版。
  - 用第 3 種做法的話，使用者可以一直不理會。
- 結論：選 2，這是開發者的決定。後端會拒絕太舊的前端，所以晚一點換版沒有關係。例外是頁面還沒畫出來時，新版下載完就立刻換，因為這時換版不會打斷使用者，繼續用舊版反而可能下載不到舊的頁面程式。

### 怎麼發現並下載新版

- 選項：
  1. 用 service worker 的更新機制。
  2. 前端自己定時比對版本、下載檔案，開啟頁面時也先向 Cloudflare Pages 要最新的頁面。
- 取捨：
  - 用第 1 種做法的話，上線之後第一次開啟時，看到的可能是舊版；沒有 service worker 的訪客開著的頁面也不會換版。
  - 用第 2 種做法的話，每次開啟都多等一次網路往返，從台灣的固網實測約 0.5 秒。網路很慢時，瀏覽器可能只拿到新版的 HTML，JS 卻下載不完，畫面就會空白，所以前端得自己確認整套檔案都下載完，等於重做一次 precache。
- 結論：選 1。瀏覽器本來就會等整套檔案下載完才啟用新版。

### 前端被後端拒絕時怎麼拿到新版

- 選項：
  1. 等瀏覽器在背景下載完新版。
  2. 取消註冊 service worker，再重新載入整頁，直接向 Cloudflare Pages 要目前上線的前端。
- 取捨：
  - 用第 1 種做法的話，只要有一個檔案一直下載失敗，瀏覽器裡的前端就會一直是太舊的版本，使用者完全不能用 Taigu。下載正常時，使用者也要等所有檔案下載完才看得到頁面，連這一頁用不到的 ECharts 與後台也要等。沒有 service worker 的瀏覽器還要另外處理。
  - 用第 2 種做法的話，前端要另外確認連得上 Cloudflare Pages，並避免一直重新載入。
- 結論：選 2。後端已經拒絕頁面正在執行的前端，所以一定要能換成新版。

### 使用者的操作被後端拒絕時怎麼處理

- 選項：
  1. 立刻換版，再請使用者重做一次。
  2. 當成操作失敗，留在原本的畫面。
- 取捨：
  - 用第 1 種做法的話，使用者填好的內容會不見。
  - 用第 2 種做法的話，使用者要自己換頁或重新整理，才會換成新版。
- 結論：選 2。

### 不相容的 API 修改怎麼上線

- 選項：
  1. 一個 PR，並改成後端部署成功之後才上線前端。
  2. 兩個 PR：先讓後端支援新舊兩種用法，再讓前端改用新的用法，並從後端刪掉舊的。
  3. 三個 PR：先讓後端支援新舊兩種用法，再讓前端改用新的用法，新版前端上線一天之後，再從後端刪掉舊的。
- 取捨：
  - 第 1 種做法要改掉 Cloudflare Pages 的自動部署。後端先上線的話，前端上線之前的一兩分鐘，所有使用者都會被後端拒絕，而且還沒有新版可以換。
  - 用第 2 種做法的話，新版前端上線一兩分鐘之後，後端就開始拒絕舊版前端，還沒換頁的人儲存時都會失敗。Revert 第二個 PR 時，也會有一兩分鐘是舊版前端呼叫已經刪掉舊用法的後端。
  - 第 3 種做法多一個只改後端的小 PR，後端也多支援舊的用法一天。
- 結論：選 3。這個 plan 要避免的是長期向下相容，暫時支援舊的用法沒有關係。

### API 版本號用什麼表示

- 選項：
  1. 用前端的 build 版本或 commit。
  2. 在程式碼裡另外寫一個數字，有不相容的 API 修改時才加一。
- 取捨：
  - 用第 1 種做法的話，開發者不用自己改數字，但是即使 API 沒有改變，每次上線新版前端之後，後端也會拒絕其他版本的前端。
  - 第 2 種做法要靠開發者記得加一。
- 結論：選 2，才不會每次上線之後，還沒換頁的使用者儲存時都失敗。

### API 版本號怎麼傳給後端

- 選項：
  1. 寫在網址裡，例如 `/api/v2/`。
  2. 放在自訂的 header，例如 `X-Api-Version`。
  3. 放在 `Accept` header 的參數，例如 `Accept: application/json; version=1`。
- 取捨：
  - 用第 1 種做法的話，每種版本都有自己的網址，後端得同時留著好幾個版本的 endpoint。
  - Prod 的前端與後端不同網域，所以用第 2 種做法的話，瀏覽器連讀取資料都要先送 preflight，每個網址都多一次往返。
  - 第 3 種做法不會多送 preflight，已經在 Chromium 156 與 iOS 26.2 模擬器的 Safari 實測。
- 結論：選 3。

### 在哪裡比對前端與後端的 API 版本號

- 選項：
  1. 在 `lint-and-test.yaml` 加一個 job，並設成 `main` 的 required status check。
  2. 放進現有的 job，例如「Check spec scenarios」。
- 取捨：
  - 後端接受的最低 API 版本號大於前端的 API 版本號時，所有使用者都不能使用 Taigu，所以這項檢查一定要能擋下 PR。
  - 第 2 種做法不用改 GitHub 的 ruleset，但是現有的 job 都跟這項檢查無關，之後的人看不出它為什麼在那裡。
- 結論：選 1。

### IndexedDB 的格式版本放在哪裡

- 選項：
  1. 每個 table 各自在 `metadata` 記一個版本，像現在的 `tradeRecordsCacheVersion`。
  2. 用 IndexedDB 資料庫本身的版本號，格式改變時清空所有 table。
- 取捨：
  - 第 1 種做法每多一種資料就要多一個版本與一段比對的程式，大盤指數的收盤指數就是因為沒有版本，才在 key 前面加上 `exchange-date:` 來避開舊資料。而且換到新版之後，還開著的舊版分頁仍會寫入舊格式的資料。
  - 第 2 種做法每次改變格式時，前端要重新讀取全部的交易紀錄與收盤指數，但是格式很少改變。
- 結論：選 2。

## 做法要點

### 這個 Plan 上線時

- 前端的 API 版本號從 1 開始，後端接受的最低 API 版本號先設成 0，所以上線這個 plan 時，後端不會拒絕任何前端，前端與後端哪一個先上線都沒有關係。第一次有不相容的 API 修改時，後端才開始拒絕沒有帶 API 版本號的舊版前端。
- 還開著的舊版頁面不會照 UPDATE-R2 換版，而是像現在這樣換到 `/` 並重新載入。換成這個 plan 的版本之後，才會照 UPDATE-R2。
- 這個 plan 之前的前端被後端拒絕時，會直接顯示回應的 `message`，所以 `message` 就寫 UPDATE-R4 的「Taigu 已更新到新版，請換頁或重新整理後再試一次。」，新舊前端都能用。
- PR 裡新增的 CI job 通過之後，在 merge 之前先問開發者，再把它加進 `main` 的 ruleset 的 required status checks。

### 前端

- 用 Chrome 159 與一個簡化的 service worker 實測過 service worker 的更新機制：
  - 新版的 JS 回 404 時，新版沒有啟用，重新載入之後仍是完整的舊版。
  - 新版的 JS 還在下載時，頁面仍是舊版；下載完之後發生 `controllerchange`，下一次載入整頁時就是新版。
  - 同一個新版第一次下載失敗之後，再呼叫 `registration.update()` 會重新下載。
  - 沒有新版時，不會發生 `controllerchange`。
- `https://taigu.tw/service-worker.js` 的 `Cache-Control` 是 `max-age=14400`，不過瀏覽器檢查 service worker 有沒有新版時不看 HTTP cache。Cloudflare 每次也都向來源確認（`cf-cache-status` 是 `REVALIDATED`），所以不用改這項設定。
- 前端被拒絕而換版時（UPDATE-R4），用 `registration.unregister()` 取消註冊 service worker，再重新載入整頁。用 Chrome 159 與 iOS 26.2 模擬器的 Safari 實測，前提是新版有一個檔案一直回 404：
  - 只重新載入時，頁面仍是舊版。
  - 取消註冊之後再重新載入，頁面就是新版，`history.state` 與網址都沒有改變。還開著另一個分頁時也一樣。
  - 還開著另一個分頁時，前端再註冊一次 service worker，瀏覽器會恢復使用舊版的 service worker（只在 Chrome 測過）。剛換版的頁面沒有被 service worker 控制，所以不受影響；但是在新版下載完之前，每次再載入整頁，頁面都可能又是舊版，前端被拒絕之後就要再換版一次。
- 取消註冊之前，先向 Cloudflare Pages 要 `/service-worker.js`，收到成功的回應才算連得上。這個檔案不在 precache 裡，所以 service worker 不會用 cache 回應。這個 request 要加上 `cache: "no-store"`，因為這個檔案的 `Cache-Control` 是 `max-age=14400`。不加的話，前端確認過一次之後，瀏覽器在 4 小時內都會用 HTTP cache 回應，前端連不上 Cloudflare Pages 時也會判斷成連得上（已在 Chrome 159 實測）。
- 為了避免一直重新載入，前端因為被拒絕而換版之前，先在 sessionStorage 記下這次換版，等後端接受任何一個 request 之後，前端再清除這筆紀錄。再被拒絕時，如果這筆紀錄還在，前端就不自動換版，等使用者換頁或點「重試」（UPDATE-R4）。
- 前端呼叫 `location.reload()` 之後，瀏覽器載入新的頁面之前，舊頁面的程式還會繼續執行，而 `Main.tsx` 每次換頁都會送出 `account/me` 與 `account/open-session`。Access token 剛好過期的話，前端就會在重新載入的途中更新 access token，使用者可能因此被登出。所以使用者換頁時，要在換到的頁面送出任何 request 之前，就決定要不要換版。決定換版之後，`utils/api.ts` 不再送出任何 request，還在等回應的 request 得到 401 時也不更新 access token。
- 換版時要保留瀏覽紀錄（UPDATE-R2）。先讓 router 完成這次換頁，再呼叫 `location.reload()`，不要用 `location.assign()`。用 Chrome 159 實測：
  - `location.reload()` 會保留 `history.state`，所以 `navigateBack` 照常運作，React Router 的 `location.state` 也還在。按上一頁時，瀏覽器回到換頁之前的那一頁，畫面仍是新版。
  - `location.assign()` 會讓 `history.state` 變成 `null`，`navigateBack` 就會換到預設的頁面。按上一頁時，瀏覽器還會從 bfcache 還原舊版的頁面。
- 決定換版之後，每次收到 `popstate` 都要再呼叫一次 `location.reload()`。呼叫 `location.reload()` 之後，前端如果又退回一筆瀏覽紀錄，瀏覽器就會取消重新載入，使用者會停在不再送出 request 的舊頁面。前端關閉視窗或 bottom sheet 時，都可能退回一筆瀏覽紀錄，例如登出時，`Overview.tsx` 先換到登入頁，登出確認視窗關閉時再呼叫 `navigate(-1)`。用 Chrome 159 依登出時的順序操作瀏覽紀錄，只呼叫一次 `location.reload()` 時，瀏覽器沒有重新載入；收到 `popstate` 時再呼叫一次 `location.reload()`，瀏覽器就會重新載入。
- 頁面還沒畫出來時也要先讓 router 完成換頁，再呼叫 `location.reload()`。使用者從公開頁面或 404 頁面換過來時，網址列在 `requireLogin` 結束之前還是前一頁的網址，所以決定換版之後，`requireLogin` 要先結束，讓 router 把要去的網址寫進瀏覽紀錄。這段期間前端繼續顯示讀取畫面，因為頁面程式可能還沒下載。
- Workbox 啟用新版的 service worker 時，會刪掉舊版的 precache，而 `loginCheck.ts` 讀到帳號資料之後才下載頁面程式（`loggedInPages`），所以頁面還沒畫出來時要立刻換版（UPDATE-R2）。
- 使用者的操作被拒絕時，`utils/api.ts` 現在就會用 toast 顯示後端回應的 `message`，編輯器也會維持開啟並保留填好的內容（REC-R4），所以大多不用另外寫程式。以下操作失敗時，畫面現在顯示的是前端寫好的錯誤文字，被後端拒絕時要改成顯示後端回應的 `message`：
  - Google 登入與更換綁定的 Google 帳號，包括取得授權網址時（ACCT-R13）。
  - 匯出紀錄（REC-R20）。
  - 把股票加入或移出自選股。
  - 在後台標記問題回報（ADMIN-R13）。
- 一個 request 算不算使用者的操作，要由送出這個 request 的程式指定，不能用 HTTP method 判斷，因為取得 Google 授權網址與匯出紀錄都用 GET。
- `utils/api.ts` 現在有三個地方各自呼叫 `fetch`：一般的 request、取得 CSRF token 與確認登入狀態。改成都經過同一個函式，由它加上 API 版本號並辨認後端拒絕的回應，之後新增的 request 才不會漏掉。
- 更新 access token、取得 CSRF token 與記錄使用情況都不是使用者的操作（UPDATE-R4），即使它們用 POST。更新 access token 或取得 CSRF token 被拒絕時，看原本要送的 request 是不是使用者的操作。
- 只改後端或文件時，service worker 不會有新版，因為同一份前端程式碼每次 build 的結果都相同。用這個 plan 之前的前端實測，在兩個全新的 container 各 build 一次，build 出來的所有檔案內容完全相同。
- `frontend/public/assets/404.html` 已經用 Wrangler 4 的 `wrangler pages dev` 對一份模擬的 build 實測：`assets/` 底下的檔案不存在時回 404，`Cache-Control` 是 `no-store`；`/records` 仍然回 200 與 `index.html`。實作完之後，要用真正的 build 再測一次。這個檔案不能放進 precache。
- `service-worker.ts` 對 `CHECK_ACCOUNT_CACHE` 的回覆先留著，並把註解改成可以刪除的時機：後端開始拒絕沒有帶 API 版本號的前端時，跟第一次不相容的 API 修改一起刪除。會送出這個訊息的前端都沒有帶 API 版本號，那時已經不能使用。

### IndexedDB

用 Dexie 4.2.0 與 `fake-indexeddb` 實測過下面的行為：

- 只宣告最新的版本，並在 `upgrade` 裡清空所有 table，就能從版本 3 直接升級，不用留著舊版本的宣告。全新的資料庫不會執行 `upgrade`。
- 新版的分頁升級資料庫時，Dexie 會關閉舊版分頁的連線，但是舊版分頁下次讀寫時，Dexie 會自動重新開啟，舊格式的資料照樣寫得進新的資料庫。

實作時要注意：

- 在讀寫資料的 transaction 裡檢查，資料庫的版本比程式碼宣告的新就 throw error，舊版分頁就寫不進舊格式的資料。前端現有的程式會當成無法讀寫 IndexedDB 處理（REC-R29.5）。
- 不要改成在開啟資料庫時檢查，因為那樣的話，`LocalDatabase.clearAll` 在舊版分頁也會失敗，使用者就沒辦法登出或重新登入。登入頁用 `hasAccountData` 決定要不要清除帳號資料，它失敗時，使用者同樣沒辦法登入，所以 `clearAll` 與 `hasAccountData` 都不檢查版本。

### 後端

- 拒絕太舊的前端時回 406，不回 401 或 403，因為前端收到 401 會先更新 access token，收到 403 會當成 CSRF 檢查失敗。
- 不檢查 API 版本號的 endpoint 有 `health/` 與綠界會呼叫的三個 endpoint（`billing/ecpay/return`、`billing/ecpay/order-result`、`billing/ecpay/period-return`）。在 view 上標記，不要在 middleware 裡列網址，新增 endpoint 的人才看得到這條規則。
- 網址對不到任何 view 時，後端也要檢查 API 版本號（UPDATE-R3.5）。Django 找不到 view 時直接回 404，不會執行 `process_view`，所以不能只在 `process_view` 裡檢查。
- 後端接受的最低 API 版本號先設成 0，不會拒絕任何 request，所以測試要換成比較大的數字，才能驗證後端會拒絕太舊的前端，而上面這些 endpoint 不受影響。

### Merge 之後在 Prod 確認

PR 沒有 Cloudflare Pages 的 preview，`wrangler pages dev` 也不包括 `taigu.tw` 在 Cloudflare 上的設定，所以 merge 之後要用 `curl` 確認：

- `https://taigu.tw/assets/nope.js` 回 404，而且 `Cache-Control` 是 `no-store`。
- `/records` 這類網址仍然回 200 與 `index.html`。
- 之後第一個只改後端或文件的 PR merge 完，`https://taigu.tw/service-worker.js` 的內容沒有改變。

### 手動檢查

- `tests/manual/account.md` 的 ACCT-R17.1 與 ACCT-R17.2 用新舊兩個 production build 檢查 service worker 的更新，步驟要配合 UPDATE-R1 與 UPDATE-R2 修改。
- UPDATE-R1.1、UPDATE-R1.2、UPDATE-R1.3、UPDATE-R2.1、UPDATE-R2.3、UPDATE-R2.7、UPDATE-R2.9、UPDATE-R2.11、UPDATE-R2.12、UPDATE-R4.3、UPDATE-R4.5 與 UPDATE-R4.8 要在實際的瀏覽器（包括 iOS 的 Safari）與安裝成 PWA 的 Taigu 檢查，因為自動測試的 service worker 是模擬的。也要檢查瀏覽器從 bfcache 還原頁面時，以及 iOS 暫停 PWA、使用者再切回時，前端有沒有收到 `controllerchange`。
