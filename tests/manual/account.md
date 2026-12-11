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

`[ACCT-R17.1]` 的 test 檢查了登出時清除 IndexedDB、Cache Storage、最近點選過的股票與返回網址，也檢查了登入帳號 B 後看不到帳號 A 最近點選過的股票、不使用帳號 A 的返回網址。另外有 test 載入兩份前端程式來模擬兩個分頁，檢查了另一個分頁延遲中的回應沒有寫回 IndexedDB、清除途中開啟的分頁會等同一輪清除而不再清除一次，以及其他分頁會清掉畫面上帳號 A 的資料並換到登入頁。Test 的環境沒有 service worker，所以 service worker 寫進 Cache Storage 的回應，以及新舊版 service worker 交替時的清除，要在實際的瀏覽器確認。

1. 用帳號 A 登入。
2. 準備交易紀錄、現金股利、買賣計畫、關注、筆記與手續費折讓。
3. 逐一開啟頁面，讓資料寫入 API cache。
4. 在第二個分頁開啟同一帳號。
5. 在第二個分頁啟動資料讀取，保留延遲中的 request。
6. 在第一個分頁登出。
7. 確認 Cache Storage 的 API cache 已清除。
8. 從登入頁登入帳號 B。
9. 在 DevTools 的 Application 面板打開 Cache Storage。
10. 確認裡面沒有帳號 A 的資料，延遲中的 A 回應也沒有寫回帳號 B 讀取的 cache key。
11. 在受舊 service worker 控制的分頁重做步驟 1 到 10。
12. 確認前端要求重新整理，在新 worker 確認資料隔離與清除完成之前不能繼續讀寫。
13. 確認新版 service worker 使用 `api-cache-v2`，沒有讀取舊 service worker 延遲寫入 `api-cache` 的資料。

預期：使用者登入帳號 B 後，service worker cache 裡沒有帳號 A 的資料，其他分頁延遲中的 request 也沒有把帳號 A 的資料寫回 service worker cache。

## ACCT-R17.2 登入失效後換另一個帳號登入

`[ACCT-R17.2]` 的 test 檢查了登入失效時清除帳號 A 的資料，也檢查了登入帳號 B 後看不到帳號 A 最近點選過的股票、畫面返回 `/records?sid=2330`。另外有 test 載入兩份前端程式來模擬兩個分頁，檢查了另一個分頁延遲中的回應沒有寫回 IndexedDB，以及其他分頁會清掉畫面上帳號 A 的資料並換到登入頁。Test 的環境沒有 service worker，所以 service worker 寫進 Cache Storage 的回應要在實際的瀏覽器確認。

1. 依 ACCT-R17.1 的步驟 1 到 5 準備帳號 A 存在 API cache 的資料，以及兩個開著的分頁。
2. 執行下面的指令，把登入的到期時間改到 1 秒前：

   ```bash
   docker compose -f compose.dev.yaml exec api-server python manage.py shell -c "from datetime import timedelta; from django.utils import timezone; from main.account.models import RefreshToken; RefreshToken.objects.filter(user__email='<Email>', revoked_at__isnull=True).update(expires_at=timezone.now() - timedelta(seconds=1))"
   ```

3. 刪除 access token 的 cookie。
4. 在第一個分頁開啟 `https://local.taigu.tw/records?sid=2330`。
5. 在原分頁於 30 分鐘內登入帳號 B。
6. 在 DevTools 的 Application 面板打開 Cache Storage。
7. 確認裡面沒有帳號 A 的資料，延遲回應也沒有把資料寫回。

預期：使用者登入帳號 B 後，service worker cache 裡沒有帳號 A 的資料，其他分頁延遲中的 request 也沒有把帳號 A 的資料寫回 service worker cache。

## ACCT-R18.18 切回時已經恢復網路

`[ACCT-R18.18]` 的 test 用模擬的 `visibilitychange` 與 `navigator.onLine` 檢查，但加到手機主畫面的 Taigu 在背景時，切回來那一刻瀏覽器怎麼回報網路狀態，只能在真的手機確認。iOS 26.2 模擬器的 Safari 與加到主畫面的網頁 App 在 Wi-Fi 打開之後一分鐘內都沒有送出 `online`（見 [ACCT-R18 的設計理由](../../docs/specs/account.md#acct-r18-沒有網路或連不上後端時的畫面)），模擬器的設定也沒有飛航模式或 Wi-Fi 的開關，所以不能用模擬器。

1. 執行 `make tunnel`，在手機的瀏覽器開啟它印出的網址；或照 `tests/manual/app-install.md` 的「用手機」設定好手機，在手機的瀏覽器開啟 `https://local.taigu.tw`。
2. 在登入頁點「以測試帳號登入」。
3. 執行 `docker compose -f compose.dev.yaml exec api-server python manage.py shell -c "from main.account.models import User; from main.billing.models import BillingProfile; u = User.objects.get(email='test@local.taigu.tw'); BillingProfile.objects.update_or_create(user=u, defaults={'plan': 'free', 'subscription_status': 'canceled'})"`，把測試帳號改成 Free 方案。
4. 確認帳號持有 2330。
5. 把 Taigu 加到手機的主畫面（iPhone 的 Safari 是分享選單裡的「加入主畫面」），再點主畫面上 Taigu 的圖示開啟。
6. 點下方導覽列的「市場」。
7. 確認畫面在「持股」分頁。
8. 記下 2330 那一列的價格。
9. 打開手機的飛航模式，確認 Wi-Fi 也關閉，等畫面出現「沒有網路連線」的提示。
10. 回到主畫面，開啟「設定」App，關閉飛航模式，打開 Wi-Fi，等網路連上。
11. 執行 `docker compose -f compose.dev.yaml exec api-server python manage.py shell -c "from main.market.models import StockInfo; StockInfo.objects.filter(company_id='2330').update(close_price=1010, fluct_price=10)"`。
12. 回到主畫面，點 Taigu 的圖示切回 Taigu。

預期：步驟 12 之後「沒有網路連線」的提示已經消失；切回約 2 秒後，2330 那一列顯示 1,010。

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
