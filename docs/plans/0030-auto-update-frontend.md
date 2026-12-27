---
id: "0030"
title: auto-update-frontend
status: draft
specs:
  - docs/specs/architecture.md
  - docs/specs/architecture/deployment.md
  - docs/specs/architecture/frontend-build.md
  - docs/specs/architecture/frontend-data.md
  - docs/specs/capabilities/account.md
  - docs/specs/capabilities/app-updates.md
depends_on: []
---

# 0030 前端自動換成新版

## 目標

前端上線新版之後，使用者開著的頁面會在一分鐘左右自動換成新版，正在編輯的人則等編輯完才換；之後開啟的頁面一開始就是新版，不會先看到瀏覽器裡存著的舊版。後端也能拒絕太舊的前端，讓它立刻換成新版，所以修改 API 時，後端只需要在兩個 PR 之間暫時支援舊的用法，不用再留著長期向下相容的程式。

## 範圍

- 前端：
  - Build 時算出前端的版本，寫進 HTML 與 `version.json`（見 frontend-build.md 的「前端的版本」）。
  - 檢查有沒有新版並自動重新載入（UPDATE-R2），取代現在 `controllerchange` 事件發生時換到 `/` 並重新載入的做法。
  - 每個送給後端的 request 都帶上 API 版本號，並處理後端的拒絕（UPDATE-R4、ACCT-R18 的「Taigu 更新中」）。
  - Service worker 改成先向 Cloudflare Pages 要頁面，連不上時才用上次下載的前端（UPDATE-R1）。
  - Service worker 啟用時，刪除自己沒有用到的所有 cache，取代現在寫死舊 cache 名稱的 `OLD_API_CACHE_NAMES`。
  - IndexedDB 改用資料庫的版本號判斷格式（見 frontend-data.md 的「資料的格式改變時」），並移除 `tradeRecordsCacheVersion` 與大盤指數的 key 前面的 `exchange-date:`。
  - 加上 `frontend/public/assets/404.html` 與 `frontend/public/_headers`，讓 `assets/` 底下不存在的檔案回 404，其他檔案長期 cache（見 frontend-build.md 的「`assets/` 底下的檔案」）。
- 後端：檢查 API 版本號，拒絕太舊的前端（UPDATE-R3）。
- 開發工具：在 `make test` 與 PR 的檢查裡，比對前端的 API 版本號與後端接受的最低版本號。

### 刻意不做的事

- 不改變部署的流程與順序。前端仍然比後端早上線，新舊用法並存的期間用兩個 PR 處理。
- 不更新關著、裝置沒有網路，或被作業系統暫停的頁面，因為它們的程式沒有在執行。它們在下次開啟、切回或連上網路時才換成新版；在那之前送出的 request，太舊的話會被後端拒絕。
- 不保留還沒儲存的內容。後端拒絕 request 時，前端會立刻重新載入，使用者填到一半的內容會不見。
- 不處理資料庫的相容。部署失敗時 container 會回到上一個版本，所以修改資料庫時，仍然要讓上一個版本的後端能正常運作。
- 不處理 Mobile App，已經記在 roadmap 的「Mobile App」。

## 決策

### 怎麼保證後端不用一直支援舊的前端

- 選項：
  1. 只靠前端自己檢查有沒有新版。
  2. 後端拒絕太舊的前端，前端被拒絕時換成新版；前端也自己檢查有沒有新版。
  3. 前端跟後端保持連線（例如 WebSocket），上線新版時由後端通知。
- 取捨：
  - 第 1 種做法漏掉的頁面仍會用舊的用法呼叫後端，例如使用者一直停在編輯頁，或裝置剛從睡眠恢復、還沒檢查就送出 request 的時候。
  - 第 3 種做法要讓 1 GB 記憶體的主機替每個開著的頁面維持一條連線，而且連線中斷時一樣收不到通知，所以還是要有第 2 種做法。
- 結論：選 2。後端拒絕是保證，前端自己檢查則讓大多數頁面在被拒絕之前就換成新版。

