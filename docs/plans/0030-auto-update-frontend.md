---
id: "0030"
title: auto-update-frontend
status: draft
specs:
  - docs/specs/architecture.md
  - docs/specs/architecture/deployment.md
  - docs/specs/architecture/frontend-build.md
  - docs/specs/architecture/frontend-data.md
  - docs/specs/architecture/login.md
  - docs/specs/capabilities/app-updates.md
  - docs/specs/capabilities/public-pages.md
  - docs/specs/capabilities/usage-stats.md
depends_on: []
---

# 0030 前端自動換成新版

## 目標

前端上線新版之後，使用者開著的頁面會在一分鐘左右自動換成新版，正在編輯的人則等編輯完才換。重新開啟 Taigu 時，通常一開始就是新版；在網路很慢這類少數情況下，畫面會先顯示瀏覽器裡存著的舊版，再自動換成新版（見 UPDATE-R1）。後端也能拒絕太舊的前端，讓它立刻換成新版，所以修改 API 時，後端只需要暫時支援舊的用法，新版前端上線一天之後就能刪掉，不用再留著長期向下相容的程式。

## 範圍

- 前端：
  - Build 時算出 build 版本，寫進 HTML 與 `version.json`（見 frontend-build.md 的「判斷有沒有新版前端」）。
  - 檢查有沒有新版，有的話先下載新版的必要檔案，再自動重新載入，並保留使用者選取的分頁、捲動位置這類狀態（UPDATE-R2），取代現在 `controllerchange` 事件發生時換到 `/` 並重新載入的做法。
  - 每個送給後端的 request 都帶上 API 版本號。後端拒絕 request 時，前端照 UPDATE-R4 處理。
  - Service worker 改成先向 Cloudflare Pages 要新版的頁面與所有的 JS、CSS，沒辦法在 3 秒內拿齊時才用上次下載的前端（UPDATE-R1）。
  - Service worker 啟用時，刪除自己沒有用到的所有 cache，取代現在寫死舊 cache 名稱的 `OLD_API_CACHE_NAMES`。
  - IndexedDB 改用資料庫的版本號判斷格式（見 frontend-data.md 的「資料的格式改變時」），並移除 `tradeRecordsCacheVersion` 與大盤指數的 key 前面的 `exchange-date:`。
  - 加上 `frontend/public/assets/404.html` 與 `frontend/public/_headers`，讓瀏覽器長期 cache `assets/` 底下的檔案，檔案不存在時則回 404（見 frontend-build.md 的「瀏覽器長期 Cache `assets/` 底下的檔案」）。
- 後端：檢查 API 版本號，拒絕太舊的前端（UPDATE-R3）。
- 開發工具：在 `make test` 與 PR 的檢查裡，比對前端的 API 版本號與後端接受的最低 API 版本號（見 deployment.md 的「不相容的 API 修改」）。

### 刻意不做的事

- 不改變部署的流程與順序。前端仍然比後端早上線，不相容的 API 修改分成三個 PR 上線。
- 不保證上線的那一刻所有頁面都換成新版。頁面關著、被作業系統暫停，或裝置沒有網路時，前端沒辦法換成新版，要等使用者重新開啟、切回或連上網路。在那之前，後端會拒絕太舊的前端送出的 request。
- 不保留還沒儲存的內容。後端拒絕 request 時，前端會立刻重新載入，使用者填到一半的內容會不見。
- 資料庫的修改仍然要向下相容。部署失敗時 container 會回到上一個版本，上一個版本的後端也要能用新的資料庫結構正常運作。
- 不處理 Mobile App，已經記在 roadmap 的「Mobile App」。

## 決策

### 怎麼保證後端不用一直支援舊的前端

- 選項：
  1. 只靠前端自己檢查有沒有新版。
  2. 後端拒絕太舊的前端，前端被拒絕時換成新版；前端也自己檢查有沒有新版。
  3. 前端跟後端保持連線（例如 WebSocket），上線新版時由後端通知。
- 取捨：
  - 第 1 種做法一定會有漏掉的頁面，例如使用者一直沒有關閉的編輯頁，或裝置剛從睡眠恢復、前端還沒檢查的頁面。這些頁面仍會用舊的用法呼叫後端。
  - 第 3 種做法要讓 1 GB 記憶體的主機替每個開著的頁面維持一條連線，而且連線中斷時一樣收不到通知，所以還是要有第 2 種做法。
