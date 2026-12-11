每一節開始之前，先完成這些準備：

1. 執行 `make start`。
2. 用一個專門用來測試的 Google 帳號，在桌面瀏覽器的 Chrome 登入 `https://local.taigu.tw`。下面的指令會刪除這個帳號的付款紀錄，所以不要用平常記帳的帳號。
3. 在 repo 的根目錄執行各節的指令，並把指令裡的 `<email>` 換成這個 Google 帳號的 email。
4. 執行下面的指令，把這個帳號移出白名單。白名單上的使用者在方案頁看不到「方案選擇」區塊。

   ```bash
   docker compose -f compose.dev.yaml exec api-server python manage.py standard_whitelist remove <email>
   ```

各節的「方案頁」指 `https://local.taigu.tw/settings/current-plan`。

### 設定成未訂閱

這個指令會刪除這個帳號的付款紀錄，再把訂閱設成未訂閱、試用期在 9 天前結束。

```bash
docker compose -f compose.dev.yaml exec api-server python manage.py shell -c "
EMAIL = '<email>'
from datetime import timedelta
from django.utils import timezone
from main.billing.models import BillingProfile, SubscriptionPayment
trial_ends_at = timezone.now() - timedelta(days=9)
SubscriptionPayment.objects.filter(user__email=EMAIL).delete()
BillingProfile.objects.filter(user__email=EMAIL).update(plan='free', subscription_status='canceled', billing_interval='month', trial_started_at=trial_ends_at - timedelta(days=31), trial_ends_at=trial_ends_at, current_period_started_at=None, current_period_ends_at=None, cancel_at_period_end=False, ended_by_failed_renewal=False)
"
```

## BILL-R13.2 前往綠界付款

前端的自動化 test 只確認方案頁向後端建立訂單之後，用 POST 把後端給的參數送到後端給的綠界網址；綠界收不收這些參數、會不會顯示信用卡付款頁，要連到綠界的 stage 環境才知道。

1. 執行「設定成未訂閱」指令。
2. 開啟方案頁。
3. 點「方案選擇」區塊的「月繳」。
4. 點「前往綠界付款」。

預期：瀏覽器換到網址以 `https://payment-stage.ecpay.com.tw` 開頭的綠界信用卡付款頁。

## BILL-R17.2 從綠界付款頁按上一頁

前端的自動化 test 只在 jsdom 送出 `persisted` 是 `true` 的 `pageshow` 事件，模擬瀏覽器從 bfcache 還原方案頁。jsdom 沒有 bfcache，也不會真的換到綠界的網站，所以從綠界按上一頁時，瀏覽器會不會從 bfcache 還原方案頁，以及之後開啟的「確認訂閱 Standard」視窗會不會被瀏覽器的上一頁紀錄關掉，要在真的瀏覽器上確認。

1. 執行「設定成未訂閱」指令。
2. 開啟方案頁。
3. 點「方案選擇」區塊的「月繳」，再點「前往綠界付款」。
4. 等瀏覽器換到綠界的付款頁之後，按瀏覽器的上一頁。
5. 點「方案選擇」區塊的「年繳」。

預期：第 4 步之後畫面顯示方案頁，沒有開著的「確認訂閱 Standard」視窗，「月繳」與「年繳」可以點選；第 5 步之後畫面顯示「確認訂閱 Standard」視窗，寫出「付款週期 年繳」，而且視窗沒有自己關閉。
