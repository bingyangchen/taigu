注意：這份檔案的指令會刪除或修改開發環境資料庫裡的資料，包括登入帳號的紀錄，所以要用只拿來測試的 Google 帳號登入，不要用存有真實資料的帳號。

執行 `make start`，準備一個能登入的 Google 帳號，再用 Chrome 開啟 `https://local.taigu.tw`。下面的指令要把 `<Email>` 換成登入用的 Google 帳號的 Email。

ACCT-R17.1 與 ACCT-R17.2 另外需要第二個 Google 帳號，當成帳號 B 登入。開始之前先開啟 `https://accounts.google.com`，在這個 Chrome 也登入第二個 Google 帳號。後端產生的授權網址沒有要求 Google 每次都顯示選擇帳號的畫面，所以 Chrome 只登入一個 Google 帳號時，Google 可能直接用那一個帳號授權。

步驟裡的下面這些說法代表固定的操作：

- 「以寬版」：用不開 DevTools device toolbar 的 Chrome，可用畫面是 1280 × 800，可以在 Console 執行 `[innerWidth, innerHeight]` 確認大小。
- 「以窄版」：在 DevTools 開啟 device toolbar（Toggle device toolbar），在 Dimensions 選「Responsive」並輸入 390 × 844，或選 iPhone 14 Pro 這類手機。前端依可用畫面的大小切換版面，不看 user agent，所以切換之後版面立刻跟著換，不用重新整理頁面。
- 「登出」：開啟 `https://local.taigu.tw/settings`，點「登出」，再點確認視窗裡的「登出」。
- 「用 Google 帳號登入」：開啟 `https://local.taigu.tw/login`，點 Google 登入按鈕，在 Google 的畫面選擇帳號並同意授權。
- 「刪除 access token 的 cookie」：在 DevTools 的 Application > Cookies > `https://local.taigu.tw` 刪除 `__Host-access_token`。這個 cookie 原本在 15 分鐘後過期，所以刪除它等於閒置超過 15 分鐘。

## ACCT-R1.1 從登入頁登入

`[ACCT-R1.1]` 的前端 test 用模擬的後端檢查了登入頁送給後端的 `redirect_uri` 與登入後換到儀表板，後端的 test 檢查了 Google 授權網址帶的 `redirect_uri`；Google 授權與瀏覽器的 cookie 規則只能在實際瀏覽器確認。

1. 如果已登入，登出。
2. 如果 DevTools 的 Application > Session Storage > `https://local.taigu.tw` 有 `pathAndQueryString`，刪除這一筆。
3. 用 Google 帳號登入。

預期：畫面回到 Taigu 並換到儀表板 `/`。

## ACCT-R6.2 多個分頁同時更新 Access Token

`[ACCT-R6.2]` 的 test 在同一個 test 裡載入兩份前端程式來模擬兩個分頁，分頁之間的鎖也是模擬的；後端的 test 檢查了內部確認登入不占用 `me` 的讀取額度。兩個實際的分頁共用瀏覽器的鎖與 cookie 時的結果，要在實際的瀏覽器確認。

1. 登入。
2. 在同一個瀏覽器開啟兩個 Taigu 分頁。
3. 在兩個分頁開啟 DevTools 的 Network 面板並保留紀錄。
4. 刪除 access token 的 cookie。
5. 讓兩個分頁同時重新讀取資料。
6. 檢查 `account/me?check_session=1`、`account/refresh-token` 的順序與回應，確認等待中的分頁先重新確認登入，沒有使用舊 token 觸發 replay。

預期：各分頁都取得資料並維持登入，不因同時更新 access token 而結束登入。

## ACCT-R17.1 主動登出後換另一個帳號登入

