注意：這份檔案的指令會刪除開發環境資料庫裡登入帳號的紀錄，所以要用只拿來測試的 Google 帳號登入，不要用存有真實資料的帳號。

每一節開始前，先執行 `make start`，再用 Google 帳號登入 `https://local.taigu.tw`。開發環境的 `security` table 裡要有 2330 台積電。

前端依可用畫面的大小切換版面，不看 user agent，可用畫面改變時版面立刻跟著換，不用重新整理。「1280 × 800 的可用畫面」是用電腦上的 Chrome，不開 device toolbar，把視窗調整到可用畫面是 1280 × 800，可以在 Console 執行 `[innerWidth, innerHeight]` 確認；其他大小是在 Chrome DevTools 開啟 device toolbar（Toggle device toolbar），在 Dimensions 選「Responsive」並輸入那個大小。

下面的指令在 repo 的根目錄執行，執行前把指令裡的 `<你的 email>` 換成登入用的 Google 帳號 email，執行完再重新整理瀏覽器裡的 Taigu。這個指令會一併刪除這個帳號的修改紀錄（`DataChangeLog`），所以另一個登入同一個帳號的瀏覽器可能留著舊的 cache，看到已經刪掉的紀錄；遇到時在那個瀏覽器的 Chrome DevTools 的 Application 分頁按「Clear site data」，再重新登入。

「建立 40 筆紀錄」的指令會先刪除這個帳號所有的交易紀錄與現金股利紀錄，再建立 40 筆 2330 台積電的現金股利紀錄，入帳日期從 2024-01-01 到 2024-02-09 每天一筆：

```sh
docker compose -f compose.dev.yaml exec api-server python manage.py shell -c "import datetime; from main.account.models import User; from main.trade_record.models import TradeRecord; from main.cash_dividend.models import CashDividendRecord; from main.core.models import DataChangeLog; u = User.objects.get(email='<你的 email>'); TradeRecord.objects.filter(owner=u).delete(); CashDividendRecord.objects.filter(owner=u).delete(); DataChangeLog.objects.filter(user=u).delete(); [CashDividendRecord.objects.create(owner=u, security_id='2330', deal_time=datetime.date(2024, 1, 1) + datetime.timedelta(days=i), cash_dividend=100 + i) for i in range(40)]"
```

REC-R16.1 到 REC-R16.3 的步驟要數列表的列數時，都在 Chrome DevTools 的 Console 執行 `document.querySelectorAll('[class*="record_row"]').length`。

## REC-R11.1 在窄版點歷史紀錄頁的一列

點列之後換到編輯頁，由 unit test 驗證；點證券代號與公司名稱以外的地方時，實際點到的是列而不是連到個股詳情頁的連結，要在真實瀏覽器確認，因為 jsdom 沒有版面，unit test 只能直接點列。

1. 確認帳號有一筆 2330 台積電的交易紀錄，沒有的話先新增一筆。
2. 用 device toolbar 把可用畫面設成 390 × 844。
3. 開啟 `https://local.taigu.tw/records`。
4. 點這一列「台積電」同一行右邊的空白。
5. 按瀏覽器的上一頁。
6. 點這一列的買賣別標籤。

預期：第 4 步與第 6 步之後，畫面都換到網址是 `/records/trade/<這筆紀錄的 id>/edit` 的編輯頁。

## REC-R11.2 在寬版點歷史紀錄頁的一列

點列之後開啟編輯器視窗，由 unit test 驗證；點證券代號與公司名稱以外的地方時，實際點到的是列而不是連到個股詳情頁的連結，要在真實瀏覽器確認，因為 jsdom 沒有版面，unit test 只能直接點列。

1. 確認帳號有一筆 2330 台積電的交易紀錄，沒有的話先新增一筆。
2. 以 1280 × 800 的可用畫面開啟 `https://local.taigu.tw/records`。
3. 點這一列「台積電」右邊的空白。

預期：歷史紀錄頁上方出現標題是「編輯交易紀錄」的編輯器視窗，網址的路徑仍是 `/records`。

## REC-R11.3 點證券代號或公司名稱

點連結之後換到個股詳情頁、沒有開啟編輯器，由 unit test 驗證；連結實際蓋在列上、點得到，要在真實瀏覽器確認，因為 jsdom 沒有版面，unit test 只能直接點連結。

1. 確認帳號有一筆 2330 台積電的交易紀錄，沒有的話先新增一筆。
2. 以 1280 × 800 的可用畫面開啟 `https://local.taigu.tw/records`。
3. 點這一列的「台積電」。
4. 按瀏覽器的上一頁。
5. 用 device toolbar 把可用畫面設成 390 × 844。
6. 點這一列的「台積電」。

預期：第 3 步與第 6 步之後，畫面都換到網址是 `/market/2330` 的個股詳情頁，前端沒有開啟編輯器。

## REC-R16.1 紀錄超過 15 筆

一開始列出 15 筆、列表底部進入畫面後載入其餘紀錄，以及載入後的日期標頭，由 unit test 驗證；在 1280 × 800 的可用畫面捲動列表時，列表底部真的會進入畫面而觸發載入，要在真實瀏覽器裡確認，因為 jsdom 沒有版面，unit test 只能直接觸發列表底部的偵測。

1. 執行「建立 40 筆紀錄」的指令。
2. 以 1280 × 800 的可用畫面開啟 `https://local.taigu.tw/records`。
3. 一直往下捲動列表，直到不再出現新的列。
4. 在 Console 數列表的列數。

預期：第 4 步印出 40。

## REC-R16.2 在平板直立的寬度捲到底

在 768 × 1024 的可用畫面一開始列出 15 筆、列表底部進入畫面後載入其餘紀錄，以及載入後的日期標頭，由 unit test 驗證；這個大小捲動的容器跟 1280 × 800 時不同，捲動這個容器時列表底部真的會進入畫面而觸發載入，要在真實瀏覽器裡確認，因為 jsdom 沒有版面，unit test 只能直接觸發列表底部的偵測。

1. 執行「建立 40 筆紀錄」的指令。
2. 用 device toolbar 把可用畫面設成 768 × 1024，開啟 `https://local.taigu.tw/records`。
3. 一直往下捲動列表，直到不再出現新的列。
4. 在 Console 數列表的列數。

預期：第 4 步印出 40。

## REC-R16.3 手機橫放時捲到底

在 844 × 390 的可用畫面一開始列出 15 筆、列表底部進入畫面後載入其餘紀錄，以及載入後的日期標頭，由 unit test 驗證；可用寬度至少 780px，但可用高度小於 480px 而算窄版時，捲動的容器跟其他情況不同，捲動這個容器時列表底部真的會進入畫面而觸發載入，要在真實瀏覽器裡確認，因為 jsdom 沒有版面，unit test 只能直接觸發列表底部的偵測。

1. 執行「建立 40 筆紀錄」的指令。
2. 用 device toolbar 把可用畫面設成 844 × 390，開啟 `https://local.taigu.tw/records`。
3. 一直往下捲動列表，直到不再出現新的列。
4. 在 Console 數列表的列數。

預期：第 4 步印出 40。
