這份檔案的檢查都要用真的 service worker 換版。自動化 test 的 service worker 是模擬的，只檢查前端收到瀏覽器的通知之後怎麼處理；瀏覽器什麼時候下載新版、什麼時候啟用、重新載入之後拿到哪一版，要在實際的瀏覽器確認。

UPDATE-R2.9 會新增一筆交易紀錄，所以要用只拿來測試的 Google 帳號登入，不要用存有真實資料的帳號。這個帳號要持有 2330。

執行 `make start`，等所有 container 都啟動。Dev server 不註冊 service worker，所以步驟裡用 `make preview-frontend` 把 `https://local.taigu.tw` 換成 production build，用法見 `docs/guides/development.md`。

步驟裡的下面這些說法代表固定的操作：

- 「準備舊版」：照下面的步驟，讓瀏覽器安裝好目前上線的版本，當成舊版：
  1. 執行 `make preview-frontend LABEL=<代號>`。代號由英文字母與數字組成，每次都換一個沒用過的。畫面最上方會顯示代號，用來分辨目前是哪一版。
  2. 開啟 `https://local.taigu.tw`。
  3. 如果還沒登入，用 Google 帳號登入。
  4. 等 2 分鐘。
  5. 重新整理儀表板。PWA 沒有重新整理的按鈕，所以改成關閉 PWA 再開啟。
  6. 確認畫面最上方是步驟 1 的代號。
- 「上線新版」：再執行一次 `make preview-frontend LABEL=<代號>`，並換一個沒用過的代號。
- 「等新版下載完」：在原本的頁面停留 2 分鐘，不要換頁，也不要重新整理，因為前端每隔 1 分鐘才檢查一次有沒有新版。
- 「讓後端拒絕舊版」：照下面的步驟，上線 API 版本號比較大的新版，再讓後端只接受這個新版：
  1. 看 `frontend/src/utils/api.ts` 的 `API_VERSION` 是多少，把這個數字加 1，當成新版的 API 版本號。這個檔案不用改。
  2. 執行 `make preview-frontend LABEL=<代號> API_VERSION=<新版的 API 版本號>`，並換一個沒用過的代號。
  3. 把 `api-server/main/settings.py` 的 `MIN_API_VERSION` 改成新版的 API 版本號。存檔之後，`api-server` 會自動重新啟動。
- 「讓後端接受所有版本」：把 `api-server/main/settings.py` 的 `MIN_API_VERSION` 改回原本的數字。
- 「以寬版」與「刪除 access token 的 cookie」：見 `tests/manual/account.md` 的開頭。
- 「用 iPhone」：用 iOS 模擬器或真的 iPhone，準備方式見 `tests/manual/app-install.md` 開頭的「用 iOS 模擬器」與「用手機」。
- 「用 PWA」：照 `tests/manual/app-install.md` 開頭的「從主畫面開啟 Taigu 的 PWA」安裝並開啟。

沒有寫明瀏覽器的段落都用 Chrome 檢查。

全部檢查完之後，照下面的步驟還原：

1. 在 Chrome DevTools 的 Application > Storage 點「Clear site data」。
2. 在 iPhone 的「設定 > App > Safari > 進階 > 網站資料」刪除 `taigu.tw` 的資料。
3. 刪除 iPhone 主畫面上的 Taigu。
4. 執行 `make stop-preview-frontend`，換回 dev server。

## UPDATE-R1.1 頁面開著時上線新版

`[UPDATE-R1.1]` 的 test 檢查了前端每隔 1 分鐘讓瀏覽器檢查一次有沒有新版，以及新版下載完之後沒有重新載入。瀏覽器有沒有在背景下載新版，以及重新整理之後拿到哪一版，要在實際的瀏覽器確認。

1. 準備舊版。
2. 停留在儀表板，上線新版。
3. 等新版下載完。
4. 看畫面最上方的代號。
5. 重新整理頁面。

