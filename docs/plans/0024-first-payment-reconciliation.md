---
id: "0024"
title: first-payment-reconciliation
status: draft
specs:
  - billing.md
  - admin.md
  - architecture.md
depends_on: []
---

# 0024 讓後端一定知道第一次付款的結果

## 目標

使用者在綠界付了第一次款之後，不論綠界的付款結果通知比瀏覽器早到、晚到還是沒送到，後端都會記下這筆付款：瀏覽器從綠界回到方案頁時，後端先處理瀏覽器帶回來的付款結果，所以方案頁直接顯示自動續訂中，使用者不會以為沒付成功而再付一次；後端沒收到任何付款結果時，每天的到期處理會向綠界查詢並記下這筆付款，使用者不會付了錢卻沒有 Standard 方案。每一種來源的付款結果都要通過同樣的驗證，使用者不能靠偽造、竄改或重送付款結果取得 Standard 方案。

## 範圍

- 後端處理綠界把瀏覽器導回 Taigu 時送到 `OrderResultURL` 的付款結果，跟 `ReturnURL` 的通知用同一段程式驗證並記下（BILL-R14、BILL-R15、BILL-R16），處理完才把瀏覽器導回方案頁。
- 後端新增呼叫綠界 `QueryTradeInfo/V5` 的程式，每天的到期處理照 BILL-R29 查詢還沒有結果的付款。
- `SubscriptionPayment.paid_at` 改存綠界記錄的付款時間（BILL-R14），後台的每月付款跟著改變歸月的方式（ADMIN-R11）。
- 驗證付款結果時，另外擋下模擬付款，以及付款時間不合理的付款結果（BILL-R16）。
- 前端在使用者從綠界回到方案頁、訂閱已經是自動續訂中時，顯示付款成功的提示（BILL-R19）。
- 在 `tests/integration/` 補上 `QueryTradeInfo/V5` 的 test，驗證綠界 stage 環境對已經開啟付款頁、沒有付款的結帳回 `TradeStatus` `0`，回應的檢查碼也驗證得過。

### 刻意不做的事

- 使用者再點「前往綠界付款」時，後端不先向綠界查詢前一筆付款，理由見「決策」的「後端從哪些來源得知第一次付款的結果」。
- 不處理 roadmap「訂閱流程少見情況的修正」裡的其他項目，例如付了被取代的舊結帳、已停止自動續訂時付款。後端照 BILL-R29 查到付款成功時，訂閱處於這些狀態的話，照現行的 BILL-R14 與 BILL-R27 處理。

## 決策

### 後端從哪些來源得知第一次付款的結果

- 選項：
  - 只用 `ReturnURL` 的通知（現狀）。
  - 再加上 `OrderResultURL` 的付款結果。
  - 再加上每天的到期處理向綠界查詢。
  - 再加上使用者每次前往綠界付款之前，後端先查詢這位使用者還沒有結果的付款。
  - 方案頁在使用者回來之後定時重新取得方案資料，等後端收到通知。