`[ACCT-R17.1]` 的 test 檢查了登出時清除 IndexedDB、Cache Storage、最近點選過的股票與返回網址，也檢查了登入帳號 B 後看不到帳號 A 最近點選過的股票、不使用帳號 A 的返回網址。模擬兩個分頁的 test 檢查了另一個分頁延遲中的回應沒有寫回 IndexedDB、清除途中開啟的分頁會等同一輪清除，以及其他分頁會清掉畫面上帳號 A 的資料並換到登入頁。`service-worker.ts` 的 test 用 Workbox 執行 service worker，檢查了清除之後才送達的回應不會存進 API cache、清除時把其他分頁換到登入頁並刪除 API cache，以及新版 worker 刪除舊版的 API cache；還在舊版 worker 控制下的頁面不讀寫資料，也有 test 檢查。這些 test 的 service worker 都是模擬的，瀏覽器實際註冊、啟用 service worker，以及它在真的 Cache Storage 與分頁上的結果，要在實際的瀏覽器確認。開發用的 dev server 不註冊 service worker，所以這項檢查先把 `https://local.taigu.tw` 換成 production build，檢查完再換回來。

1. 執行 `docker compose -f compose.dev.yaml stop frontend`。
2. 執行 `docker compose -f compose.dev.yaml run -d --rm --no-deps --use-aliases --name taigu-preview frontend sh -c "npm run build && npm run preview"`。這個 container 沿用 `frontend` 的網路名稱，所以 reverse proxy 會把 `https://local.taigu.tw` 的頁面轉給它。
3. 等 `docker logs taigu-preview` 印出 `http://localhost:3000/`。
4. 執行 `docker compose -f compose.dev.yaml restart reverse-proxy`，讓 reverse proxy 連到新的 container。
5. 開啟 `https://local.taigu.tw/login`，在 DevTools 的 Application > Service workers 確認 `service-worker.js` 的狀態是「activated and is running」。
6. 用帳號 A 登入；如果帳號 A 沒有現金股利紀錄，新增一筆。
7. 開啟儀表板，在 DevTools 的 Application > Cache Storage 確認 `api-cache-v2` 裡有 `/api/cash-dividends`。
8. 在第二個分頁開啟 `https://local.taigu.tw/records`。
9. 在第一個分頁登出。
10. 切到第二個分頁，再看 Cache Storage。
11. 在第一個分頁從登入頁登入帳號 B，開啟儀表板。
12. 在 Cache Storage 點 `api-cache-v2` 裡的 `/api/cash-dividends`，看下方的回應內容。
13. 在 DevTools 的 Application > Storage 點「Clear site data」，移除 service worker 與它存的資料。
14. 執行 `docker stop taigu-preview`。
15. 執行 `docker compose -f compose.dev.yaml up -d frontend`，等它的狀態變成 healthy。
16. 執行 `docker compose -f compose.dev.yaml restart reverse-proxy`。

預期：步驟 5 的 service worker 已經啟用；步驟 10 的第二個分頁在登入頁，Cache Storage 沒有 `api-cache-v2`，或 `api-cache-v2` 裡沒有任何項目；步驟 12 的回應沒有帳號 A 的現金股利紀錄。

## ACCT-R17.2 登入失效後換另一個帳號登入

`[ACCT-R17.2]` 的 test 檢查了登入失效時清除帳號 A 的資料，也檢查了登入帳號 B 後看不到帳號 A 最近點選過的股票、畫面返回 `/records?sid=2330`。模擬兩個分頁的 test 與 `service-worker.ts` 的 test 檢查的內容見 ACCT-R17.1 一節；瀏覽器實際註冊的 service worker 在真的 Cache Storage 與分頁上的結果，同樣要在實際的瀏覽器用 production build 確認。

1. 照 ACCT-R17.1 的步驟 1 到 8 操作。
2. 執行下面的指令，把登入的到期時間改到 1 秒前：

   ```bash
   docker compose -f compose.dev.yaml exec api-server python manage.py shell -c "from datetime import timedelta; from django.utils import timezone; from main.account.models import RefreshToken; RefreshToken.objects.filter(user__email='<Email>', revoked_at__isnull=True).update(expires_at=timezone.now() - timedelta(seconds=1))"
   ```

3. 刪除 access token 的 cookie。
4. 在第一個分頁開啟 `https://local.taigu.tw/records?sid=2330`。
5. 切到第二個分頁，再看 Cache Storage。
6. 在第一個分頁於 30 分鐘內登入帳號 B，等畫面換到 `/records?sid=2330`，再開啟儀表板。
7. 在 Cache Storage 點 `api-cache-v2` 裡的 `/api/cash-dividends`，看下方的回應內容。
8. 照 ACCT-R17.1 的步驟 13 到 16 換回 dev server。