- 結論：選 2。後端拒絕太舊的前端，才能保證舊的用法不會再被呼叫；前端自己檢查，則讓大多數頁面在被拒絕之前就換成新版。

### 怎麼發現有新版

- 選項：
  1. 定時讀取 `version.json`，跟頁面自己的版本比對。
  2. 定時請瀏覽器檢查 service worker 有沒有更新。
  3. 後端在回應裡告訴前端目前的版本。
- 取捨：
  - 第 2 種做法對還沒登入的訪客沒有用，因為前端在使用者登入之後才安裝 service worker。UPDATE-R1 也讓頁面比 service worker 更早換成新版，前端得另外判斷 service worker 更新完時，頁面是不是已經是新版。
  - 第 3 種做法要讓後端知道前端什麼時候上線，但前端由 Cloudflare Pages 自己部署，後端不會知道。
- 結論：選 1，每分鐘檢查一次。`version.json` 是 Cloudflare Pages 上的靜態檔案，不會增加後端的負擔。

### 開啟頁面時先用網路還是先用 Cache

- 選項：
  1. 先向 Cloudflare Pages 要最新的頁面，沒辦法在 3 秒內拿到時才用上次下載的前端。
  2. 跟第 1 種做法一樣，但是新版的頁面與所有的 JS、CSS 都拿齊才用新版。
  3. 維持先用上次下載的前端，發現新版後再重新載入。
- 取捨：
  - 第 1、2 種做法每次開啟都多等一次網路往返，從台灣的固網實測約 0.5 秒，因為 Cloudflare 把這些 request 導到聖荷西的節點。
  - 用第 1 種做法的話，網路很慢時可能拿到了新版的頁面，JS 卻下載不完，畫面就會空白，或顯示 ACCT-R18 的「無法連上 Taigu」。
  - 用第 2 種做法的話，上線新版之後第一次開啟時，要等所有檔案下載完才開始顯示畫面。用目前 Prod 的檔案從台灣的固網實測，ECharts 以外的檔案壓縮後約 380 KB，同時下載約 0.8 秒。ECharts 約 190 KB，但是很少改變，多半不用重新下載。
  - 第 3 種做法在每次上線新版之後，使用者第一次開啟時先看到舊版，幾秒後又重新載入一次。
- 結論：選 2。這個 plan 的目的就是不讓 cache 延後更新，多等的時間可以接受。前端不是整套新版，就是整套舊版，網路再慢也不會只載入一半。

### 自動重新載入之前要不要先下載新版的檔案

- 選項：
  1. 發現有新版就重新載入。
  2. 先在背景下載新版的必要檔案，下載完才重新載入。
- 取捨：
  - 用第 1 種做法的話，網路很慢或中斷時，使用者正在看的畫面會變成空白，或等了幾秒仍是舊版。
  - 第 2 種做法要在 `version.json` 列出檔案的網址。使用者要晚一點才會換成新版，但是下載時仍然可以繼續用。
- 結論：選 2。

### 使用者正在操作時要不要重新載入

- 選項：
  1. 不管使用者在做什麼，都立刻重新載入。
  2. 等使用者操作完再重新載入，但是後端拒絕 request 時立刻重新載入。
  3. 顯示「有新版，請重新整理」，讓使用者自己決定。
- 結論：選 2。用第 3 種做法的話，使用者可以一直不重新整理，舊的前端就會用很久。大多數的新版都沒有不相容的 API 修改，為了這些版本讓使用者填到一半的內容不見並不值得。後端已經拒絕時，使用者繼續填寫也沒辦法儲存，所以不等。

### 自動重新載入時要不要保留使用者正在看的畫面

- 選項：
  1. 跟使用者自己重新整理一樣，選取的分頁、搜尋文字、排序方式與捲動位置都恢復成預設值。
  2. 保留這些狀態，重新載入之後還原。
  3. 頁面顯示在畫面上時不重新載入，等使用者換頁或切走才換成新版。
- 取捨：
  - 前端有時一天上線好幾次，所以用第 1 種做法的話，使用者正在看的畫面一天可能會自己恢復成預設值好幾次。
  - 第 2 種做法要多寫一段存取狀態的程式，不過前端已經記住了大部分的狀態，因為使用者在 Taigu 裡換頁再回來時，前端也要還原這些狀態。
  - 用第 3 種做法的話，使用者一直停在同一個畫面時，前端就一直是舊版。