預期：步驟 4 仍是舊版的代號；步驟 5 之後，畫面顯示儀表板與新版的代號。

## UPDATE-R1.2 上線新版之後第一次開啟

開啟頁面時用 service worker 存下的舊版，是瀏覽器與 Workbox 的行為，自動化 test 沒有檢查。步驟 4 暫停提供前端檔案的 container，讓新版一定在頁面畫出來之後才下載完。

1. 準備舊版。
2. 關閉 Taigu 的分頁。
3. 上線新版。
4. 執行 `docker compose -f compose.dev.yaml pause frontend-preview`。
5. 開啟 `https://local.taigu.tw`。
6. 等儀表板畫出來。
7. 看畫面最上方的代號。
8. 執行 `docker compose -f compose.dev.yaml unpause frontend-preview`。
9. 等新版下載完。
10. 重新整理頁面。

預期：步驟 7 顯示舊版的儀表板與舊版的代號；步驟 10 之後，畫面顯示儀表板與新版的代號。

## UPDATE-R1.3 新版的檔案下載失敗

有檔案下載失敗時瀏覽器不啟用新版，是瀏覽器與 Workbox 的行為，自動化 test 沒有檢查。步驟 2 移走的是只有後台用得到的 JS 檔案，每一版的檔名都不同，所以瀏覽器不會用之前存下的檔案代替。

1. 準備舊版，停留在儀表板。
2. 執行 `make preview-frontend LABEL=<代號> && docker compose -f compose.dev.yaml exec -T frontend-preview sh -c "mv deployed/assets/Admin-*.js ."`，上線一個少了 JS 檔案的新版。
3. 等 2 分鐘。
4. 重新整理頁面。
5. 看畫面最上方的代號。
6. 執行 `docker compose -f compose.dev.yaml exec -T frontend-preview sh -c "mv Admin-*.js deployed/assets"`，把檔案放回去。
7. 等新版下載完。
8. 重新整理頁面。

預期：步驟 5 顯示舊版的儀表板與舊版的代號；步驟 8 之後，畫面顯示儀表板與新版的代號。

## UPDATE-R1.6 切回 Taigu 時檢查新版

`[UPDATE-R1.6]` 的 test 用模擬的事件檢查了切回 Taigu 時，前端會讓瀏覽器檢查有沒有新版。iOS 會暫停切到背景的頁面，切回之後頁面有沒有立刻檢查、有沒有收到新版啟用的通知，要在實際的 iPhone 確認。以下步驟先用 iPhone 的 Safari 做一次，再用 PWA 做一次。

1. 準備舊版，停留在儀表板。
2. 回到 iPhone 的主畫面。
3. 等 2 分鐘。
4. 上線新版。
5. 執行 `docker compose -f compose.dev.yaml logs -f --since 1s reverse-proxy | grep service-worker.js`。
6. 切回 Taigu。
7. 看步驟 5 的指令印出的內容。
8. 等 10 秒。
9. 點「市場」。

預期：步驟 6 切回的當下，步驟 5 的指令就印出 `GET /service-worker.js`；步驟 9 之後，畫面顯示市場頁與新版的代號。

## UPDATE-R2.1 換到其他頁面

`[UPDATE-R2.1]` 的 test 檢查了換頁時只重新載入一次，以及網址是 `/market/holding/2330`。重新載入之後拿到的是不是新版，要在實際的瀏覽器確認。以下步驟先用 Chrome 做一次，再用 iPhone 的 Safari 與 PWA 各做一次。

1. 準備舊版。
2. 開啟市場頁。用 Chrome 時以寬版開啟。
3. 用 Chrome 時，在 DevTools 的 Network 勾選「Preserve log」。
4. 用 Chrome 時，在 DevTools 的 Network 選「Doc」。
5. 上線新版。
6. 等新版下載完。
7. 點 2330 那一列。

