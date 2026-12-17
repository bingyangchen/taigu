---
id: "0026"
title: remove-api-cache
status: approved
specs:
  - docs/specs/architecture.md
  - docs/specs/market-data.md
  - docs/specs/records.md
  - docs/specs/stock-details.md
  - docs/specs/favorites.md
  - docs/specs/account.md
depends_on: []
---

# 0026 移除 Service Worker 的 API Cache

## 目標

前端向後端讀取帳號資料、個股走勢與大盤指數時，拿到的一律是後端這次的回應；讀取失敗時，畫面照各自的規則顯示失敗與重試。使用者因此不會看到列表少了剛新增的紀錄、多了剛刪除的紀錄，或是淨手續費這類數字算錯，也不會以舊的個股筆記為底稿存檔而蓋掉較新的筆記，匯出的現金股利紀錄也一定包含最近的紀錄。

走勢圖與匯出在讀取失敗時，畫面讓使用者看得出失敗；還不知道一檔股票是不是自選股時，個股詳情頁不會把它顯示成不是自選股。

## 範圍

- Service worker 不再 cache 任何 API 的回應：移除 `frontend/src/service-worker.ts` 的兩個 API route、`apiCacheIsolation` 與 `accountCacheVersion`。新版 worker 啟用時，以及收到 `CLEAR_ACCOUNT_DATA` 時，刪除 `api-cache-v2` 與 `LEGACY_API_CACHE_NAMES` 列的 cache。
- 前端移除下面這些只為 API cache 存在的程式：送出 request 前確認 service worker 支援帳號資料隔離的檢查（`ensureAccountCacheIsolation`）、`_account_session` 查詢參數、`API_CACHE_PATHS`、`X-Taigu-Cache-Fallback` 與 `onCacheFallback`、`StockInfoSlice` 依 `isCached` 的處理，以及清除帳號資料時由頁面刪除 API cache 的 `Api.clearCache`。清除帳號資料時，前端照舊通知 service worker 把其他分頁換到登入頁（`CLEAR_ACCOUNT_DATA`），並照舊等它回覆。
- 大盤指數的盤中行情與歷史收盤指數照 MKT-R13、MKT-R14 與 MKT-R24 處理。
- 個股詳情頁的走勢圖照 STOCK-R19 顯示取得失敗與「重試」。
- 個股詳情頁在 `GET /api/favorites` 失敗時，照 FAV-R1 不顯示愛心按鈕。目前的程式在這種情況顯示空心愛心，不過 `GET /api/favorites` 失敗時，service worker 多半會改用 cache 裡的回應，所以畫面不常顯示成這樣，拿掉 cache 之後會更常出現。個股詳情頁沒有自選股還在載入的狀態：開啟 Taigu 時，不論開的是 `Main` 底下的哪一頁，`Main` 的 loading 畫面都要等 `GET /api/trade-records`（接著是讀取持股價格的 `GET /api/market/current-stock-info`）、`GET /api/cash-dividends`、`GET /api/trade-plans`、`GET /api/handling-fee/discount` 與 `GET /api/favorites` 都有回應才消失；使用者點「重試」之後、`GET /api/favorites` 回應之前，`selectLoadStatus` 也把自選股算成讀取失敗。
- 資料控制頁的兩個匯出照 REC-R20 顯示匯出中，讀取失敗時提示匯出失敗。
- 刪除原本檢查 cache 回應的 test，這些 test 標注的情境 ID（MKT-R13.7、MKT-R24.5、REC-R29.3）已經在這個分支從 spec 拿掉。
- 改寫 `tests/manual/account.md` 的 ACCT-R17.1 與 ACCT-R17.2：新版 service worker 不保存帳號資料，原本確認 Cache Storage 裡的 `api-cache-v2` 被刪除的步驟，改成確認更新到新版 worker 之後，Cache Storage 沒有 `api-cache-v2`，也沒有任何 API 的回應。

### 刻意不做的事

