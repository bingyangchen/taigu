---
id: "0027"
title: realtime-quotes-every-30-seconds
status: draft
specs: [market-data, architecture]
depends_on: []
---

# 0027 行情約每 30 秒更新一次

## 目標

交易時段內，後端一輪接一輪地抓證交所的即時行情，每檔股票與大盤指數約每 30 秒更新一次，讓 Standard 方案「行情約每 30 秒更新」的說法成立；抓即時行情的 command 因為部署或錯誤中斷時，scheduler 會在一分鐘內重新啟動它。

## 範圍

- 後端抓即時行情的 management command 改成照 MKT-R1 一輪接一輪地抓，啟動後一直執行到 14:00 才結束。
- Scheduler 照 [architecture.md](../specs/architecture.md) 的「Scheduler 執行的 Cron Job」，在交易時段每分鐘檢查這個 command 有沒有在執行，沒有就啟動；scheduler 停止時結束這個 command。
- 替 MKT-R12.9 補上前端的測試。前端的行為不用改：規劃時用 Vitest 實測，Standard 方案的使用者直接開啟市場頁或個股詳情頁時，前端都每 30 秒重新抓一次價格，因為要登入才能使用的頁面，都要等前端取得帳號資料才畫出來（ACCT-R18）。

### 刻意不做的事

- 前端重新抓行情的間隔不變，仍照 MKT-R11 與 MKT-R12。Taigu 開著的時候方案改變、前端不改用新間隔的問題，留在 [roadmap](roadmap.md) 的「行情與重大消息修正」。

## 決策

### 兌現「約每 30 秒」還是改寫說法

- 選項：
  1. 讓後端真的約每 30 秒更新一次行情。
  2. 把 [product.md](../specs/product.md)、歡迎頁、升級提示、方案頁與停止自動續訂的確認視窗改寫成「約每分鐘」。
- 取捨：
  1. 每分鐘送給證交所的 request 從約 17 個變成約 35 個，相鄰兩個 request 仍間隔 1.7 秒，但證交所對長時間持續送 request 有沒有限制沒有實測（見「做法要點」）。
  2. 沒有這個風險，但 Standard 方案的好處變少。
- 結論：選項 1，專案負責人決定。

### 怎麼加快

- 選項：
  1. 每 30 秒執行一次現在的 cron job。
  2. 加大每個 request 帶的股票檔數，讓一輪的 request 變少。
  3. 只抓有使用者持有或關注的股票。
  4. 不等下一分鐘，一輪抓完就接著抓下一輪。
- 取捨：
  1. 實測一輪已經要約 28 秒，加上啟動 Django 與等最後一個回應的時間就可能超過 30 秒，這時 APScheduler 會略過下一次執行，實際上仍接近每分鐘更新一次。
  2. 實測一個 request 最多只能帶約 160 檔，現在已經帶 145 檔，省不到一個 request。
  3. 搜尋結果與個股詳情頁顯示任何一檔股票的價格，沒有人持有或關注的股票，價格會停住不動。
- 結論：選項 4。

### 怎麼讓抓即時行情的 Command 持續執行

- 選項：
  1. 放在自己的 container 裡，靠 Docker 的 restart policy 維持執行。
  2. Scheduler 每分鐘直接執行這個 command，靠 APScheduler 的 `max_instances` 略過還在執行的那一次。
  3. Scheduler 每分鐘檢查這個 command 有沒有在執行，沒有就啟動。
- 取捨：
  1. 要多改 compose 檔、部署流程檢查的「api-server 與 scheduler 都正常執行」與服務圖，而且這個 command 還要自己判斷交易時段。
  2. APScheduler 每略過一次就記一筆 warning，一天約 300 筆，會蓋掉真正需要處理的 warning。
- 結論：選項 3。

## 做法要點

- 風險：後端每 1.7 秒送一個 request、連續送將近 5 小時，證交所會不會因此封鎖後端的 request，沒有實測，這是這個 plan 最大的風險。現在的 cron job 每分鐘的前 28 秒也用這個速度送 request，但後 32 秒沒有送。所以 PR 離開 draft 之前，實作的人要在 dev 讓新的 scheduler 跑完一個完整的交易時段（09:00 到 14:00），確認下面三件事：
  - 證交所沒有回錯誤，也沒有封鎖後端的 request。
  - 每輪實際花的秒數約 30 秒。
  - 每檔股票的行情確實約每 30 秒更新一次。
- 規劃時在 dev 實測證交所的即時行情（`getStockInfo.jsp`，2026-12-17 收盤後），一個 request 帶的檔數不同時，證交所回應如下：
  - 帶 145、150、160 檔時，每一檔都有資料。
  - 帶 180 到 270 檔時，HTTP status code 是 200，但 `rtcode` 是 `9999`、`rtmessage` 是「參數不足」，沒有任何資料。
  - 帶 285 檔、編碼後的網址有 4,114 個字元時，HTTP status code 是 414。
- 規劃時在 dev 照現在每批 145 檔、每個 request 間隔 1.7 秒抓完一輪 2,432 檔共 17 個 request，實測兩輪都花約 28 秒，幾乎都花在 request 之間的等待。
- 實作的人照 [spec-conventions.md](../../.agents/skills/sdd/references/spec-conventions.md) 把上面兩項實測結果寫成註解，放在每批檔數與 request 間隔這兩個常數旁邊。
- Scheduler 收到 SIGTERM 而停止時（例如部署時），要讓這個 command 的 process 一起結束。
- 沒有資料 migration，前端與後端的部署順序也不受影響。合併之後，GitHub Actions 的自動部署會重新啟動 scheduler。