預期：步驟 7 之後，畫面顯示 2330 的個股詳情頁與新版的代號。用 Chrome 時，Network 只多出一個 request，網址是 `/market/holding/2330`。

## UPDATE-R2.3 換版之後回到上一頁

`[UPDATE-R2.3]` 的 test 檢查了回到市場頁之後選項恢復成預設值。瀏覽器重新載入整頁之後，瀏覽紀錄有沒有保留，以及上一頁是不是新版，要在實際的瀏覽器確認。

1. 準備舊版。
2. 把 2330 加入自選股。
3. 開啟市場頁。
4. 點「關注」分頁。
5. 在搜尋框輸入「積」。
6. 上線新版。
7. 等新版下載完。
8. 點 2330 那一列。
9. 按瀏覽器的上一頁。

預期：步驟 8 之後，畫面顯示新版的代號；步驟 9 之後，畫面回到市場頁，選取的是「持股」分頁，搜尋框是空的，最上方仍是新版的代號。

## UPDATE-R2.7 頁面畫出來之前新版就下載完

`[UPDATE-R2.7]` 的 test 檢查了新版下載完就立刻重新載入，以及網址不變。頁面還在讀取時，瀏覽器會不會下載並啟用新版，要在實際的瀏覽器確認。步驟 4 暫停後端，讓新版在後端回應之前就下載完。

1. 準備舊版。
2. 關閉 Taigu 的分頁。
3. 上線新版。
4. 執行 `docker compose -f compose.dev.yaml pause api-server`。
5. 開啟 `https://local.taigu.tw/records?sid=2330`。
6. 等畫面最上方換成新版的代號。
7. 執行 `docker compose -f compose.dev.yaml unpause api-server`。

預期：步驟 6 不用操作，畫面就自己換成新版的代號；步驟 7 之後，畫面顯示 2330 的歷史紀錄，網址是 `/records?sid=2330`。

## UPDATE-R2.9 換版之後從編輯頁返回

`[UPDATE-R2.9]` 的 test 檢查了換版之後按「完成」會回到儀表板。iPhone 的 Safari 重新載入整頁之後，瀏覽紀錄有沒有保留，要在實際的 iPhone 確認。以下步驟用 iPhone 的 Safari 檢查。

1. 準備舊版，停留在儀表板。
2. 上線新版。
3. 等新版下載完。
4. 點右下角的加號按鈕。
5. 點「新增交易紀錄」。
6. 看畫面最上方的代號。
7. 填好所有欄位。
8. 按「新增買進紀錄」。
9. 按完成畫面的「完成」。
10. 刪除剛才新增的交易紀錄。

預期：步驟 6 顯示編輯頁與新版的代號；步驟 9 之後，畫面回到儀表板。

## UPDATE-R2.11 從 404 頁面換頁

`[UPDATE-R2.11]` 的 test 檢查了點「返回首頁」與按上一頁之後的畫面。瀏覽器重新載入整頁之後，網址與瀏覽紀錄對不對，要在實際的瀏覽器確認。

1. 準備舊版。
2. 開啟 `https://local.taigu.tw/records/abc`。
3. 上線新版。
4. 等新版下載完。
5. 點「返回首頁」。
6. 按瀏覽器的上一頁。

預期：步驟 5 之後，畫面顯示儀表板與新版的代號，網址是 `/`；步驟 6 之後，畫面回到 404 頁面，網址是 `/records/abc`。

## UPDATE-R2.12 登出時換版

`[UPDATE-R2.12]` 的 test 檢查了登出之後在登入頁重新載入。登出時前端會先換到登入頁，再回到上一筆瀏覽紀錄，瀏覽器可能因此取消重新載入，要在實際的瀏覽器確認。

1. 準備舊版。
2. 開啟設定頁（`/settings`）。
3. 上線新版。
4. 等新版下載完。
5. 點「登出」。
6. 點確認視窗裡的「登出」。
7. 看畫面最上方的代號。
8. 點 Google 登入按鈕。