- 兩台裝置同時開著同一檔股票的個股詳情頁、各自編輯個股筆記時，後存的會蓋掉先存的。這要兩台裝置同時開著才會發生，修法是另外做樂觀鎖，跟 API cache 無關。
- IndexedDB 存的交易紀錄與歷史收盤指數不動。它們由前端自己寫入，只用來減少向後端讀取的資料量；交易紀錄讀取失敗時照 REC-R29 算讀取失敗，歷史收盤指數照 MKT-R14 處理。
- 走勢圖已經畫出走勢之後，前端再抓一次失敗時要不要提示，這個 plan 不處理：拿掉 cache 前後，這種情況的畫面都一樣，都是保留原本的走勢、不提示。
- 持股價格抓取失敗時沒有標示是舊價格（roadmap 的「介面回饋與導覽修正」）是另一套機制，跟 API cache 無關。

## 決策

### 整個移除 API Cache

- 選項：
  - 一、照 plan 0013 的決策保留 API cache，並修正它顯示舊資料的問題：這台裝置寫入資料時，更新或作廢 cache 裡受影響的回應；改用 cache 的回應時，畫面一律標示是舊資料；個股筆記的編輯器不以 cache 裡的筆記為底稿。
  - 二、整個移除。
- 取捨：
  - 選一的話，每個寫入資料的地方都要知道哪些 GET 回應會受影響，cache 也只能在寫入成功之後才更新。寫入與 cache 之間沒有單一的負責者，漏掉一處就又會顯示舊資料；每個用到這些資料的畫面也都要加上舊資料的提示。
  - Cache 對帳號資料幾乎沒有幫助：REC-R29 表裡用到現金股利紀錄、買賣計畫、自選股或手續費折讓的頁面，也都用到交易紀錄，而交易紀錄讀取失敗時，即使這台裝置存有交易紀錄也算讀取失敗。所以連不上後端時，這些頁面本來就顯示讀取失敗，cache 只在其他 API 超過 3 秒才回應、交易紀錄卻沒有超過時派得上用場。
  - 大盤指數的 cache 也一樣：歷史收盤指數已經存在 IndexedDB，前端送出 request 之前就先顯示 IndexedDB 裡的資料，cache 的回應只是某個 revision 之後新增的那一段，比 IndexedDB 裡的資料多不出任何東西；盤中行情的 cache 只在第一次讀取就失敗時，讓卡片顯示上次的行情，而且沒有任何提示（原本的 MKT-R13.7）。
  - [plan 0013](archive/0013-offline-screen.md) 決定沒有網路時不顯示舊的數字，因為舊的價格與損益即使加上提示，仍會被當成目前的數字。保留 cache、在沒有提示的情況下顯示舊資料，跟這個原則矛盾。
  - 移除之後，後端回應慢的時候，前端就等後端回應，不會在 3 秒後先改用上次的回應；畫面上還沒有任何資料的地方，會顯示載入中比較久。
- 結論：選二。這推翻了 plan 0013「保留 API cache」的決策。

### 前端不再確認 Service Worker 支援帳號資料隔離

- 選項：
  - 一、保留前端這一側的隔離機制，也就是送出 request 前確認 service worker 支援帳號資料隔離，以及 `_account_session` 查詢參數。
  - 二、一起移除。
- 取捨：
  - 新版前端只會在舊版 service worker 底下執行一小段時間。除了 `frontend/src/publicPages.ts` 列的三個公開頁面，舊版 worker 都用自己 precache 的舊版前端回應，而舊版前端本身就有隔離機制。瀏覽器開啟頁面時會檢查 service worker 有沒有新版，新版 worker 安裝完就立刻啟用（`skipWaiting`），並接管已經開著的頁面（`clientsClaim`），所以新版前端在舊版 worker 底下執行的時間，不會超過這次開啟頁面時安裝新版 worker 所需的時間。
  - 選二的風險：在這段時間內，如果控制頁面的是 2026-10-26 之前、沒有隔離機制的 worker，而使用者剛好登出、換另一個帳號登入，後端又超過 3 秒才回應，舊版 worker 可能拿前一個帳號的回應來回覆。不過這種 worker 不會回覆 `CLEAR_ACCOUNT_DATA`，前端收不到回覆，所以清除帳號資料時會停止操作，跟現在遇到這種 worker 時一樣。
  - 選一的代價：前端要一直留著只為舊版 worker 存在的程式，因為沒辦法知道所有裝置上的舊版 worker 什麼時候會全部換掉。
