# Log 與錯誤通知

## 記 Log 的規則

Prod 的後端記 ERROR 時會通知開發者，所以記 log 時要遵守以下規則：

- 需要開發者處理的問題記 ERROR，會自己恢復的問題記 WARNING，例如某一次 request 逾時。
- 原本以為會自己恢復的問題拖得太久時，改記 ERROR，例如後端一直連不上綠界，使用者的續訂超過 3 天還沒有處理完。
- View 自己回應 5xx 之前，要先記一筆寫出原因的 log，等級照這裡的規則決定。例如後端連不上 Google 時，先記下連不上的原因，再回 502。Django 替這個 5xx 記的 ERROR 沒有寫原因，也不會送通知。
- 變數的值要用參數傳給 logger，不能直接寫進訊息，否則通知會把使用者的資料傳給 Telegram。
- 要在 ERROR log 裡記下 exception 時，用 `logger.exception`，或用 `exc_info` 傳入。如果只把 exception 當成訊息的參數，通知就不會寫出它的類別與出錯的位置。

## 錯誤通知

後端記 ERROR 或 CRITICAL 時，用 Telegram bot 通知開發者。API、management command、Gunicorn 與 scheduler 都用同一個 logging handler 送通知，所以程式只要記 log，不用自己送。Dev 環境不送通知，因為測試會故意觸發 ERROR。

> 設計理由：沒有採用的做法是另外開一個 container，讀其他 container 的 log 再送通知。這樣讀到的訊息已經填入變數的值，所以要用 regex 才能去掉使用者的資料，或判斷兩筆 log 是不是同一種錯誤。之後有人改了訊息的寫法，regex 就可能失效。而且這個 container 也在同一台 EC2 上，EC2 故障時一樣送不出通知。
>
> 也沒有採用 Sentry 這種現成的服務，因為它的免費方案只能用 email 通知，要付費才能接 Telegram。它的 SDK 預設還會把程式裡變數的值傳給 Sentry，這些值可能有使用者的資料。

錯誤通知送到開發者與 bot 的私人聊天室裡專用的 topic。以後讓後端送其他種類的通知時，每一種也要用不同的 topic，開發者才能分開查看。

> 設計理由：Healthchecks.io 的通知（見 [backup.md](backup.md) 的「沒有新的備份時通知開發者」）由 Healthchecks.io 的 bot 送到另一個聊天室，不送到這裡的 topic，因為要送到這裡，就得把後端這個 bot 的 token 交給 Healthchecks.io。

通知的內容有 logger 的名稱、log 的訊息、exception 的類別與程式碼的位置。開發者可以依出錯的情況，從不同的內容看出是哪裡出錯：

- Cron job 執行失敗、執行太久或被略過時，看 logger 的名稱，因為 scheduler 替每個 cron job 用不同的 logger。
- Command 或 API 自己記 ERROR 時，看訊息與程式碼的位置。
- View 沒有處理 exception 時，看訊息，因為訊息會寫出是哪個 API。
- 後端的 middleware 檢查 access token 時出錯，例如連不上資料庫，就看程式碼的位置。這時 Django 還沒有解析網址，所以訊息不會寫出是哪個 API，網址的部分只顯示 `/?`。

變數的值、exception 的說明文字與網址裡的值都可能有使用者的資料，所以通知不包含這些內容，訊息裡的變數只顯示 `%s` 或 `%d`。開發者要看完整的內容時，再到 EC2 上查 log。

通知送不出去時，例如連不上 Telegram，或 Telegram 回錯誤，handler 只記一筆 WARNING，不會重試，等同一種錯誤下次發生時再送通知。

以下情況後端送不出通知：

- EC2 故障，或 `scheduler` 的 container 停止：超過 9 小時沒有新的備份時，Healthchecks.io 會通知開發者（見 [backup.md](backup.md)）。
- `api-server` 或 `reverse-proxy` 的 container 停止：沒有任何程式會通知開發者。

部署時，開發者可能會收到連不上資料庫或 Redis 的通知，這不表示新版本有問題。用 Docker Compose v5.5.0 實測，資料庫與 Redis 的 container 會比 `api-server` 與 `scheduler` 的 container 早停止。在後兩個 container 也停止之前，API 與 cron job 會連不上資料庫或 Redis，就可能記 ERROR。

### 同一種錯誤一直發生

Logger 的名稱、log 的訊息、exception 的類別與程式碼的位置都相同時，handler 就當成同一種錯誤，不管變數的值是什麼，也不管發生在哪個 API。例如 Redis 故障時，很多 API 會在同一個位置丟出同一種 exception，handler 不會替每個 API 各送一則通知。

每個 process 對同一種錯誤一小時最多送一次通知，下一次的通知會寫出中間又發生了幾次。因為每個 process 各自計算，開發者看通知時要注意以下情況：

- Gunicorn 的每個 worker 是不同的 process，所以有幾個 worker，開發者一小時就可能收到幾則相同的通知。
- 大部分的 cron job 不到一小時就執行完，process 也跟著結束，所以同一種錯誤在 cron job 執行期間不管發生幾次，開發者都只會收到一則通知，通知也不會寫出發生了幾次。例如收到續訂處理失敗的通知時，要查 log 才知道有幾位使用者的續訂處理失敗。

> 設計理由：每個 process 各自計算，不把發生次數存在 Redis 裡一起計算，因為 Redis 故障時也要送得出通知。

### 不送通知的 ERROR

- `django.security` 的 log。Request 的 `Host` header 不對時，Django 就會記這種 log，而任何人都能送出這種 request。
- View 自己回應 5xx 時，Django 記的 log。如果是因為有 exception 沒有處理，Django 才回 500，這筆 log 仍然會送通知。
- Gunicorn 的 worker 被結束時自己記的 log。Worker 太久沒有回應時，master 會結束它，再啟動新的 worker。Master 會為這件事送一則通知，所以 worker 不用再送。如果 worker 也送，API 一直卡住時，每個新的 worker 都會送一則，因為每個 worker 都是新的 process，不受一小時最多一次的限制。