- 結論：選 2。

### 不相容的 API 修改怎麼上線

- 選項：
  1. 一個 PR，並改成後端部署成功之後才上線前端。
  2. 兩個 PR：先讓後端支援新舊兩種用法，再讓前端改用新的用法，並從後端刪掉舊的。
  3. 三個 PR：先讓後端支援新舊兩種用法，再讓前端改用新的用法，新版前端上線一天之後，再從後端刪掉舊的。
- 取捨：
  - 第 1 種做法要改掉 Cloudflare Pages 的自動部署。後端先上線的話，前端上線之前的一兩分鐘，所有使用者都會被後端拒絕，而且還沒有新版可以換。
  - 用第 2 種做法的話，新版前端上線一兩分鐘之後，後端就開始拒絕舊的前端，正在編輯的人填到一半的內容會不見。Revert 第二個 PR 時，也會有一兩分鐘是舊的前端呼叫已經刪掉舊用法的後端。
  - 第 3 種做法多一個只改後端的小 PR，後端也多支援舊的用法一天。
- 結論：選 3。這個 plan 要避免的是長期向下相容，暫時支援舊的用法沒有關係。

### API 版本號用什麼表示

- 選項：
  1. 用前端的 build 版本或 commit。
  2. 在程式碼裡另外寫一個數字，有不相容的 API 修改時才加一。
- 取捨：
  - 用第 1 種做法的話，開發者不用自己改數字，但是每次上線新版前端，後端都會拒絕其他所有的前端，即使 API 沒有改變。
  - 第 2 種做法要靠開發者記得加一。
- 結論：選 2，才不會每次上線都打斷正在編輯的使用者。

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

- 前端的 API 版本號從 1 開始，後端接受的最低 API 版本號先設成 0，所以上線這個 plan 時，後端不會拒絕任何前端，前端與後端哪一個先上線都沒有關係。第一次有不相容的 API 修改時，後端才開始拒絕沒有帶 API 版本號的舊前端。
- 已經安裝舊版 service worker 的瀏覽器，上線之後第一次開啟時仍是舊的行為：先顯示舊版，再換到 `/` 並重新載入。之後才會照 UPDATE-R1。
- 這個 plan 之前的前端沒有 UPDATE-R4 的處理，被後端拒絕時會直接顯示回應的 `message`，所以 `message` 就寫 UPDATE-R4 的「Taigu 已更新到新版，請重新整理頁面後再試一次。」，新舊前端都能用。
- PR 裡新增的 CI job 通過之後，在 merge 之前先問開發者，再把它加進 `main` 的 ruleset 的 required status checks。

### 前端

- Service worker 處理頁面載入的 route，要在 `precacheAndRoute` 之前註冊。`precacheAndRoute` 也會用 precache 的 `index.html` 回應網址 `/`，如果它比較早註冊，開啟儀表板時就仍然先用 cache。
- Service worker 向 Cloudflare Pages 要頁面時，`cache` 要設成 `no-cache`。在 Chrome 159 實測，使用者回到上一頁時，service worker 直接用 `fetch(event.request)` 會拿到瀏覽器 HTTP cache 裡的舊 HTML，設成 `no-cache` 才會拿到新的。Workbox 的 strategy 處理頁面載入時會忽略 `fetchOptions`，所以 service worker 要自己呼叫 `fetch`，不能靠 `fetchOptions` 設定。
- Service worker 從新版的 `index.html` 讀出所有 JS 與 CSS 的網址，下載 cache 裡沒有的檔案，存進 precache 以外的另一個 cache，全部下載完才回應新版的 `index.html`。HTML 裡的 `<script>` 與 `<link>` 只有第一次載入的部分，所以不能從這些 tag 找網址。超過 3 秒還沒下載完時，service worker 改用 precache 裡的整套前端，但是不中斷下載，使用者下一次開啟時就能直接用新版。用 Chrome 159 與一個簡化的 service worker 實測：
  - 只等 HTML 的話，JS 回 404、一直沒有回應，或要 5 秒才下載完時，畫面都是空白的。
  - 等 JS 也下載完的話，JS 回 404 時立刻顯示舊版，另外兩種情況在第 3 秒顯示舊版；下載完之後再開啟，顯示的就是新版。