- 結論：選二。清除帳號資料時通知 service worker 把其他分頁換到登入頁，這件事跟 cache 無關，所以照舊保留。新版 worker 啟用時刪除舊 API cache 的程式要一直保留，因為用過舊版的瀏覽器裡，舊的 API cache 可能還存著上次登入的帳號資料，而很久沒開啟 Taigu 的瀏覽器，要等下次開啟 Taigu、新版 worker 啟用時才會刪掉這份 cache；這段程式只在 worker 啟用與收到 `CLEAR_ACCOUNT_DATA` 時執行，不影響每個 request。

### 讀取自選股失敗時不顯示愛心按鈕

- 選項：
  - 一、照 `ui-guidelines.md` 的「回饋」，在愛心的位置顯示讀取失敗的提示與重試入口。
  - 二、不顯示愛心按鈕。
- 取捨：
  - 選一：愛心是頁首的一個圖示按鈕，放不下讀取失敗的說明，只放得下一個重試圖示，使用者看不出點這個圖示會重新讀取自選股。
  - 選二：使用者在個股詳情頁不能加入或移除自選股，要重新讀取自選股時，得到市場頁的「關注」分頁點 REC-R29 的「重試」。
- 結論：選二，並在 FAV-R1 寫下偏離「回饋」預設的設計理由。

## 做法要點

- 只改前端。
- 新版 worker 刪除舊 API cache 與回覆 `CHECK_ACCOUNT_CACHE` 的時機與原因，以及這兩段程式要一直保留的原因（見下面兩項與「決策」的「前端不再確認 Service Worker 支援帳號資料隔離」），實作時分別寫在 `service-worker.ts` 裡這兩段程式旁的註解。
- 舊版 worker 在新版啟用之後，仍可能把進行中的 request 的回應寫進 API cache（見 `service-worker.ts` 的 `activate`），所以新版 worker 除了在啟用時刪除舊的 API cache，收到 `CLEAR_ACCOUNT_DATA` 時也刪除一次，讓登出之後 Cache Storage 裡不留下前一個帳號的回應（ACCT-R17），這兩個時機都呼叫同一個刪除舊 API cache 的函式。不過這個做法仍擋不下一種情況（見 ACCT-R17）：舊版 worker 在新版啟用之前送出的 request，到使用者登出之後才收到回應，這筆回應會留到下一次清除帳號資料或下一版 worker 啟用時才刪掉。新版 worker 沒辦法讓已經被取代的舊版 worker 停止寫入 API cache，而且這種情況只會在新版 worker 啟用時發生一次，所以接受這個已知限制。
- 新版 worker 照舊以 `isolated` 回覆 `CHECK_ACCOUNT_CACHE`，而且這段程式要一直保留，因為舊版前端也會在新版 worker 底下執行：瀏覽器開啟 Taigu 時，舊版 worker 先用它 precache 的舊版前端回應，新版 worker 接著啟用並接管這個頁面。這個頁面只有在新版 worker 開始安裝之前就設好 `onupdatefound`，才會在新版啟用時重新整理（`serviceWorkerRegistration.ts`），而頁面要等 `load` 與 `register()` 完成才會設好。頁面來不及設好 `onupdatefound`，而新版 worker 又不回覆 `CHECK_ACCOUNT_CACHE` 時，這個頁面送出 request 之前向 worker 確認隔離會失敗，每個 request 都會等 2 秒後失敗，顯示「無法完成操作，請重新整理後再試一次。」。很久沒開啟 Taigu 的瀏覽器下次開啟時也一樣，所以沒辦法知道什麼時候可以拿掉。新版 worker 不 cache API 回應，回覆 `isolated` 也符合事實。
- `CLEAR_ACCOUNT_DATA` 的名稱與回覆的 `cleared` 都不變，這樣新版前端在仍支援隔離的舊版 worker 底下執行時，舊版 worker 也會刪除自己的 API cache。