預期：步驟 5 的第二個分頁在登入頁，Cache Storage 沒有 `api-cache-v2`，或 `api-cache-v2` 裡沒有任何項目；步驟 7 的回應沒有帳號 A 的現金股利紀錄。

## ACCT-R18.18 切回時已經恢復網路

`[ACCT-R18.18]` 的 test 用模擬的 `visibilitychange` 與 `navigator.onLine` 檢查，但加到手機主畫面的 Taigu 在背景時，切回來那一刻瀏覽器怎麼回報網路狀態，只能在真的手機確認。iOS 26.2 模擬器的 Safari 與加到主畫面的網頁 App 在 Wi-Fi 打開之後一分鐘內都沒有送出 `online`（見 [ACCT-R18 的設計理由](../../docs/specs/account.md#acct-r18-沒有網路或連不上後端時的畫面)），模擬器的設定也沒有飛航模式或 Wi-Fi 的開關，所以不能用模擬器。

1. 執行 `make seed-test-account`，讓測試帳號持有 2330。
2. 執行 `docker compose -f compose.dev.yaml exec api-server python manage.py shell -c "from main.account.models import User; from main.billing.models import BillingProfile; u = User.objects.get(email='test@local.taigu.tw'); BillingProfile.objects.update_or_create(user=u, defaults={'plan': 'free', 'subscription_status': 'canceled'})"`，把測試帳號改成 Free 方案。
3. 執行 `make tunnel`，在手機的瀏覽器開啟它印出的網址；或照 `tests/manual/app-install.md` 的「用手機」設定好手機，在手機的瀏覽器開啟 `https://local.taigu.tw`。
4. 把 Taigu 加到手機的主畫面（iPhone 的 Safari 是分享選單裡的「加入主畫面」），再點主畫面上 Taigu 的圖示開啟。
5. 在剛開啟的 Taigu 裡登入：畫面是歡迎頁時，點頁首的「登入」，再點「以測試帳號登入」。從主畫面開啟的 Taigu 不一定跟瀏覽器共用登入狀態，所以要在這裡登入。
6. 點下方導覽列的「市場」。
7. 確認畫面在「持股」分頁，記下 2330 那一列的價格。
8. 打開手機的飛航模式，確認 Wi-Fi 也關閉，等畫面出現「沒有網路連線」的提示。
9. 回到主畫面，開啟「設定」App，關閉飛航模式，打開 Wi-Fi，等網路連上。
10. 執行 `docker compose -f compose.dev.yaml exec api-server python manage.py shell -c "from main.market.models import StockInfo; StockInfo.objects.filter(company_id='2330').update(close_price=1010, fluct_price=10)"`。
11. 回到主畫面，點 Taigu 的圖示切回 Taigu。

預期：步驟 11 之後「沒有網路連線」的提示已經消失；切回約 2 秒後，2330 那一列顯示 1,010。

## ACCT-R18.19 使用中途沒有網路時送出

`[ACCT-R18.19]` 的 test 檢查了錯誤提示出現、「沒有網路連線」的提示仍在、編輯器維持開啟且填好的內容都還在，也檢查了沒有存下這筆紀錄；test 的環境不排版，所以兩個提示有沒有互相蓋住，要在實際的版面上確認。

1. 以窄版開啟 `https://local.taigu.tw/records/trade/new`。
2. 「股票」選 2330 台積電，「成交股數」填 1，「成交單價」填 600。
3. 在 DevTools 的 Network 面板把 throttling 設成「Offline」。
4. 等 3 秒以上，確認畫面出現「沒有網路連線」的提示。
5. 點「新增買進紀錄」。
6. 把 throttling 改回「No throttling」。
7. 按返回，在「捨棄變更？」確認視窗點「捨棄變更」。
8. 以寬版重做步驟 1 到 7。

預期：步驟 5 之後的錯誤提示與「沒有網路連線」的提示不互相蓋住。