### 怎麼發現有新版

- 選項：
  1. 定時讀取 `version.json`，跟頁面自己的版本比對。
  2. 定時請瀏覽器檢查 service worker 有沒有更新。
  3. 後端在回應裡告訴前端目前的版本。
- 取捨：
  - 第 2 種做法對還沒登入的訪客沒有用。UPDATE-R1 也讓頁面比 service worker 更早換成新版，前端得另外判斷 service worker 更新完時，頁面是不是已經是新版。
  - 第 3 種做法要讓後端知道前端什麼時候上線，但前端由 Cloudflare Pages 自己部署，後端不會知道。
- 結論：選 1，每分鐘檢查一次。`version.json` 是 Cloudflare Pages 上的靜態檔案，不會增加後端的負擔。

### 開啟頁面時先用網路還是先用 Cache

- 選項：
  1. 先向 Cloudflare Pages 要，連不上時才用上次下載的前端。
  2. 維持先用上次下載的前端，發現新版後再重新載入。
- 取捨：
  - 第 1 種做法每次開啟都多等一次網路往返，從台灣的固網實測約 0.5 秒。Prod 的網頁也經過聖荷西的節點，跟 API 一樣。
  - 第 2 種做法在每次上線新版之後，使用者第一次開啟時先看到舊版，幾秒後又重新載入一次。
- 結論：選 1。使用者要求不能因為 cache 而延後更新。

### 使用者正在操作時要不要重新載入

- 選項：
  1. 不管使用者在做什麼，都立刻重新載入。
  2. 等使用者操作完再重新載入，但是後端拒絕 request 時立刻重新載入。
- 結論：選 2。大多數的新版都沒有不相容的 API 修改，為了這些版本讓使用者填到一半的內容不見並不值得。後端已經拒絕時，使用者繼續填寫也沒辦法儲存，所以不等。

### 不相容的 API 修改怎麼上線

- 選項：
  1. 一個 PR，並改成後端部署成功之後才上線前端。
  2. 兩個 PR：先讓後端支援新舊兩種用法，再讓前端改用新的用法並刪掉舊的。
- 取捨：
  - 第 1 種做法要改掉 Cloudflare Pages 的自動部署。後端先上線的話，前端上線之前的一兩分鐘，所有使用者都會被後端拒絕，而且還沒有新版可以換。
  - 第 2 種做法在兩個 PR 之間要暫時支援舊的用法。
- 結論：選 2。使用者只要求不要長期向下相容，可以接受暫時支援舊的用法。

### 版本號比對的檢查放在哪裡

- 選項：
  1. 在 `lint-and-test.yaml` 加一個 job，並設成 `main` 的 required status check。
  2. 放進現有的 job，例如「Check spec scenarios」。
- 取捨：
  - 後端接受的最低版本號比前端的版本號大時，所有使用者都不能使用 Taigu，所以這項檢查一定要能擋下 PR。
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

- 前端的 API 版本號從 1 開始，後端接受的最低版本號先設成 0，所以上線這個 plan 時，後端不會拒絕任何前端，前端與後端哪一個先上線都沒有關係。第一次有不相容的 API 修改時，後端才開始拒絕沒有帶版本號的舊前端。
- 已經安裝舊版 service worker 的瀏覽器，上線之後第一次開啟時仍是舊的行為：先顯示舊版，再換到 `/` 並重新載入。之後才會照 UPDATE-R1。
- 後端拒絕時，回應的 `message` 要寫「Taigu 已更新到新版，請重新整理頁面後再試一次。」。UPDATE-R4 上線之前的前端不認得這種拒絕，會直接顯示 `message`。
- PR 裡新增的 CI job 通過之後，在 merge 之前先問使用者，再把它加進 `main` 的 ruleset 的 required status checks。

### 前端