- `assets/404.html` 不能放進 precache。
- `utils/api.ts` 現在有三個地方各自呼叫 `fetch`：一般的 request、取得 CSRF token 與確認登入狀態。改成都經過同一個函式，由它加上 API 版本號，並在後端拒絕時照 UPDATE-R4 處理，之後新增的 request 才不會漏掉。
- 檢查新版的程式放在 React 之外，頁面因為程式出錯而無法顯示時（PUB-R12），前端仍然會換成修好的新版。
- 上一次自動重新載入的時間、重新載入之後要顯示哪一句 toast，以及要不要記錄使用情況，都存在 sessionStorage。使用者開啟或切回 Taigu 時，前端可能還沒記錄使用情況就重新載入，所以重新載入之後要補上這次記錄（USAGE-R1.19、USAGE-R1.20）。
- 前端自動重新載入之前，把使用者正在看的狀態與登入版本存進 sessionStorage，重新載入之後還原這些狀態，並立刻從 sessionStorage 刪除。
  - 要存的狀態是 `MainPageSlice` 與 `viewHistory` 的內容，以及個別頁面自己存的狀態，例如大盤指數頁的時間區間、搜尋頁的搜尋文字、個股詳情頁展開的重大消息，與方案頁頂端的提示。
  - 登入版本不同時不還原，換帳號登入的人才不會看到前一個帳號的搜尋文字。
  - `viewHistory` 可以沿用，因為 React Router 的 `location.key` 存在瀏覽紀錄裡，重新載入之後不變。
  - 歡迎頁、隱私權政策與服務條款捲動的是頁面裡的元素，不是整頁，瀏覽器重新載入之後不會自己還原，所以要另外存捲動位置。
- 畫面上有 toast 時先不重新載入（UPDATE-R2），否則「儲存失敗」這類 toast 剛出現就會消失。Toast 顯示 5 秒就消失，所以不會一直擋住更新。
- 後端拒絕 request 時，前端檢查與下載新版最多等 10 秒（UPDATE-R4）。下載全部的檔案通常不到 2 秒，10 秒還沒下載完就表示網路很慢，這時先讓 request 算失敗，使用者才不會一直等。
- Toast 顯示 5 秒就消失，所以頁面沒有顯示在畫面上時重新載入的話，要等使用者切回才顯示 toast（UPDATE-R4.8）。使用者切回之前，頁面可能又重新載入一次，所以要等 toast 顯示之後，才把 sessionStorage 裡「要顯示哪一句 toast」刪掉。
- 前端要重新載入時，送出 request 的程式不能把被拒絕的 request 當成失敗處理。例如登入頁遇到失敗時，會從網址移除 Google 帶回來的授權結果，重新載入之後就沒辦法完成登入（UPDATE-R4.9）。
- 前端自動重新載入之前，先用 `withSessionLock` 取得鎖，並持有到瀏覽器換掉頁面為止，這樣就會等更新 access token、登入、登出或更換綁定的 Google 帳號完成，其他分頁正在做的也包括在內。
- 後端拒絕登出這類 request 時，送出 request 的程式還持有這個鎖，所以要先釋放鎖，不能等重新載入完成，否則重新載入等鎖、鎖又等重新載入，頁面會一直停住。
- 只改後端或文件時，build 版本不會改變，因為同一份前端程式碼每次 build 的結果都相同。用這個 plan 之前的前端實測，在兩個全新的 container 各 build 一次，build 出來的所有檔案內容完全相同。
- `version.json` 不存在或讀不到時，當成沒有新版。Cloudflare Pages 回到這個 plan 之前的版本時，會用 `index.html` 回應這個網址，所以要當成讀不到。
- `frontend/public/_headers` 與 `assets/404.html` 已經用 Wrangler 4 的 `wrangler pages dev` 對一份模擬的 build 實測：`assets/` 底下的檔案不存在時回 404，`Cache-Control` 是 `no-store`；檔案存在時，`Cache-Control` 是 `max-age=31536000, immutable`；`/records` 仍然回 200 與 `index.html`。實作完之後，要用真正的 build 再測一次。
- `service-worker.ts` 對 `CHECK_ACCOUNT_CACHE` 的回覆先留著，並把註解改成可以刪除的時機：後端開始拒絕沒有帶 API 版本號的前端時，跟第一次不相容的 API 修改一起刪除。會送出這個訊息的前端都沒有帶 API 版本號，那時已經不能使用。

