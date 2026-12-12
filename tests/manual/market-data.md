本文件的檢查都在開發環境執行，要用只拿來測試的 Google 帳號登入，因為第 8 步的指令會改掉這個帳號的方案。寫入行情資料的檢查只改動測試股 T01 的資料，以及先備份、檢查完再還原的大盤指數資料。開始之前先完成下面的準備：

1. 執行 `make start`。
2. 如果要檢查 MKT-R24.1，先做完這一段再繼續，因為這一段需要 scheduler 寫入真實的行情。
3. 執行 `docker compose -f compose.dev.yaml stop scheduler`，讓 scheduler 在檢查期間不會改動行情資料。
4. 執行下面的指令，把大盤指數的盤中走勢與收盤指數備份到本機的 `/tmp/taigu-market-backup.json`。後面有些段落會改動或刪除這些資料，全部檢查完照第 11 步還原。

   ```bash
   docker compose -f compose.dev.yaml exec -T api-server python manage.py dumpdata market.MarketIndexPerMinute market.MarketIndexHistory > /tmp/taigu-market-backup.json
   ```

5. 用 Google 帳號登入 `https://local.taigu.tw`。
6. 執行下面的指令準備測試股 T01（名稱是「測試股01」，scheduler 不會更新它），每次執行都會把它的價格重設成 10 元。

   ```bash
   docker compose -f compose.dev.yaml exec api-server python manage.py shell -c "
   from datetime import date
   from main.market.models import Company, StockInfo
   company, _ = Company.objects.get_or_create(pk='T01', defaults={'name': '測試股01', 'trade_type': None, 'business': ''})
   StockInfo.objects.update_or_create(company=company, defaults={'date': date.today(), 'quantity': 0, 'close_price': 10.0, 'fluct_price': 0.0})
   "
   ```

7. 把下面指令裡的 `<email>` 換成登入用的 Google 帳號 email。
8. 要切換到 Standard 方案時，執行下面的指令再重新整理頁面：

   ```bash
   docker compose -f compose.dev.yaml exec api-server python manage.py shell -c "
   from datetime import timedelta
   from django.utils import timezone
   from main.billing.models import BillingProfile
   BillingProfile.objects.filter(user__email='<email>').update(plan='standard', subscription_status='trialing', trial_started_at=timezone.now(), trial_ends_at=timezone.now() + timedelta(days=31), cancel_at_period_end=False)
   "
   ```

9. 段落裡寫「行動裝置模擬」時，在 Chrome DevTools 開啟 device toolbar（Toggle device toolbar），在 Dimensions 選「Responsive」並輸入 390 × 844，或選 iPhone 14 Pro 這類手機。其他段落用不開 device toolbar 的 Chrome 視窗，可用畫面是 1280 × 800，可以在 Console 執行 `[innerWidth, innerHeight]` 確認大小。
10. 所有段落都在 Standard 方案下檢查。
11. 全部檢查完之後，執行下面兩個指令，刪除檢查期間的大盤指數資料，再從第 4 步的備份還原：

    ```bash
    docker compose -f compose.dev.yaml exec api-server python manage.py shell -c "
    from main.market.cache import TimeSeriesStockInfoCacheManager
    from main.market.models import MarketIndexHistory, MarketIndexPerMinute
    MarketIndexPerMinute.objects.all().delete()
    MarketIndexHistory.objects.all().delete()
    TimeSeriesStockInfoCacheManager.delete('tse')
    TimeSeriesStockInfoCacheManager.delete('otc')
    "
    ```

    ```bash
    docker compose -f compose.dev.yaml exec -T api-server python manage.py loaddata --format=json - < /tmp/taigu-market-backup.json
    ```

    還原之後，在瀏覽器的 DevTools Console 執行 `indexedDB.deleteDatabase('taigu')` 再重新整理頁面，因為瀏覽器存下了「大盤指數測試資料」建立的假收盤指數，而且只會向後端要比存下的資料更新的日期。

12. 如果用 T01 新增過紀錄、計畫、關注或筆記，先刪除那些資料，再執行下面的指令刪除 T01：

    ```bash
    docker compose -f compose.dev.yaml exec api-server python manage.py shell -c "
    from main.market.models import Company
    Company.objects.filter(pk='T01').delete()
    "
    ```

13. 執行 `docker compose -f compose.dev.yaml start scheduler`。

### 大盤指數測試資料

先完成共用準備。下列指令會替換兩個指數的盤中走勢與歷史收盤指數，全部檢查完後照共用準備第 11 步還原。

