---
id: "0027"
title: realtime-quotes-every-30-seconds
status: draft
specs: [market-data, architecture]
depends_on: []
---

# 0027 行情約每 30 秒更新一次

## 目標

交易時段內，後端一輪接一輪地抓證交所的即時行情，每檔股票與大盤指數約每 30 秒更新一次，讓 Standard 方案「行情約每 30 秒更新」的說法成立；抓即時行情的程序因為部署或錯誤中斷時，一分鐘內自己恢復。

## 範圍

- 後端抓即時行情的 management command 改成照 MKT-R1 一輪接一輪地抓，啟動後一直執行到 14:00 才結束。
- Scheduler 照 architecture.md 的「Scheduler 執行的 Cron Job」，在交易時段每分鐘檢查這個 command 有沒有在執行，沒有就啟動；scheduler 停止時結束這個 command。

### 刻意不做的事

- 前端重新抓行情的間隔不變，仍照 MKT-R11 與 MKT-R12。Taigu 開著的時候方案改變、前端不改用新間隔的問題，留在 roadmap 的「行情與重大消息修正」。
- 不加大每個 request 帶的股票檔數，原因見「做法要點」的實測結果。

## 決策

### 兌現「約每 30 秒」還是改寫說法

- 選項：
  1. 讓後端真的約每 30 秒更新一次行情。
  2. 把 product.md、歡迎頁、升級提示、方案頁與停止自動續訂的確認視窗改寫成「約每分鐘」。
- 取捨：選項 1 每分鐘送給證交所的 request 從約 17 個變成約 35 個，瞬間的速度跟現在一樣，但證交所對長時間持續送 request 有沒有限制沒有實測（見「做法要點」）。選項 2 沒有這個風險，但 Standard 方案的好處變少，也要改 product.md 的方案說明。
- 結論：選項 1，使用者決定。

### 怎麼加快

- 選項：
  1. 每 30 秒執行一次現在的 cron job。
  2. 加大每個 request 帶的股票檔數，讓一輪的 request 變少。
  3. 只抓有使用者持有或關注的股票。
  4. 不等下一分鐘，一輪抓完就接著抓下一輪。
- 取捨：
  1. 一輪已經要約 28 秒，加上啟動 Django 與等回應的時間常常超過 30 秒，APScheduler 會略過下一次，實際上仍接近每分鐘更新一次。
  2. 實測一個 request 最多只能帶約 160 檔，現在已經帶 145 檔，省不到一個 request。
  3. 搜尋結果與個股詳情頁顯示任何一檔股票的價格，沒有人持有或關注的股票，價格會停住不動。
- 結論：選項 4。

### 怎麼讓抓即時行情的 command 持續執行

- 選項：
  1. 放在自己的 container 裡，靠 Docker 的 restart policy 維持執行。
  2. Scheduler 每分鐘直接執行這個 command，靠 APScheduler 的 `max_instances` 略過還在執行的那一次。
  3. Scheduler 每分鐘檢查這個 command 有沒有在執行，沒有就啟動。
- 取捨：
  1. 要多改 compose 檔、部署流程檢查的「api-server 與 scheduler 都正常執行」與服務圖，而且這個 command 還要自己判斷交易時段。
  2. APScheduler 每略過一次就記一筆 warning，一天約 300 筆，會蓋掉真正的警告。
- 結論：選項 3。

## 做法要點

- 風險：每 1.7 秒送一個 request，連續送將近 5 小時，證交所會不會因此封鎖，沒有實測，這是這個 plan 最大的風險。現在每分鐘的前 28 秒也是用這個速度送，但後 32 秒沒有送。所以 PR 離開 draft 之前，實作要在 dev 讓新的 scheduler 跑完一個完整的交易時段（09:00 到 14:00），確認下面三件事：
  - 證交所沒有回錯誤，也沒有封鎖。
  - 每輪實際花的秒數約 30 秒。
  - 每檔股票的行情確實照這個間隔更新。
- 規劃時在 dev 實測的證交所即時行情（`mis.twse.com.tw` 的 `getStockInfo.jsp`，2026-12-17 收盤後）：
  - 一個 request 帶 145、150、160 檔時，每一檔都有資料；帶 180 到 270 檔時，HTTP 狀態是 200，但 `rtcode` 是 `9999`、`rtmessage` 是「參數不足」，沒有任何資料；帶 285 檔、編碼後網址 4,114 個字元時，HTTP 狀態是 414。
  - 照現在每批 145 檔、每個 request 間隔 1.7 秒，抓完一輪 2,432 檔共 17 個 request，兩次都花約 28 秒，幾乎都花在 request 之間的等待。
  - 實作照 `references/spec-conventions.md` 把這些行為記在每批檔數與 request 間隔這兩個常數旁邊。
- 同一批的上一個 request 還沒有回應時，後端不送這一批的下一個 request。這樣比較舊的回應就不會晚到、蓋掉比較新的行情，同時進行的 request 也不會超過一輪的批數。
- Scheduler 停止時（例如部署時 Docker 送出 SIGTERM），要讓這個 command 結束，不要留下沒有人管的 process。
- 沒有資料 migration，前端與後端的部署順序也不受影響。合併之後自動部署會重新啟動 scheduler，盤中部署的話，一分鐘內就恢復抓即時行情。