- Service worker 處理頁面載入的 route，要在 `precacheAndRoute` 之前註冊。`precacheAndRoute` 會用 precache 的 `index.html` 回應網址 `/`，先註冊的話，開啟儀表板時仍會先用 cache。
- `assets/404.html` 不能放進 precache。
- 送給後端的 request 現在有三個地方呼叫 `fetch`（`utils/api.ts` 的 `fetchWithCsrf`、取得 CSRF token、確認登入狀態）。改成都經過同一個函式，由它加上版本號並處理拒絕，之後新增的 request 才不會漏掉。
- 檢查新版的程式放在 React 之外，頁面因為程式出錯而無法顯示時（PUB-R12），前端仍然會換成修好的新版。
- 上一次自動重新載入的時間，以及重新載入之後要不要顯示 toast，都存在 sessionStorage。
- 前端自己在背景送出的寫入，例如使用紀錄與更新 access token，不算「使用者正在操作」。
- `version.json` 不存在或讀不到時，當成沒有新版。Cloudflare Pages 回到這個 plan 之前的版本時，會用 `index.html` 回應這個網址，所以要當成讀不到。
- 「Taigu 更新中」沿用「無法連上 Taigu」畫面的版面，只換文字，所以沒有另外畫設計稿。標題是「Taigu 更新中」，說明是「更新完成後會自動繼續。」。
- `service-worker.ts` 對 `CHECK_ACCOUNT_CACHE` 的回覆先留著，並把註解改成可以刪除的時機：後端開始拒絕沒有帶版本號的前端時，跟第一次不相容的 API 修改一起刪除。會送出這個訊息的前端都沒有帶版本號，那時已經不能使用。

### IndexedDB

用 Dexie 4.2.0 與 `fake-indexeddb` 實測過下面的行為：

- 只宣告最新的版本，並在 `upgrade` 裡清空所有 table，就能從版本 3 直接升級，不用留著舊版本的宣告。全新的資料庫不會執行 `upgrade`。
- 新版的分頁升級資料庫時，Dexie 會關閉舊版分頁的連線，但是舊版分頁下次讀寫時，Dexie 會自動重新開啟，舊格式的資料照樣寫得進新的資料庫。
- 用 `database.on("ready", handler, true)` 在每次開啟時檢查，資料庫的版本比程式宣告的新就丟出錯誤，舊版分頁之後的讀寫都會失敗。前端現有的程式會當成無法讀寫 IndexedDB 處理（REC-R29.5）。

### 後端

- 不檢查版本號的 endpoint 有 `health/` 與綠界會呼叫的三個 endpoint（`billing/ecpay/return`、`billing/ecpay/order-result`、`billing/ecpay/period-return`）。在 view 上標記，不要在 middleware 裡列網址，新增 endpoint 的人才看得到這條規則。
- 後端現在接受的最低版本號是 0，不會拒絕任何 request，所以測試要用比較大的最低版本號，驗證拒絕與不檢查的 endpoint。

### Merge 之後在 Prod 確認

PR 沒有 Cloudflare Pages 的 preview，所以下面幾項只能在 merge 之後用 `curl` 確認。Cloudflare Pages 的行為是從它的文件與公開的程式碼查到的，還沒有實測。

- `https://taigu.tw/assets/nope.js` 回 404，而且 `Cache-Control` 是 `no-store`。如果 `taigu.tw` 的 Browser Cache TTL 設定把它改成 4 小時，就請使用者在 Cloudflare 把這個設定改成「Respect Existing Headers」。
- `assets/` 底下存在的檔案，`Cache-Control` 是 `public, max-age=31536000, immutable`。
- `https://taigu.tw/version.json` 回 JSON，而且 `cf-cache-status` 不是 `HIT`。
- `/records` 這類網址仍然回 200 與 `index.html`。

### 手動檢查

- `tests/manual/account.md` 的 ACCT-R17.1 與 ACCT-R17.2 用新舊兩個 production build 檢查 service worker 的更新，步驟要配合 UPDATE-R1 與 UPDATE-R2 修改。
- UPDATE-R1.1、UPDATE-R1.2 與 UPDATE-R2.2 要在實際的瀏覽器與安裝成 PWA 的 Taigu 檢查，因為自動測試的 service worker 與 bfcache 都是模擬的。
