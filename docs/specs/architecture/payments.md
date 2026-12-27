# 付款與額度

## 額度檢查

後端新增受額度限制的資料之前（見 BILL-R8），先用 `api-server/main/billing/services/entitlements.py` 檢查使用者的方案還有沒有額度，額度不足時回 402 與 `QUOTA_EXCEEDED`，前端收到這個回應時顯示 `PlanUpsellModal`（見 BILL-R9）。

## 付款結果的來源

綠界（ECPay）用 server 對 server 的通知，把第一次付款的結果送到 `ReturnURL`，把之後每期扣款的結果送到 `PeriodReturnURL`，後端回 `1|OK` 表示收到。後端對 `ReturnURL` 回 `0|ERROR` 時，綠界會在 5 到 15 分鐘後再送一次，當天共送 4 次（[綠界文件 2878](https://developers.ecpay.com.tw/2878/)）；`PeriodReturnURL` 每期只送一次通知（[綠界文件 5631](https://developers.ecpay.com.tw/5631/)），文件沒有寫到重送。

後端從三個地方得知第一次付款的結果（BILL-R14）：`ReturnURL` 的通知、綠界把瀏覽器導到 `OrderResultURL` 時 POST 的付款結果，以及每天的到期處理用 `QueryTradeInfo/V5` 查詢的結果（BILL-R29）。三個地方的程式先把付款結果轉成同一種格式，再交給 `api-server/main/billing/services/subscription.py` 裡同一段驗證（BILL-R16）與記下付款結果的程式，所以新增或修改驗證規則時，三個來源一起生效。

## 付款紀錄

後端用 `SubscriptionPayment` 記下每一筆付款與每期扣款，`BillingProfile.initial_payment` 指向讓訂閱變成自動續訂中的那筆付款：

- 這筆付款的 `provider_subscription_id` 存綠界的 `MerchantTradeNo`，後端用它找出訂閱自己的定期扣款（見 BILL-R27）。
- 這筆付款的 `paid_at` 存綠界記錄的付款時間，是 BILL-R14 推算每期結束時間的起點。
- 訂閱變成自動續訂中時，後端會同時設定 `initial_payment`。如果自動續訂中的訂閱沒有 `initial_payment`，就是資料有問題，後端也不知道要向綠界查詢或終止哪一份定期扣款。這時使用者停止自動續訂會得到錯誤，每天的到期處理則略過這份訂閱，只記下錯誤。

## 白名單

白名單存在 `standard_whitelist` table，一位使用者一列，另外記錄加入的原因（`note`）與加入的時間。

> 設計理由：白名單不存成 `BillingProfile` 的欄位，因為後端有些地方會讀出整筆 `BillingProfile` 再整筆存回去，白名單存在同一列的話，開發者修改白名單時，修改可能被同時進行的這些處理蓋掉。分開存的代價是每次判定方案都要多查一次 `standard_whitelist`，不過這次查詢只是用 user id 透過 index 找出一筆資料。完整討論見 [0002](../../plans/archive/0002-standard-whitelist.md)。

開發者用 management command `standard_whitelist` 維護白名單。

> 設計理由：白名單不用 Django admin 或 Taigu 裡的管理頁面維護，因為後端沒有啟用 Django admin，`User` 也沒有 `is_staff` 欄位，要另外做 staff 的權限與登入方式；也不寫在設定檔或環境變數裡，因為那樣每次修改白名單都要重新部署，或改 prod 的 `.env` 再重新啟動後端。完整討論見 [0002](../../plans/archive/0002-standard-whitelist.md)。