預期：步驟 7 顯示登入頁與新版的代號，網址是 `/login`；步驟 8 之後，畫面換到 Google 的授權畫面。

## UPDATE-R2.13 Access Token 過期之後換頁

`[UPDATE-R2.13]` 的 test 檢查了換版的途中沒有更新 access token。重新載入整頁時，瀏覽器會中斷還沒收到回應的 request，登入狀態有沒有受影響要在實際的瀏覽器確認。

1. 準備舊版。
2. 開啟設定頁（`/settings`）。
3. 上線新版。
4. 等新版下載完。
5. 在 DevTools 的 Network 勾選「Preserve log」。
6. 刪除 access token 的 cookie。
7. 點導覽的「儀表板」。

預期：步驟 7 之後，畫面顯示儀表板與新版的代號，使用者仍是登入狀態；Network 裡只有一個 `refresh-token` 的 request，status code 是 200。

## UPDATE-R4.3 開啟時用的是太舊的版本

`[UPDATE-R4.3]` 的 test 檢查了 request 被拒絕之後，前端取消註冊 service worker 並重新載入，網址不變。重新載入之後拿到的是不是新版，要在實際的瀏覽器確認。

1. 準備舊版。
2. 關閉 Taigu 的分頁。
3. 讓後端拒絕舊版。
4. 開啟 `https://local.taigu.tw/records?sid=2330`。
5. 讓後端接受所有版本。
6. 用 PWA 做一次步驟 1 到步驟 5。步驟 2 改成關閉 PWA，步驟 4 改成從主畫面開啟 PWA。

預期：步驟 4 先出現讀取畫面，接著畫面自己換成新版的代號與 2330 的歷史紀錄，網址是 `/records?sid=2330`；步驟 6 開啟 PWA 之後，畫面自己換成新版的代號與儀表板。

## UPDATE-R4.5 新版在背景一直下載失敗

`[UPDATE-R4.5]` 的 test 檢查了 request 被拒絕之後，前端取消註冊 service worker 並重新載入。新版有檔案下載失敗時，重新載入之後拿到的是不是新版，要在實際的瀏覽器確認。以下步驟先用 Chrome 做一次，再用 iPhone 的 Safari 做一次。

1. 準備舊版。
2. 關閉 Taigu 的分頁。
3. 讓後端拒絕舊版。
4. 執行 `docker compose -f compose.dev.yaml exec -T frontend-preview sh -c "mv deployed/assets/Admin-*.js ."`，移走新版裡只有後台用得到的 JS 檔案。
5. 開啟 `https://local.taigu.tw/records`。
6. 讓後端接受所有版本。

預期：步驟 5 之後，畫面自己換成新版的代號與歷史紀錄頁。

## UPDATE-R4.8 被拒絕時連不上 Cloudflare Pages

`[UPDATE-R4.8]` 的 test 用模擬的 request 失敗檢查了前端不重新載入，也檢查了點「重試」之後會重新載入。前端連不上時，service worker 能不能照常開啟舊版的頁面，以及點「重試」之後拿到的是不是新版，要在實際的瀏覽器確認。步驟 4 暫停提供前端檔案的 container，模擬瀏覽器連不上 Cloudflare Pages。

1. 準備舊版。
2. 關閉 Taigu 的分頁。
3. 讓後端拒絕舊版。
4. 執行 `docker compose -f compose.dev.yaml pause frontend-preview`。
5. 開啟 `https://local.taigu.tw/records`。
6. 等畫面出現「重試」。
7. 看畫面最上方的代號。
8. 執行 `docker compose -f compose.dev.yaml unpause frontend-preview`。
9. 點「重試」。
10. 讓後端接受所有版本。

預期：步驟 7 顯示「無法連上 Taigu」與「重試」，最上方是舊版的代號；步驟 9 之後，畫面顯示歷史紀錄頁與新版的代號。