### IndexedDB

用 Dexie 4.2.0 與 `fake-indexeddb` 實測過下面的行為：

- 只宣告最新的版本，並在 `upgrade` 裡清空所有 table，就能從版本 3 直接升級，不用留著舊版本的宣告。全新的資料庫不會執行 `upgrade`。
- 新版的分頁升級資料庫時，Dexie 會關閉舊版分頁的連線，但是舊版分頁下次讀寫時，Dexie 會自動重新開啟，舊格式的資料照樣寫得進新的資料庫。
- 在讀寫資料的 transaction 裡檢查，資料庫的版本比程式碼宣告的新就 throw error，舊版分頁就寫不進舊格式的資料。前端現有的程式會當成無法讀寫 IndexedDB 處理（REC-R29.5）。
- 不要改成在開啟資料庫時檢查，因為那樣的話，`LocalDatabase.clearAll` 在舊版分頁也會失敗，使用者就沒辦法登出或重新登入。登入頁用 `hasAccountData` 決定要不要清除帳號資料，它失敗時，使用者同樣沒辦法登入，所以 `clearAll` 與 `hasAccountData` 都不檢查版本。

### 後端

- 拒絕太舊的前端時回 406，不回 401 或 403，因為前端收到這兩種 status code 時已經有其他的處理。
- 不檢查 API 版本號的 endpoint 有 `health/` 與綠界會呼叫的三個 endpoint（`billing/ecpay/return`、`billing/ecpay/order-result`、`billing/ecpay/period-return`）。在 view 上標記，不要在 middleware 裡列網址，新增 endpoint 的人才看得到這條規則。
- 網址對不到任何 view 時，後端也要檢查 API 版本號（UPDATE-R3.5）。Django 找不到 view 時直接回 404，不會執行 `process_view`，所以不能只在 `process_view` 裡檢查。
- 後端接受的最低 API 版本號先設成 0，不會拒絕任何 request，所以測試要換成比較大的數字，才能驗證後端會拒絕太舊的前端，而上面這些 endpoint 不受影響。

### Merge 之後在 Prod 確認

PR 沒有 Cloudflare Pages 的 preview，`wrangler pages dev` 也不包括 `taigu.tw` 在 Cloudflare 上的設定，所以 merge 之後要用 `curl` 確認：

- `https://taigu.tw/assets/nope.js` 回 404，而且 `Cache-Control` 是 `no-store`。
- `assets/` 底下存在的檔案，`Cache-Control` 是 `public, max-age=31536000, immutable`。
- `https://taigu.tw/version.json` 回 JSON，而且 `cf-cache-status` 不是 `HIT`。
- `/records` 這類網址仍然回 200 與 `index.html`。
- 之後第一個只改後端或文件的 PR merge 完，`https://taigu.tw/version.json` 的內容沒有改變。

如果前兩項的 `Cache-Control` 跟預期不同，原因可能是 Cloudflare 上 `taigu.tw` 的 Browser Cache TTL。Cloudflare 的文件寫著，`max-age` 比這項設定短時，Cloudflare 會改成設定的時間，但是沒有提到 `no-store`。這時請開發者把它改成「Respect Existing Headers」，並把這項設定寫進 frontend-build.md。

不在 merge 之前先改這項設定，因為它影響整個網域，改了之後，瀏覽器每次使用 `logo-l.png` 這類圖片都要重新確認。

### 手動檢查

- `tests/manual/account.md` 的 ACCT-R17.1 與 ACCT-R17.2 用新舊兩個 production build 檢查 service worker 的更新，步驟要配合 UPDATE-R1 與 UPDATE-R2 修改。
- UPDATE-R1.1、UPDATE-R1.2、UPDATE-R1.5、UPDATE-R1.6、UPDATE-R2.2 與 UPDATE-R2.12 要在實際的瀏覽器（包括 iOS 的 Safari）與安裝成 PWA 的 Taigu 檢查，還原分頁也要一起檢查，因為自動測試的 service worker 與 bfcache 都是模擬的。
