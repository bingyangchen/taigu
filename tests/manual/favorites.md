執行 `make start`，在電腦上的 Chrome 用 Google 帳號登入 `https://local.taigu.tw`。下面的段落可能要新增一筆交易紀錄，所以用只拿來測試的 Google 帳號登入。沒有特別寫的段落都以寬版操作，也就是不開 DevTools 的 device toolbar，可用畫面是 1280 × 800，可以在 Console 執行 `[innerWidth, innerHeight]` 確認大小。

## FAV-R14.1 寬版的視窗夠寬

自動化 test 已驗證市場頁的內容寬度到 36rem 時用表格列出持股，但 1280 × 800 的視窗在展開的側邊欄旁實際留給內容多少寬度要看真實的版面，jsdom 沒有版面，所以要在真實瀏覽器確認。

1. 確認帳號至少有一檔持股；如果沒有，到 `https://local.taigu.tw/records/trade/new` 新增一筆 2330 的買進交易紀錄。
2. 以寬版開啟 `https://local.taigu.tw/market`。
3. 如果第 1 步新增了交易紀錄，檢查完後刪掉那筆交易紀錄。

預期：「持股」分頁以表格列出持股，搜尋框旁沒有排序選單。

## FAV-R14.2 寬版的視窗不夠寬

自動化 test 已驗證內容寬度不到 36rem 時市場頁用兩行清單並顯示排序選單，但 640 × 800 的視窗實際留給內容多少寬度要看真實的版面，jsdom 沒有版面，所以要在真實瀏覽器確認。

1. 確認帳號至少有一檔持股；如果沒有，照 FAV-R14.1 的第 1 步新增。
2. 在 Chrome DevTools 開啟 device toolbar，在 Dimensions 選「Responsive」並輸入 640 × 800。
3. 開啟 `https://local.taigu.tw/market`。
4. 如果第 1 步新增了交易紀錄，檢查完後刪掉那筆交易紀錄。

預期：左側的側邊欄只有圖示，「持股」分頁以兩行清單列出持股，搜尋框旁有排序選單。

## FAV-R14.3 使用者放大了文字

自動化 test 已驗證根元素的字型大小是 24px 時，表格需要的內容寬度跟著變成 864px，但瀏覽器的字型大小設定實際怎麼改變側邊欄與內容的寬度要看真實的版面，jsdom 沒有版面，所以要在真實瀏覽器確認。

1. 確認帳號至少有一檔持股；如果沒有，照 FAV-R14.1 的第 1 步新增。
2. 在 Chrome 的 `chrome://settings/fonts` 把「字型大小」設成 24。
3. 在 Chrome DevTools 開啟 device toolbar，在 Dimensions 選「Responsive」並輸入 1000 × 800。
4. 開啟 `https://local.taigu.tw/market`。
5. 如果左側的側邊欄只有圖示，點選側邊欄的展開按鈕。
6. 把「字型大小」改回 16。
7. 如果第 1 步新增了交易紀錄，刪掉那筆交易紀錄。

預期：第 5 步之後，「持股」分頁以兩行清單列出持股，搜尋框旁有排序選單；第 6 步之後，「持股」分頁以表格列出持股。
