注意：這份檔案的指令會把開發環境資料庫裡登入的帳號設成 superuser，並新增與刪除 email 結尾是 `@taigu-check.test` 的測試帳號，所以要用只拿來測試的 Google 帳號登入。

這份檔案的檢查看的是 CSS 決定的樣子：顏色、哪些文字被藏起來、內容顯示幾行。Vitest 不套用 CSS，jsdom 也沒有版面，所以自動化 test 只確認畫面上的文字、狀態與操作的結果。

執行 `make start`，用 Chrome 開啟 `https://local.taigu.tw`，再用 Google 帳號登入，並開啟 Chrome DevTools。下面的指令要把 `<Email>` 換成登入用的 Google 帳號的 Email。

把登入的帳號設成 superuser：

```sh
docker compose -f compose.dev.yaml exec api-server python manage.py superuser add <Email>
```

建立測試用的問題回報。指令先刪除之前建立的測試帳號，再建立 4 則內容不同的未處理問題回報（`u2`、`u3`、`u5`、`u6`，`u6` 最新）：

```sh
docker compose -f compose.dev.yaml exec -T api-server python manage.py shell <<'EOF'
from main.account.models import User
from main.issue_report.models import IssueReport
User.objects.filter(email__endswith="@taigu-check.test").delete()
bodies = {2: "\n".join(f"第 {i} 行：匯出的 CSV 用 Excel 開會變成亂碼" for i in range(1, 11)), 3: "很長" * 300, 5: "一\n二\n三\n四", 6: "一\n二\n三\n四\n五"}
for i, body in bodies.items():
    user = User.objects.create_user(oauth_org="google", oauth_id=f"check-u{i}", email=f"u{i}@taigu-check.test", username=f"u{i}")
    IssueReport.objects.create(user=user, body=body, platform="pwa", user_agent="Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X)")
print("unhandled:", IssueReport.objects.filter(handled_at__isnull=True).count())
EOF
```

刪除測試帳號與它們的問題回報：

```sh
docker compose -f compose.dev.yaml exec api-server python manage.py shell -c "from main.account.models import User; print('deleted:', User.objects.filter(email__endswith='@taigu-check.test').delete()[0])"
```

步驟裡的下面這些說法代表固定的操作：

- 「改寫 `<網址>` 的回應」：在 DevTools 的 Network 面板開啟頁面，對網址是 `<網址>` 的 request 按右鍵，選「Override content」（第一次使用時，依畫面選一個本機的資料夾存放改寫的內容，並允許 DevTools 存取），把 Sources 面板開啟的回應內容整個換成步驟給的 JSON，按 Cmd+S 儲存，再重新整理頁面。檢查完之後，在 Sources 面板的 Overrides 分頁取消勾選「Enable Local Overrides」。
- 「在桌面瀏覽器上」：關閉 DevTools 的裝置模擬（Toggle device toolbar），Chrome 的視窗寬度至少 1024px。
- 「在手機上」：開啟 DevTools 的裝置模擬，選一款手機機型（例如 iPhone 14 Pro），再重新整理頁面。

## ADMIN-R4.4 收合側邊欄

自動化 test 確認收合後每一頁的名稱改用 tooltip 顯示，「問題回報」仍帶著未處理的則數；名稱有沒有被藏起來、則數在圖示的哪個位置由 CSS 決定。

1. 把登入的帳號設成 superuser，建立測試用的問題回報。
2. 在桌面瀏覽器上開啟 `https://local.taigu.tw/admin/issue-reports`，如果側邊欄是收合的，先點側邊欄頂端的按鈕展開。
3. 點側邊欄頂端的收合按鈕。

預期：側邊欄只剩圖示，「問題回報」圖示的右上角顯示未處理的則數。

## ADMIN-R4.6 收合之後把視窗拉窄

自動化 test 確認視窗窄的時候上方導覽的三個連結不再用 tooltip 顯示名稱、拉寬之後側邊欄仍是收合的；名稱有沒有真的顯示在上方導覽由 CSS 決定。

