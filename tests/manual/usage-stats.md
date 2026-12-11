注意：這份檔案的指令會刪除開發環境資料庫裡登入帳號的使用紀錄，所以要用只拿來測試的 Google 帳號登入，不要用存有真實資料的帳號。

執行 `make start`，用 Chrome 開啟 `https://local.taigu.tw`，再用 Google 帳號登入。下面的指令要把 `<Email>` 換成登入用的 Google 帳號的 Email。

要查看後端記下的使用紀錄時，在 repo 的根目錄執行下面的指令。指令會在 `usage:` 那一行依日期列出這個帳號的每一筆使用紀錄，每一筆是日期與平台，`web` 是網頁，`pwa` 是 PWA：

```sh
docker compose -f compose.dev.yaml exec api-server python manage.py shell -c "from main.usage.models import DailyActivity; print('usage:', [(str(d), p) for d, p in DailyActivity.objects.filter(user__email='<Email>').order_by('date', 'platform').values_list('date', 'platform')])"
```

要讓後端把今天當成這個帳號還沒使用過的一天時，執行下面的指令刪除這個帳號今天的使用紀錄。USAGE-R1.12 用這個指令模擬換日，因為換日要等到半夜；換日之後記下的是哪一天由 unit test 驗證：

```sh
docker compose -f compose.dev.yaml exec api-server python manage.py shell -c "from django.utils import timezone; from main.usage.models import DailyActivity; print('deleted:', DailyActivity.objects.filter(user__email='<Email>', date=timezone.localdate()).delete()[0])"
```

步驟裡的下面這些說法代表固定的操作：

- 「只留一個空白分頁」：關閉 Taigu 的分頁與 PWA 的視窗，在 Chrome 只留一個開啟 `about:blank` 的分頁。這樣切到終端機執行指令、再切回 Chrome 時，畫面上沒有 Taigu 的頁面，所以前端不會因為使用者切回來而通知後端記下使用紀錄。
- 「用 PWA 開啟 Taigu」：如果 Taigu 還沒安裝成 PWA，先在 Chrome 開啟 `https://local.taigu.tw`，再從 Chrome 選單的「投放、儲存及分享」選擇安裝的選項，把 Taigu 安裝成 PWA；接著從 macOS 的 Dock 或「應用程式」資料夾開啟安裝成 PWA 的 Taigu。

## USAGE-R1.2 以 PWA 開啟 Taigu

`[USAGE-R1.2]` 的 test 讓 `(display-mode: standalone)` 這個 media query 成立，確認前端送出的平台是 `pwa`。從主畫面開啟的 Taigu 是不是真的符合這個 media query，取決於瀏覽器與 manifest，只能在安裝好的 PWA 確認。本機的開發環境沒辦法從手機開啟，所以用桌面 Chrome 安裝的 PWA 檢查。

1. 只留一個空白分頁。
2. 執行刪除今天的使用紀錄的指令。
3. 用 PWA 開啟 Taigu。
4. 確認 PWA 的視窗顯示儀表板。
5. 執行查看使用紀錄的指令。

預期：步驟 5 的 `usage:` 那一行有今天的日期與 `pwa` 一筆，沒有今天的日期與 `web`。

## USAGE-R1.12 隔天從其他 app 切回 PWA

`[USAGE-R1.12]` 的 test 自己送出 `visibilitychange` 事件，確認前端收到事件後送出平台是 `pwa` 的使用紀錄。使用者從其他 app 切回 PWA 時瀏覽器會不會送出這個事件，只能在安裝好的 PWA 確認。本機的開發環境沒辦法從手機開啟，所以用桌面 Chrome 安裝的 PWA 檢查，把 PWA 的視窗縮到最小再切回來。

1. 只留一個空白分頁。
2. 用 PWA 開啟 Taigu。
3. 確認 PWA 的視窗顯示儀表板。
4. 在 PWA 的視窗按 Cmd+M，把視窗縮到最小。
5. 執行刪除今天的使用紀錄的指令。
6. 執行查看使用紀錄的指令，確認 `usage:` 那一行沒有今天的日期。
7. 點 Dock 上 Taigu 的圖示，讓 PWA 的視窗回到畫面上。
8. 執行查看使用紀錄的指令。

預期：步驟 8 的 `usage:` 那一行有今天的日期與 `pwa` 一筆。
