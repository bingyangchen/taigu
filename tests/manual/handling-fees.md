執行 `make start`，用 Chrome 開啟 `https://local.taigu.tw`，再用一個只拿來測試的 Google 帳號登入，因為下面有些步驟會刪除這個帳號的資料或改變方案。下面指令裡的 `<email>` 都換成這個 Google 帳號的 email，費用與稅頁的網址是 `https://local.taigu.tw/handling-fee`。

步驟寫「換成新帳號」時，照下面的做法取得一個沒有任何資料、還在試用期的新帳號。第 1 步會刪除這個帳號在本機資料庫的所有資料：

1. 執行 `docker compose -f compose.dev.yaml exec api-server python manage.py shell -c "from main.account.models import User; User.objects.filter(email='<email>').delete()"`。
2. 重新整理頁面。
3. 如果畫面沒有回到歡迎頁或登入頁，開啟 `https://local.taigu.tw/login`。
4. 用同一個 Google 帳號登入。

步驟寫「切換到窄版」時，在 Chrome DevTools 開啟 device toolbar（Toggle device toolbar），在 Dimensions 選「Responsive」並輸入 390 × 844，或選 iPhone 14 Pro 這類手機。前端依可用畫面的大小切換版面，不看 user agent，所以切換之後版面立刻跟著換，不用重新整理頁面。沒有寫「切換到窄版」的段落都以寬版操作，也就是在桌面瀏覽器上不開 device toolbar，可用畫面是 1280 × 800，可以在 Console 執行 `[innerWidth, innerHeight]` 確認大小。

步驟寫「新增一筆交易紀錄」時，以寬版確認側邊欄是展開的（收合時點側邊欄頂端的展開按鈕，因為收合的側邊欄點「新增」會開啟選單），點側邊欄的「新增」（不要點旁邊的 ▾），在出現的「新增交易紀錄」視窗的「股票」選 2330，在「交易日期」填入步驟指定的日期，成交股數點「股」後在「成交股數」填 1，「成交單價」填 100，把「費用與稅」改成步驟指定的金額，再點「新增買進紀錄」，然後在完成畫面點「完成」。

步驟寫「新增一筆手續費折讓」時，在費用與稅頁點「新增折讓紀錄」，填入步驟指定的日期、折讓金額與備註，沒有指定的欄位維持原樣，再點編輯器的「新增折讓紀錄」，然後在完成畫面點「完成」。

長條的金額用游標移到長條上時出現的提示確認。