```bash
docker compose -f compose.dev.yaml exec -T api-server python manage.py shell -c "
from datetime import date, timedelta
from main.market.cache import TimeSeriesStockInfoCacheManager
from main.market.models import MarketIndexHistory, MarketIndexPerMinute

today = date.today()
MarketIndexPerMinute.objects.all().delete()
MarketIndexHistory.objects.all().delete()
for market, number, price, change in [
    ('tse', 0, 23010.0, 10.0), ('tse', 90, 23100.5, 100.5),
    ('otc', 0, 249.0, -1.0), ('otc', 90, 252.5, 2.5),
]:
    MarketIndexPerMinute.objects.create(
        market=market, date=today, number=number, price=price, fluct_price=change
    )
MarketIndexHistory.objects.bulk_create([
    MarketIndexHistory(market='tse', date=today - timedelta(days=days), close_price=23000 - days * 5)
    for days in [*range(1, 36), 400]
] + [
    MarketIndexHistory(market='otc', date=today - timedelta(days=days), close_price=250 - days / 10)
    for days in range(50)
])
for market in ('tse', 'otc'):
    TimeSeriesStockInfoCacheManager.delete(market)
"
```

切換測試資料前關閉其他 Taigu 分頁，並在 DevTools 的 Application 面板清除 `taigu` IndexedDB 裡的 `marketIndexHistoricalPrices` 資料。

