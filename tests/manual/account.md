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

`[ACCT-R1.1]` 的 test 用模擬的後端檢查了登入頁送給後端與 Google 的 `redirect_uri`，以及登入後換到儀表板；Google 授權與瀏覽器的 cookie 規則只能在實際瀏覽器確認。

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
7. 在一個分頁更換綁定的 Google 帳號，同時讓另一個分頁更新 access token。
8. 確認兩種操作使用同一把鎖，兩個分頁之後仍可讀取資料。

預期：各分頁都取得資料並維持登入，不因同時更新 access token 而結束登入。

## ACCT-R17.1 主動登出後換另一個帳號登入

`[ACCT-R17.1]` 的 test 只有一個分頁，也沒有 service worker：它檢查了登出時清除 IndexedDB、Cache Storage、最近點選過的股票與返回網址，清除完成後 Local Storage 沒有留下 `accountSessionCleanupPending`，也檢查了登入帳號 B 後看不到帳號 A 最近點選過的股票、不使用帳號 A 的返回網址。Service worker 寫進 Cache Storage 的資料，以及其他分頁延遲中的 request 會不會在清除之後寫回帳號 A 的資料，要在實際的瀏覽器確認。

1. 用帳號 A 登入。
2. 準備交易紀錄、現金股利、買賣計畫、關注、筆記與手續費折讓。
3. 逐一開啟頁面，讓資料寫入 IndexedDB 與 API cache。
4. 在第二個分頁開啟同一帳號。
5. 在第二個分頁啟動資料讀取，保留延遲中的 request。
6. 在第一個分頁登出。
7. 確認 Cache Storage 的 API cache 已清除，其他分頁也停止使用舊資料。
8. 從登入頁登入帳號 B。
9. 在 DevTools 的 Application 面板打開 IndexedDB 與 Cache Storage。
10. 確認裡面沒有帳號 A 的資料，延遲中的 A 回應也沒有寫回帳號 B 讀取的 cache key。
11. 重新準備上述資料與兩個分頁，以檢查清除尚未完成時的協調。
12. 在 DevTools 的 Sources 開啟 `api.ts`。
13. 在 `clearLocalAccountData` 中設定 breakpoint。
14. 在第一個分頁登出。
15. 等程式停在清除流程的 breakpoint。
16. 讓第二個分頁完成重新載入並開始讀取 `me`。
17. 確認第二個分頁等待同一輪清除，不再次改變 `accountSessionVersion`，也不使第一個分頁重新載入。
18. 繼續執行第一個分頁的清除流程。
19. 確認兩個分頁都完成清除。
20. 在受舊 service worker 控制的分頁重做上述檢查。
21. 確認前端要求重新整理，在新 worker 確認資料隔離與清除完成之前不能繼續讀寫。
22. 確認新版 service worker 使用 `api-cache-v2`，沒有讀取舊 service worker 延遲寫入 `api-cache` 的資料。

預期：使用者登入帳號 B 後，瀏覽器的 IndexedDB 與 service worker cache 裡沒有帳號 A 的資料，其他分頁延遲中的 request 也沒有寫回帳號 A 的資料。

## ACCT-R17.2 登入失效後換另一個帳號登入

`[ACCT-R17.2]` 的 test 只有一個分頁，也沒有 service worker：它檢查了登入失效時清除帳號 A 的資料，也檢查了登入帳號 B 後看不到帳號 A 最近點選過的股票、畫面返回 `/records?sid=2330`。Service worker 寫進 Cache Storage 的資料，以及其他分頁延遲中的 request 會不會在清除之後寫回帳號 A 的資料，要在實際的瀏覽器確認。

1. 依 ACCT-R17.1 的步驟 1 到 5 準備帳號 A 存在 IndexedDB 與 API cache 的資料，以及兩個開著的分頁。
2. 執行下面的指令，把登入的到期時間改到 1 秒前：

   ```bash
   docker compose -f compose.dev.yaml exec api-server python manage.py shell -c "from datetime import timedelta; from django.utils import timezone; from main.account.models import RefreshToken; RefreshToken.objects.filter(user__email='<Email>', revoked_at__isnull=True).update(expires_at=timezone.now() - timedelta(seconds=1))"
   ```

3. 刪除 access token 的 cookie。
4. 在第一個分頁開啟 `https://local.taigu.tw/records?sid=2330`。
5. 在原分頁於 30 分鐘內登入帳號 B。
6. 在 DevTools 的 Application 面板打開 IndexedDB 與 Cache Storage。
7. 確認裡面沒有帳號 A 的資料，延遲回應也沒有把資料寫回。

預期：使用者登入帳號 B 後，瀏覽器的 IndexedDB 與 service worker cache 裡沒有帳號 A 的資料，其他分頁延遲中的 request 也沒有寫回帳號 A 的資料。

## ACCT-R18.18 切回時已經恢復網路

`[ACCT-R18.18]` 的 test 用模擬的 `visibilitychange` 與 `navigator.onLine` 檢查，但安裝成 PWA 的 Taigu 在背景時瀏覽器怎麼回報網路狀態，要在實際的 PWA 確認。iOS 模擬器在網路恢復後一分鐘內都沒有送出 `online`，動作裡的「瀏覽器回報有網路」不會發生，所以不用模擬器。下面的步驟用桌面 Chrome 安裝的 PWA，把 PWA 的視窗縮到最小再切回來；也可以執行 `make tunnel`，在手機開啟印出的網址並安裝成 PWA，照同樣的順序檢查。

1. 執行 `docker compose -f compose.dev.yaml exec api-server python manage.py shell -c "from main.account.models import User; from main.billing.models import BillingProfile; u = User.objects.get(email='<Email>'); BillingProfile.objects.update_or_create(user=u, defaults={'plan': 'free', 'subscription_status': 'canceled'})"`，把帳號改成 Free 方案。
2. 確認帳號持有 2330。
3. 用 PWA 開啟 Taigu。
4. 點側邊欄的「市場」。
5. 確認畫面在「持股」分頁。
6. 記下 2330 那一列的價格。
7. 關閉 Mac 的 Wi-Fi，等畫面出現「沒有網路連線」的提示。
8. 在 PWA 的視窗按 Cmd+M，把視窗縮到最小。
9. 打開 Mac 的 Wi-Fi，等網路連上。
10. 執行 `docker compose -f compose.dev.yaml exec api-server python manage.py shell -c "from main.market.models import StockInfo; StockInfo.objects.filter(company_id='2330').update(close_price=1010, fluct_price=10)"`。
11. 點 Dock 上 Taigu 的圖示，讓 PWA 的視窗回到畫面上。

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

預期：步驟 5 之後的錯誤提示與「沒有網路連線」的提示不互相蓋住，「沒有網路連線」的提示也沒有蓋住「新增買進紀錄」按鈕。
