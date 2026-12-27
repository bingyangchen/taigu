# Data Model

## 存使用者資料的 Table

參照 `User` 的 table 都設 `on_delete=CASCADE`，所以刪除帳號時，使用者的資料跟著刪除。新增存使用者資料的 table 也要這樣設。

## 金額欄位

金額欄位有 `TradeRecord` 的 `handling_fee`、`CashDividendRecord` 的 `cash_dividend`、`HandlingFeeDiscountRecord` 的 `amount` 與 `SubscriptionPayment` 的 `amount`，都存新台幣的整數元。`TradeRecord` 的 `handling_fee` 是券商手續費與證交稅的合計（REC-R3），沒有分開記錄證交稅的欄位。

## 交易紀錄與現金股利紀錄

- `TradeRecord` 與 `CashDividendRecord` 的 `deal_time` 是日期，沒有時間：交易紀錄存的是交易日期，現金股利紀錄存的是入帳日期。
- `TradeRecord` 沒有記錄買賣方向的欄位，`deal_quantity` 以股為單位，買進時是正數，賣出時是負數，前端依正負號判斷買賣。

## 證券

- 證券代號在 API 與前端叫做 `sid`，在 `security` table 裡是主鍵 `id`，在參照 `security` 的 table 裡是 `security_id`，型別都是字串，例如 `"2330"`、`"0050"`。用證券代號當主鍵的前提是一個代號不會先後代表兩檔不同的證券：《中華民國證券市場編碼原則》規定市場別或產業類別變更時代號不變，但沒有禁止把下市證券的代號編給其他股票，如果之後出現這種情況，要改用跟代號無關的主鍵。
- `Security` 只由 `update_securities` 這個 cron job 建立（MKT-R10），沒有程式會刪除 `Security`；`is_delisted` 由這個 cron job 依 MKT-R25 寫入。`update_securities` 更新證券名稱時，在同一個 transaction 裡替這檔證券的每一筆交易紀錄，向紀錄的擁有者記一筆 `operation` 是 `upsert` 的 `DataChangeLog`，讓前端下一次同步時重新下載這些紀錄，因為前端存在 IndexedDB 的交易紀錄帶著證券的名稱（MKT-R10）。
- `security_type` 是 `null` 時代表證券類型未分類（MKT-R23）。

  > 設計理由：後端只記下每檔股票的證券類型這個事實，不替每一檔股票記下稅率，因為證交稅率是法律依證券類型規定的，修法時也是整類一起改，而且停徵與減半都有起訖日期，修法後同一檔股票不同日期的交易可能適用不同稅率；每檔記一個稅率表達不出日期，修法時還要改上千筆資料。完整討論見 [0015](../../plans/archive/0015-securities-tax-rates.md)。

- `Security` 的 `quote_date`、`quantity`、`price` 與 `fluct_price` 存這檔證券最近一個交易日的行情，盤中抓即時行情的 cron job（MKT-R1）更新這幾個欄位，`price` 是 MKT-R2 決定的目前價格，收盤後就是收盤價。證券還沒有行情時，這幾個欄位都是 `null`，API 回傳價格、漲跌與成交量時把 `null` 當成 0，行情日期則回傳 `null`；前端照 FAV-R10 把 0 元當成還沒有價格。

## 盤中走勢

`StockPricePerMinute` 與 `MarketIndexPerMinute` 存盤中的走勢，保留期間見 MKT-R7。`number` 欄位是這一列資料在盤中的時間：`MarketIndexPerMinute` 是從 09:00 起算的分鐘數，`StockPricePerMinute` 則是 5 分鐘一格，值是 0、5、10 到 270。

## 交易紀錄的變動

`DataChangeLog` 目前只記交易紀錄的變動，前端怎麼用它同步見 frontend-data.md 的「交易紀錄的同步」。這個 table 另有以下規則：

- `revision` 在同一位使用者的同一種資料裡從 1 開始遞增。
- 使用者刪除交易紀錄時，後端也記一筆 `operation` 是 `delete` 的紀錄；證券改名時，後端也替這檔證券的交易紀錄記 `upsert`（見「證券」）。
- 每天的 cron job（`cleanup_data_change_logs`）刪掉超過 90 天的紀錄，但保留每位使用者最新的一筆。
- 前端同步交易紀錄時，用 `since_revision` 送出最後同步到的那一筆變動的 `revision`。如果那一筆變動還在 `DataChangeLog` 裡，而且前端沒有落後太多筆，後端就只回傳之後的變動，否則回傳全部的交易紀錄。限制落後的筆數，是因為後端要把這些變動都載入記憶體，才能算出前端缺了哪些交易紀錄。

## 使用紀錄

使用紀錄（USAGE-R1）存在 `daily_activity` table。`platform` 欄位是 `null` 的使用紀錄，都是 2026-10-25（含）以前記下的：當時還有使用者開著不會帶 `platform` 參數的舊版前端，後端仍會記下舊版前端送來的使用紀錄。所以在 2026-10-25（含）以前，同一位使用者同一天可能同時有 `platform` 有值與 `platform` 是 `null` 的紀錄。

## 後台的統計

後端在每次讀取後台的統計時，依 ADMIN-R5 從 `daily_activity`、`User`、`BillingProfile`、`standard_whitelist` 與付款的 table 計算，不存每天的彙總數字。

各訂閱狀態的人數（ADMIN-R10）讀的是 `BillingProfile` 記下的 `subscription_status` 與 `cancel_at_period_end`；沒有 `BillingProfile` 的使用者，就是 ADMIN-R10 所說還沒記下訂閱狀態的使用者。