- 取捨：
  - 綠界文件寫明 `ReturnURL` 與 `OrderResultURL` 沒有固定的先後順序（[綠界文件 2878](https://developers.ecpay.com.tw/2878/)），所以只用 `ReturnURL` 的話，每一次付款都可能遇到瀏覽器先回到方案頁、方案頁還顯示「方案選擇」的情況。
  - `OrderResultURL` 只在使用者的瀏覽器真的被導回 Taigu 時才送到，使用者在付款完成前關掉分頁、或網路中斷時就不會送到，所以還需要每天查詢，後端才一定會知道這筆付款。
  - 付款前查詢只在 `ReturnURL` 的第一次通知與當天四次重送、`OrderResultURL` 都沒送到，而且使用者在下一次每天的到期處理之前又付了一次款時才有用；就算發生，下一次的查詢也會照 BILL-R27 終止多出來的定期扣款，由開發者手動退款。付款前查詢也讓每一次點「前往綠界付款」都多一次綠界的 request，綠界的 `QueryTradeInfo` 呼叫太快時會回 403、30 分鐘內不能再呼叫（[綠界文件 2890](https://developers.ecpay.com.tw/2890/)），使用者連續點的話，會讓所有人的查詢一起失敗。
  - 方案頁定時重新取得方案資料，要等後端收到 `ReturnURL` 的通知才有用，後端已經先處理 `OrderResultURL` 時就用不到，而且 `ReturnURL` 一直沒送到時，方案頁等多久都不會更新。
- 結論：用 `ReturnURL`、`OrderResultURL` 與每天的查詢三種來源，三種來源都交給同一段程式驗證與記下付款結果。

### 方案頁怎麼知道付款結果

- 選項：
  - 後端處理 `OrderResultURL` 之後，把處理結果（付款成功、付款失敗、還不確定）寫進導回方案頁的網址。
  - 前端依後端回傳的訂閱狀態決定顯示什麼。
- 取捨：網址上的參數任何人都能自己改，例如把付款失敗的連結改成付款成功再傳給別人，方案頁就會顯示跟後端不一致的結果。依訂閱狀態決定時，付款失敗與還不確定都顯示同一段提示，不過兩種情況下「方案選擇」都還在，使用者要做的事一樣：沒付成功的話再付一次。
- 結論：前端依後端回傳的訂閱狀態決定，導回方案頁的網址維持現在的 `?checkout=ecpay`。

### 每天查詢哪些付款

- 選項：
  - 查詢所有還沒付款成功的付款。
  - 只查詢建立 7 天內、每位使用者最近 3 筆還沒付款成功的付款。
- 取捨：
  - 綠界的 `ReturnURL` 只在當天重送（[綠界文件 2878](https://developers.ecpay.com.tw/2878/)），所以只查 1 天的話，後端停機超過 1 天時就會漏掉；7 天讓開發者有一週修復停機，之後仍查得到。查詢的範圍不限天數的話，使用者開啟付款頁卻沒有付款的付款，綠界一直回 `TradeStatus` `0`，後端每天都要再查一次，查詢的次數會隨使用過付款頁的人數一直增加。
  - 後端對建立付款的 request 只限制每位使用者每秒 0.5 次，所以一位使用者一天可以建立上萬筆付款；全部都查的話，這位使用者能讓每天的查詢觸發綠界的 403，讓其他使用者的付款也查不到。每位使用者限制 3 筆，涵蓋使用者在兩個分頁各開一個付款頁、再重新付一次的情況，查詢的次數也只跟使用者人數有關。
- 結論：只查詢建立 7 天內、每位使用者最近 3 筆還沒付款成功的付款。

### 本期從哪個時間起算

- 選項：
  - 後端收到付款結果的時間（現狀）。
  - 綠界記錄的付款時間（`PaymentDate`）。
- 取捨：照 BILL-R29 補查到的付款，後端收到付款結果的時間可能比實際付款晚好幾天，本期的結束時間就會比綠界的扣款日晚好幾天，後端照 BILL-R22 判定的時候，這一期早就扣款了。綠界記錄的付款時間通過檢查碼的驗證，使用者改不了，而且在 stage 環境實測，`OrderResultURL` 帶的 `PaymentDate`、`QueryTradeInfo` 回的 `PaymentDate` 與 `QueryCreditCardPeriodInfo` 回的第一次授權的 `process_date` 相同。
- 結論：用綠界記錄的付款時間，三種來源都一樣。

### 模擬付款不算付款成功

- 選項：
  - 模擬付款（`SimulatePaid` 是 `1`）算付款成功。
  - 模擬付款不算付款成功。
- 取捨：綠界的模擬付款是特店在綠界的特店後台按下的，正式環境裡只有開發者按得到，不是使用者能利用的漏洞；不過綠界文件要求模擬付款不要出貨（[綠界文件 2878](https://developers.ecpay.com.tw/2878/)），開發者在正式環境誤按時，使用者沒有付錢卻會拿到 Standard 方案。在 stage 環境用綠界公布的測試卡付款時，`SimulatePaid` 是 `0`，所以擋下模擬付款不影響在 stage 環境測試付款。`QueryTradeInfo/V5` 的回應沒有 `SimulatePaid`，後端查詢時分不出模擬付款，所以這條規則只擋得下 `ReturnURL` 與 `OrderResultURL` 送來的模擬付款。
- 結論：`ReturnURL` 與 `OrderResultURL` 送來的模擬付款不算付款成功。

### 查詢付款用 `QueryTradeInfo/V5`

- 選項：
  - `QueryTradeInfo/V5`。
  - BILL-R22 已經在用的 `QueryCreditCardPeriodInfo`。
- 取捨：在 stage 環境實測，`QueryTradeInfo/V5` 的回應帶檢查碼，用 Taigu 的 HashKey 與 HashIV 驗證得過，後端可以確認回應真的來自綠界；`QueryCreditCardPeriodInfo` 的回應是沒有檢查碼的 JSON。`QueryCreditCardPeriodInfo` 對開啟付款頁卻沒有付款的結帳回 `RtnCode` `10200047`，跟從沒送到綠界的結帳一樣，`QueryTradeInfo/V5` 則回 `TradeStatus` `0`。
- 結論：用 `QueryTradeInfo/V5`，並驗證回應的檢查碼。

## 做法要點

### 防止使用者鑽付款流程的漏洞

這個 plan 讓後端多了兩個得知付款成功的來源，其中 `OrderResultURL` 是任何人都能送 request 的公開 endpoint，下面列出每一種可能的攻擊與後端怎麼擋下。實作與 review 時，每一項都要有對應的 test：

- 自己組一份付款成功的結果送到 `OrderResultURL`：後端先用只有後端與綠界知道的 HashKey 與 HashIV 驗證檢查碼，驗證失敗就不處理（BILL-R16.7）。在 stage 環境實測，把 `OrderResultURL` 收到的付款結果的金額改掉之後，檢查碼就驗證不過。
- 拿真的付款結果重送：付款結果裡的 `MerchantTradeNo` 決定這是哪一筆付款，後端不看送出 request 的瀏覽器登入的是誰，所以把別人的付款結果送到自己的瀏覽器，也只會記下那個人的付款。已經付款成功的付款，後端再收到付款結果時不做任何事（BILL-R14.6）；綠界交易編號已經用在另一筆付款的話，不算付款成功（BILL-R16.4）。重送付款失敗的結果只會讓還沒完成的付款記成失敗，這筆付款之後收到付款成功的結果時，仍然照 BILL-R14 記成付款成功，每天的查詢也照樣查詢（BILL-R29 查詢的是「還沒付款成功」的付款，包括記成失敗的）。
- 從其他網站讓使用者的瀏覽器送 request 到 `OrderResultURL`：這個 endpoint 要接受綠界網站送來的 POST，所以不能檢查 CSRF token；後端處理時只依通過檢查碼的內容，不用 cookie 裡的登入身分，所以這種 request 能做到的事跟上一項相同。
- 金額或特店不對的付款結果：三種來源都檢查綠界特店編號與金額（BILL-R16.2、BILL-R16.3）。
- 模擬付款：見「決策」的「模擬付款不算付款成功」（BILL-R16.5）。
- 付款時間被當成本期的起點：後端只用通過檢查碼的付款時間，並擋下比這筆付款建立的時間早、或比後端處理的時間晚超過 5 分鐘的付款時間（BILL-R16.6），避免時區解析錯誤這類問題讓本期變長。付款時間要當成台灣時間解析，綠界回傳的格式是 `yyyy/MM/dd HH:mm:ss`，沒有時區。
- 查詢的回應被竄改：後端用 HTTPS 呼叫綠界，並驗證回應的檢查碼，驗證不過時當成查詢失敗（BILL-R16.8）；回應的 `MerchantTradeNo` 也要跟查詢的那筆付款相同。
- 讓每天的查詢觸發綠界的 403：見「決策」的「每天查詢哪些付款」。每天的到期處理先照 BILL-R22 處理等待期內的訂閱，再查詢還沒付款成功的付款，所以就算查詢觸發了 403，也不影響 BILL-R22 的查詢；查詢時收到 403 就停止這一次剩下的查詢，留到隔天。
- `OrderResultURL` 導到哪裡：後端一律導回固定的方案頁網址，不依 request 的內容決定，所以不能被拿來導到其他網站。
- `ReturnURL` 與 `OrderResultURL` 同時送到：`_record_payment_paid` 已經先鎖住 `BillingProfile` 與這筆付款，再檢查付款是否已經付款成功，所以同一筆付款只會記一次，也只會照 BILL-R27 終止一次定期扣款。

### 在綠界 stage 環境實測過的行為

用綠界公開的測試特店（`3002607`）與測試卡，建立一筆月繳的定期定額付款並付款成功：

- 綠界把瀏覽器導回 `OrderResultURL` 時 POST 的欄位，跟 `ReturnURL` 的付款結果通知相同：`MerchantID`、`MerchantTradeNo`、`RtnCode`、`RtnMsg`、`TradeNo`、`TradeAmt`、`PaymentDate`、`PaymentType`、`PaymentTypeChargeFee`、`TradeDate`、`SimulatePaid`、`StoreID`、`CustomField1` 到 `CustomField4` 與 `CheckMacValue`，檢查碼用現有的 `verify_check_mac_value` 驗證得過。
- `QueryTradeInfo/V5` 查得到定期定額的第一次授權，付款成功時回 `TradeStatus` `1`，`TradeAmt`、`TradeNo` 與 `PaymentDate` 跟 `OrderResultURL` 帶的相同。
- 已經開啟付款頁、沒有付款的結帳，`QueryTradeInfo/V5` 回 `TradeStatus` `0`，而且已經有 `TradeNo`，所以後端判斷付款成功時只能看 `TradeStatus`，不能看有沒有 `TradeNo`。從沒送到綠界的結帳回 `TradeStatus` `10200047`。

實測時用的是本機的 dev 環境，`ReturnURL` 送不到本機，所以方案頁在付款之後仍顯示試用中與「方案選擇」，這就是這個 plan 要修的情況。

### 其他

- `ReturnURL` 已經使用 `_validate_paid_payment_callback` 的驗證。實作時把三種來源的付款結果先轉成同一種格式，再交給同一段驗證與記下付款結果的程式，不要替每種來源各寫一份。
- 後台的每月付款（ADMIN-R11）依 `paid_at` 歸月，所以第一次付款改依綠界記錄的付款時間歸月，定期扣款成功仍依後端收到通知的時間。