步驟寫「封鎖 API」時，在 [Chrome DevTools 的 Request conditions 面板](https://developer.chrome.com/docs/devtools/request-conditions) 加入並啟用 `*/api/*` 的封鎖規則，讓前端送到後端的 request 因連線失敗結束；寫「解除 API 封鎖」時，關閉這條規則。不要用 Network 面板 throttling 的 Offline，因為 Offline 會讓瀏覽器回報沒有網路，那是 ACCT-R18 的「沒有網路」，不是「連不上後端」。

## FEE-R1.1 有交易紀錄也有手續費折讓

前端沒有自動化 test。

1. 換成新帳號。
2. 新增一筆交易紀錄，交易日期是今天，費用與稅是 20。
3. 新增一筆交易紀錄，交易日期是今天，費用與稅是 30。
4. 開啟費用與稅頁。
5. 新增一筆手續費折讓，折讓金額 15。
6. 開啟 `https://local.taigu.tw/`，記下「費用與稅(-)」卡片的金額。
7. 點「費用與稅(-)」卡片，記下「累積費用與稅」最後停住的金額。
8. 開啟 `https://local.taigu.tw/`。
9. 新增一筆交易紀錄，交易日期是今天，費用與稅是 25。

預期：步驟 6 的卡片與步驟 7 的「累積費用與稅」都是 35 元；步驟 9 送出後，不用重新整理頁面，「費用與稅(-)」卡片就變成 60 元。

## FEE-R2.1 交易紀錄與手續費折讓在同一個月

前端沒有自動化 test。

1. 換成新帳號。
2. 新增一筆交易紀錄，交易日期是上個月的 3 號，費用與稅是 20。
3. 新增一筆交易紀錄，交易日期是上個月的 18 號，費用與稅是 30。
4. 新增一筆交易紀錄，交易日期是今天，費用與稅是 40。
5. 開啟費用與稅頁。
6. 新增一筆手續費折讓，日期是上個月的 20 號，折讓金額 15。
7. 把游標移到每一根長條上，確認長條的月份與金額。

預期：長條圖只有上個月與這個月兩根長條，上個月的是 35 元，這個月的是 40 元。

## FEE-R3.1 6M 計入起算月份裡早於 182 天的紀錄

前端沒有自動化 test。

1. 換成新帳號。
2. 算出今天往前 182 天的日期，記下那一天所在的月份（例如今天是 2026-10-21 時，往前 182 天是 2026-04-22，月份是 2026 年 4 月）。
3. 如果步驟 2 那一天是當月的 1 號或 2 號，停止這項檢查，等到那一天落在 3 號以後的日子再做，因為這時 2 號不會早於往前 182 天的那一天。
4. 新增一筆交易紀錄，交易日期是步驟 2 那個月份的前一個月的 15 號，費用與稅是 20。
5. 新增一筆交易紀錄，交易日期是步驟 2 那個月份的 2 號，費用與稅是 20。
6. 開啟費用與稅頁。
7. 把游標移到長條上，確認長條的月份與金額。

預期：選取的時間區間是 6M，長條圖只有步驟 2 那個月份的一根 20 元的長條，沒有前一個月的長條。

## FEE-R4.1 沒有任何交易紀錄

前端沒有自動化 test。

1. 換成新帳號。
2. 開啟費用與稅頁。

預期：「累積費用與稅」是 0 元，畫面顯示「費用與稅由交易紀錄產生，請先新增交易紀錄。」，沒有長條圖。

## FEE-R6.1 日期不同與日期相同的手續費折讓

`test_list_discounts_with_records` 只驗證日期不同時的順序，日期相同時的順序與畫面上的列表要人工確認。

1. 換成新帳號。
2. 開啟費用與稅頁。
3. 新增一筆手續費折讓，日期是 2026-09-15，折讓金額 10，備註「B」。
4. 新增一筆手續費折讓，日期是 2026-09-01，折讓金額 10，備註「A」。
5. 新增一筆手續費折讓，日期是 2026-09-15，折讓金額 10，備註「C」。
6. 重新整理頁面。

預期：列表由上到下依序是「C」「B」「A」。

## FEE-R11.1 沒有修改就返回

前端沒有自動化 test。

1. 切換到窄版。
2. 開啟費用與稅頁。
3. 點「新增折讓紀錄」。
4. 點左上角的返回按鈕。

預期：畫面直接回到費用與稅頁，沒有出現確認視窗。

## FEE-R11.2 輸入折讓金額後返回

前端沒有自動化 test。

1. 換成新帳號。
2. 切換到窄版。
3. 開啟費用與稅頁。
4. 點「新增折讓紀錄」。
5. 在折讓金額輸入 200。
6. 點左上角的返回按鈕。
7. 點確認視窗的「捨棄變更」。

預期：步驟 6 出現的確認視窗，標題是「捨棄變更？」，說明是「離開後，尚未送出的內容不會被儲存。」；步驟 7 之後畫面回到費用與稅頁，列表沒有任何手續費折讓。

## FEE-R12.1 開啟不存在的手續費折讓

前端沒有自動化 test。

1. 切換到窄版。
2. 在網址列開啟 `https://local.taigu.tw/handling-fee/discounts/999999/edit`。
3. 等頁面載入完成。
4. 點左上角的返回按鈕。

預期：步驟 3 的編輯頁顯示「找不到這筆資料，可能已經被刪除或尚未載入完成。」，沒有任何欄位；步驟 4 之後網址變成 `https://local.taigu.tw/handling-fee`。

## FEE-R13.1 Free 方案用完額度後新增手續費折讓

沒有 test 驗證 Free 方案用完額度時仍能新增手續費折讓，前端也沒有自動化 test。

1. 換成新帳號。
2. 執行 `docker compose -f compose.dev.yaml exec api-server python manage.py shell -c "from datetime import date; from main.account.models import User; from main.billing.models import BillingProfile, Plan, SubscriptionStatus; from main.market.models import Company; from main.trade_record.models import TradeRecord; u = User.objects.get(email='<email>'); BillingProfile.objects.filter(user=u).update(plan=Plan.FREE, subscription_status=SubscriptionStatus.CANCELED); c = Company.objects.get(pk='2330'); TradeRecord.objects.bulk_create([TradeRecord(owner=u, company=c, deal_time=date.today(), deal_price=100, deal_quantity=1, handling_fee=1) for _ in range(20)])"`，把帳號改成 Free 方案，並新增這個月的 20 筆交易紀錄。
3. 重新整理頁面。
4. 開啟費用與稅頁。
5. 新增一筆手續費折讓，折讓金額 200。

預期：步驟 5 點編輯器的「新增折讓紀錄」之後，畫面沒有出現「這個月的新增額度已用完」的視窗，編輯器顯示完成畫面；點「完成」之後列表出現這筆 200 元的手續費折讓。

## FEE-R17.1 連不上後端時送出

`[FEE-R17.1]` 的 test 只驗證送出失敗後編輯器維持開啟、內容都還在，錯誤提示與列表沒有多出這筆要人工確認。

1. 換成新帳號。
2. 開啟費用與稅頁。
3. 點「新增折讓紀錄」，在折讓金額輸入 200。
4. 封鎖 API。
5. 點視窗裡的「新增折讓紀錄」。
6. 解除 API 封鎖。
7. 按 Esc，在「捨棄變更？」確認視窗點「捨棄變更」。

預期：步驟 5 之後畫面出現錯誤提示；步驟 7 之後列表沒有任何手續費折讓。
