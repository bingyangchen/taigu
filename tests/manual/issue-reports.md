執行 `make start`，用 Chrome 開啟 `https://local.taigu.tw`，再用 Google 帳號登入。

要查看後端儲存的問題回報時，在 repo 的根目錄執行下面的指令。指令會在 `latest:` 那一行印出最新一則問題回報的內容、平台與 User-Agent：

```sh
docker compose -f compose.dev.yaml exec api-server python manage.py shell -c "from main.issue_report.models import IssueReport; r = IssueReport.objects.order_by('-id').first(); r and print('latest:', repr(r.body), r.platform, repr(r.user_agent))"
```

## ISSUE-R3.1 送出一則問題回報

畫面、前端送出的內容與平台由前端的自動化 test 驗證，後端儲存的內容、使用者、時間、平台與 User-Agent 由 unit test 驗證。這兩種 test 都沒有經過 Nginx，所以這裡只檢查瀏覽器在 request 裡帶的 User-Agent 經過 Nginx 之後，後端讀到的仍是同一個值。

1. 在 Chrome 開啟 `https://local.taigu.tw/settings`。
2. 點選「問題回報」。
3. 在文字框輸入「點擊 Google 登入後畫面一直轉圈。」。
4. 點選視窗裡的送出按鈕。
5. 開啟 Chrome DevTools 的 Console，執行 `navigator.userAgent`。
6. 執行查看問題回報的指令。

預期：步驟 6 的 `latest:` 那一行的內容是 `'點擊 Google 登入後畫面一直轉圈。'`，平台是 `web`，User-Agent 跟步驟 5 印出的相同。