需要模擬盤中行情的 request 讀取失敗時，在 [Chrome DevTools 的 Request conditions 面板](https://developer.chrome.com/docs/devtools/request-conditions) 對 `*/api/market/market-index?*` 啟用封鎖規則，檢查完關閉該規則。

## MKT-R13.2 兩筆行情共用同一個入口

自動化 test 已驗證卡片內容都在同一個連結裡，以及鍵盤操作，但無法確認在實際版面上點選卡片內各個位置時實際點到的元素。

1. 在 [儀表板](https://local.taigu.tw/) 點選加權指數那一筆摘要。
2. 在大盤指數頁按「回儀表板」。
3. 對櫃買指數那一筆摘要、卡片標題、兩筆摘要之間的留白，各重複第 1 步與第 2 步。

預期：每次都開啟 `/market-index`。

## MKT-R13.7 第一次讀取失敗時使用 Cache

`[MKT-R13.7]` 的前端 test 讓卡片收到帶著 cache 標頭的盤中行情，檢查了卡片的顯示。`service-worker.ts` 的 test 用 Workbox 執行 service worker，檢查了盤中行情查詢因連線失敗結束時，worker 用上次存下的行情回應，並加上 cache 標頭。這些 test 的 service worker 與 Cache Storage 都是模擬的，瀏覽器實際註冊的 service worker 在真的 Cache Storage 上的結果，要在實際的瀏覽器確認。開發用的 dev server 不註冊 service worker，所以這項檢查先把 `https://local.taigu.tw` 換成 production build，檢查完再換回來。

1. 執行 `docker compose -f compose.dev.yaml stop frontend`。
2. 執行 `docker compose -f compose.dev.yaml run -d --rm --no-deps --use-aliases --name taigu-preview frontend sh -c "npm run build && npm run preview"`。這個 container 沿用 `frontend` 的網路名稱，所以 reverse proxy 會把 `https://local.taigu.tw` 的頁面轉給它。
3. 等 `docker logs taigu-preview` 印出 `http://localhost:3000/`。
4. 執行 `docker compose -f compose.dev.yaml restart reverse-proxy`，讓 reverse proxy 連到新的 container。
5. 開啟 [儀表板](https://local.taigu.tw/)，在 DevTools 的 Application > Service workers 確認 `service-worker.js` 的狀態是「activated and is running」，而且沒有勾選 Bypass for network。
6. 執行「大盤指數測試資料」的指令。
7. 重新整理儀表板，等兩個摘要出現，在 DevTools 的 Application > Cache Storage 確認 `api-cache-v2` 裡有 `/api/market/market-index`。
8. 在 Request conditions 面板啟用盤中行情的封鎖規則。
9. 重新整理儀表板。
10. 關閉盤中行情的封鎖規則。
11. 在 DevTools 的 Application > Storage 點「Clear site data」，移除 service worker 與它存的資料。這也會清掉登入狀態，之後的段落要照共用準備第 5 步重新登入。
12. 執行 `docker stop taigu-preview`。
13. 執行 `docker compose -f compose.dev.yaml up -d frontend`，等它的狀態變成 healthy。
14. 執行 `docker compose -f compose.dev.yaml restart reverse-proxy`。

預期：步驟 5 的 service worker 已經啟用；步驟 9 的卡片顯示兩個指數的摘要與走勢，沒有顯示「行情載入失敗」或更新失敗的提示。

## MKT-R14.1 從儀表板進入

自動化 test 已驗證大盤指數頁的行情日期、兩個指數的摘要與今日走勢，以及兩種回到儀表板的方式，但回到儀表板後的捲動位置取決於實際版面的內容高度，jsdom 沒有版面，所以要在真實瀏覽器確認。

1. 在 [儀表板](https://local.taigu.tw/) 把「大盤指數」卡片捲到視窗中間。
2. 點選「大盤指數」卡片。
3. 按「回儀表板」。
4. 重複第 2 步，再按瀏覽器的上一頁。

預期：兩種方式回到儀表板後，頁面捲動位置都與進入前相同。

### Tooltip 測試資料

MKT-R22.1 檢查 [大盤指數](https://local.taigu.tw/market-index) 上的兩張今日走勢，以及 [T01 個股詳情頁](https://local.taigu.tw/market/T01) 的今日走勢。其餘手動檢查從大盤指數頁選一張圖，並在 T01 個股詳情頁重複操作。

每次更換資料後，重新整理頁面再檢查。

這些檢查會改動大盤指數，開始前先完成共用準備的備份，結束後照共用準備第 11 步還原。

選點的回歸測試使用實際 ECharts，可執行 `docker compose -f compose.dev.yaml exec frontend npm test -- --run intradayTooltip.test.tsx`。

下面指令準備昨收價 100、11:30 的 99 與 11:35 的 103 兩筆行情。各節需要不同資料時，照該節說明替換指令裡的 `points` 再執行。`points` 的每一組值是從 09:00 起算的分鐘數與價格。

```bash
docker compose -f compose.dev.yaml exec api-server python manage.py shell -c "
from datetime import date
from main.market.cache import TimeSeriesStockInfoCacheManager
from main.market.models import MarketIndexPerMinute, StockInfo, StockPricePerMinute
points = [(150, 99.0), (155, 103.0)]
today = date.today()
for market in ('tse', 'otc'):
    MarketIndexPerMinute.objects.filter(market=market).delete()
    for minute, price in points:
        MarketIndexPerMinute.objects.create(market=market, date=today, number=minute, price=price, fluct_price=price - 100.0)
    TimeSeriesStockInfoCacheManager.delete(market)
StockPricePerMinute.objects.filter(company_id='T01').delete()
for minute, price in points:
    StockPricePerMinute.objects.create(company_id='T01', date=today, number=minute, price=price, fluct_price=price - 100.0)
last_price = points[-1][1]
StockInfo.objects.filter(company_id='T01').update(date=today, close_price=last_price, fluct_price=last_price - 100.0)
TimeSeriesStockInfoCacheManager.delete('T01')
"
```

## MKT-R22.1 在缺少行情的分鐘之間移動

回歸測試驗證 ECharts 的選點結果，這裡另外確認實際顯示的 tooltip 與指示線，也檢查觸控操作。

1. 執行「Tooltip 測試資料」的指令。
2. 開啟大盤指數頁的「今日」，找到加權指數圖表。
3. 在繪圖區把游標從 11:30 水平移到 11:35，過程中讓游標與折線保持一段垂直距離。
4. 在櫃買指數走勢圖與 T01 個股詳情頁的今日走勢圖重複第 3 步。
5. 開啟 DevTools 的行動裝置模擬。
6. 重新整理大盤指數頁與 T01 個股詳情頁。
7. 在三張今日走勢圖上依序觸控 11:31 與 11:34 的時間位置。

預期：移動期間 tooltip 持續顯示，不論用滑鼠還是觸控，指到 11:31 的位置時 tooltip 都顯示 11:30 的行情，指到 11:34 的位置時都顯示 11:35 的行情，垂直指示線與 tooltip 的時間一致，折線上也標出同一筆行情的資料點。

## MKT-R22.5 只有一筆資料

回歸測試驗證只有一筆時的選點結果，這裡另外確認整個繪圖區都能查閱。

1. 把「Tooltip 測試資料」指令裡的 `points` 改成 `[(150, 100.0)]`。
2. 執行修改後的指令。
3. 把游標從大盤指數與 T01 今日走勢圖繪圖區的 09:00 水平移到 13:30。

預期：Tooltip 持續顯示 11:30 的行情，垂直指示線維持在 11:30。

## MKT-R24.1 盤中更新成功

自動化 test 只確認圓點帶著呼吸用的 class，看不到實際的動畫，所以要在畫面上確認燈真的在呼吸。這一段要在交易日的 09:00 到 13:30 之間，用方案是 Standard 而且有持股的帳號檢查，而且要在共用準備第 3 步停下 scheduler 之前做，因為 scheduler 要寫入加權指數今天的盤中走勢。

1. 開啟 [儀表板](https://local.taigu.tw/)，等「大盤指數」卡片的摘要出現。
2. 點選「市場」，停在「持股」分頁。

預期：「大盤指數」卡片標題旁與市場頁「持股」「關注」分頁切換旁都有藍色圓點與「盤中」，圓點一直亮著，外圈在呼吸（反覆擴散、淡出）。
