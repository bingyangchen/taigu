這份檔案的檢查要從手機的主畫面開啟安裝好的 Taigu PWA，用開發環境的測試帳號登入。下面的指令會刪除測試帳號（`test@local.taigu.tw`）的使用紀錄。開始之前照下面的做法準備：

1. 執行 `make start`，等所有 container 都啟動。
2. 用下面其中一種方式，在手機或 iOS 模擬器的瀏覽器開啟開發環境：
   - 照 `README.md` 的「Open the Development Server to Other Devices」執行 `make tunnel`，在 Android 手機或 iPhone 開啟它印出的網址。
   - 照 `tests/manual/app-install.md` 開頭「用手機」的做法設定手機，開啟 `https://local.taigu.tw`。
   - 照 `tests/manual/app-install.md` 開頭「用 iOS 模擬器」的做法設定模擬器，在 iPhone 17 的 Safari 開啟 `https://local.taigu.tw`。
3. 如果主畫面還沒有 Taigu 的圖示，把 Taigu 加到主畫面：iPhone 與 iOS 模擬器在 Safari 依序點網址列旁的「⋯」、「分享」、分享選單最下面一排的「更多」與「加入主畫面」，確認「打開為網頁 App」已開啟，再點「加入」；Android 手機在 Chrome 從右上角的選單把 Taigu 安裝到主畫面。
4. 點主畫面上 Taigu 的圖示開啟 PWA。如果畫面是歡迎頁，點頁首的「登入」，再點「以測試帳號登入」。

要查看後端記下的使用紀錄時，在 repo 的根目錄執行下面的指令。指令會在 `usage:` 那一行依日期列出測試帳號的每一筆使用紀錄，每一筆是日期與平台，`web` 是網頁，`pwa` 是 PWA：

```sh
docker compose -f compose.dev.yaml exec api-server python manage.py shell -c "from main.usage.models import DailyActivity; print('usage:', [(str(d), p) for d, p in DailyActivity.objects.filter(user__email='test@local.taigu.tw').order_by('date', 'platform').values_list('date', 'platform')])"
```

要讓後端把今天當成測試帳號還沒使用過的一天時，執行下面的指令刪除測試帳號今天的使用紀錄。USAGE-R1.12 用這個指令模擬換日，因為換日要等到半夜；換日之後記下的是哪一天由 unit test 驗證：

```sh
docker compose -f compose.dev.yaml exec api-server python manage.py shell -c "from django.utils import timezone; from main.usage.models import DailyActivity; print('deleted:', DailyActivity.objects.filter(user__email='test@local.taigu.tw', date=timezone.localdate()).delete()[0])"
```

步驟裡的「關閉所有 Taigu 的畫面」代表在手機的 app switcher 把 Taigu 的 PWA 滑掉，並關閉手機與電腦的瀏覽器裡所有 Taigu 的分頁。這樣在電腦執行指令時，沒有開著的 Taigu 畫面會因為使用者切回來而通知後端記下使用紀錄。

## USAGE-R1.2 以 PWA 開啟 Taigu

`[USAGE-R1.2]` 的 test 讓 `(display-mode: standalone)` 這個 media query 成立，確認前端送出的平台是 `pwa`。從主畫面開啟的 Taigu 是不是真的符合這個 media query，取決於瀏覽器與 manifest，只能在安裝好的 PWA 確認。

1. 關閉所有 Taigu 的畫面。
2. 執行刪除今天的使用紀錄的指令。
3. 從主畫面開啟 Taigu 的 PWA。
4. 確認 PWA 顯示儀表板。
5. 執行查看使用紀錄的指令。

預期：步驟 5 的 `usage:` 那一行有今天的日期與 `pwa` 一筆，沒有今天的日期與 `web`。

## USAGE-R1.12 隔天從其他 app 切回 PWA

`[USAGE-R1.12]` 的 test 自己送出 `visibilitychange` 事件，確認前端收到事件後送出平台是 `pwa` 的使用紀錄。使用者從其他 app 切回 PWA 時瀏覽器會不會送出這個事件，只能在安裝好的 PWA 確認。

1. 關閉所有 Taigu 的畫面。
2. 從主畫面開啟 Taigu 的 PWA。
3. 確認 PWA 顯示儀表板。
4. 回到手機的主畫面，開啟「設定」app。
5. 執行刪除今天的使用紀錄的指令。
6. 執行查看使用紀錄的指令，確認 `usage:` 那一行沒有今天的日期。
7. 從「設定」app 切回 Taigu 的 PWA。
8. 執行查看使用紀錄的指令。

預期：步驟 8 的 `usage:` 那一行有今天的日期與 `pwa` 一筆。