1. 把登入的帳號設成 superuser。
2. 在桌面瀏覽器上開啟 `https://local.taigu.tw/admin/usage`，把側邊欄收合。
3. 把 Chrome 的視窗拉窄到導覽移到畫面上方（寬度小於 780px）。

預期：上方的導覽列出「使用情況」「訂閱」「問題回報」三頁的名稱。

## ADMIN-R6.3 跟 7 天前相比減少

人數與「▼ −3 人」的寫法由自動化 test 確認，這裡只檢查顏色。

1. 把登入的帳號設成 superuser。
2. 開啟 `https://local.taigu.tw/admin/usage`，改寫 `https://local.taigu.tw/api/admin/usage` 的回應：

   ```json
   {"recording_started_on": "2026-11-01", "days": [], "retention": [], "summary": {"yesterday": "2026-12-09", "compared_with": "2026-12-02", "dau": {"value": 2, "change": -3}, "wau": {"value": 9, "change": 3}, "mau": {"value": 20, "change": 0}, "registered": {"value": 412, "change": 15}}}
   ```

預期：每日活躍人數底下的「▼ −3 人」是綠色。

## ADMIN-R6.11 跟 7 天前相比增加

人數與「▲ +3 人」的寫法由自動化 test 確認，這裡只檢查顏色。

1. 把登入的帳號設成 superuser。
2. 開啟 `https://local.taigu.tw/admin/usage`，改寫 `https://local.taigu.tw/api/admin/usage` 的回應：

   ```json
   {"recording_started_on": "2026-11-01", "days": [], "retention": [], "summary": {"yesterday": "2026-12-09", "compared_with": "2026-12-02", "dau": {"value": 5, "change": 3}, "wau": {"value": 9, "change": 0}, "mau": {"value": 20, "change": 0}, "registered": {"value": 412, "change": 15}}}
   ```

預期：每日活躍人數底下的「▲ +3 人」是紅色。

## ADMIN-R12.8 展開與收合

自動化 test 確認內容超過 4 行時，展開後顯示全文與 User-Agent、收合後藏起 User-Agent；內容是否超過 4 行，以及收合時只顯示前 4 行，依瀏覽器的排版與 CSS 決定。

1. 把登入的帳號設成 superuser，建立測試用的問題回報。
2. 在桌面瀏覽器上開啟 `https://local.taigu.tw/admin/issue-reports`，找到 `u2@taigu-check.test` 那則問題回報。
3. 點「展開全文與 User-Agent」，再點「收合」。

預期：步驟 2 只顯示「第 1 行」到「第 4 行」；步驟 3 展開之後顯示「第 1 行」到「第 10 行」，收合之後恢復成前 4 行。

## ADMIN-R12.9 沒有換行的長內容

是否超過 4 行依瀏覽器的排版判斷，沒有自動化 test。

1. 把登入的帳號設成 superuser，建立測試用的問題回報。
2. 在手機上開啟 `https://local.taigu.tw/admin/issue-reports`，找到 `u3@taigu-check.test` 那則問題回報。

預期：內容只顯示 4 行，下面有「展開全文與 User-Agent」。

## ADMIN-R12.10 剛好 4 行的內容

是否超過 4 行依瀏覽器的排版判斷，沒有自動化 test。

1. 把登入的帳號設成 superuser，建立測試用的問題回報。
2. 開啟 `https://local.taigu.tw/admin/issue-reports`，找到 `u5@taigu-check.test` 那則問題回報。

預期：顯示完整的「一」到「四」4 行，下面是「顯示 User-Agent」。

## ADMIN-R12.12 剛好 5 行的內容

是否超過 4 行依瀏覽器的排版判斷，沒有自動化 test。

1. 把登入的帳號設成 superuser，建立測試用的問題回報。
2. 開啟 `https://local.taigu.tw/admin/issue-reports`，找到 `u6@taigu-check.test` 那則問題回報。

預期：只顯示「一」到「四」4 行，下面是「展開全文與 User-Agent」。
