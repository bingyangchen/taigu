---
id: "0029"
title: limit-single-source-load
status: draft
specs:
  - docs/specs/architecture.md
  - docs/specs/capabilities/billing.md
  - docs/specs/capabilities/handling-fees.md
  - docs/specs/capabilities/issue-reports.md
  - docs/specs/capabilities/records.md
  - docs/specs/capabilities/stock-details.md
  - docs/specs/capabilities/trade-plans.md
depends_on: []
---

# 0029 避免單一使用者或來源拖慢整個服務

## 目標

一位使用者存了很多資料，或某個來源一直送 request 時，其他使用者用起來不會變慢。後端讀取使用者的資料時，用到的記憶體不再隨筆數增加；每位使用者新增資料的速度、每段文字的長度，以及每個來源 IP 送 request 的速度也都有上限。正常使用 Taigu 時不會碰到這些上限，Standard 方案也維持不限筆數。

## 範圍

- 交易紀錄、現金股利紀錄、買賣計畫與手續費折讓的列表 endpoint 改成邊讀邊回傳（見 architecture.md 的「回傳使用者全部資料的 Endpoint」）。回應的 JSON 格式不變，前端不用改。
- 移除列表 endpoint 上前端沒有用到的過濾參數：現金股利紀錄的 `deal_times` 與 `sids`，以及買賣計畫的 `sids`。
- 前端同步交易紀錄時，如果落後超過 5,000 筆變動，後端改成回傳全部的交易紀錄。
- 後端限制新增與編輯資料的速度（REC-R30），以及送出問題回報的速度（ISSUE-R8）。
- 後端限制要求訂閱的速度（BILL-R18），因為每次要求訂閱都會新增一筆付款紀錄。
- 手續費折讓的備註最多 100 個字（FEE-R8），個股筆記最多 5,000 個字（STOCK-R14），前端與後端都檢查。
- 這三種文字的字數，前端與後端都照 architecture.md 的「使用者能存多少資料」計算，所以問題回報的編輯器也要改用這個算法，並在超過上限時寫出原因（ISSUE-R2）。
- `stock-memo/company-info` 一次最多查 10 檔股票，超過時後端回 400。
- Reverse-proxy（nginx）依來源 IP 限制 API request 的速度，上限如下表。開始排隊之後，nginx 照「長時間平均」的速度把 request 依序轉給後端；超過「短時間內最多」時，nginx 直接回 429。

  <!-- prettier-ignore -->
  | 限制的 request | 長時間平均 | 短時間內最多 | 從第幾次開始排隊 |
  | --- | --- | --- | --- |
  | 所有 API request | 每秒 20 次 | 約 200 次 | 約第 100 次 |
  | 用 Google 帳號登入、換發 access token | 每秒 1 次 | 約 30 次 | 約第 10 次 |

- Nginx 把 request body 的上限從預設的 1 MB 降到 64 KB。
- Dev 的 nginx 也套用這兩種限制，但只限制 `/api`，因為 Vite 的 dev server 開一次頁面就會送出大量 request。

- 後端因為 rate limit 回 429 時，`message` 從英文改成「操作太頻繁，請稍後再試。」，nginx 也用同一句。
- 更新隱私權政策（條文見「做法要點」）。

### 刻意不做的事

- 不處理大量不同 IP 同時送 request 的攻擊，這種攻擊只能靠 Cloudflare 擋。
- 不限制 `market/current-stock-info` 與 `market/company-names` 一次能查幾檔股票。前端會一次查詢使用者的所有持股與自選股，而且每檔股票只回傳幾個欄位。
- Google 沒有回應時登入會佔住 worker、Redis 不能用時 API 回 500，以及 container 沒有記憶體上限，這幾件事都留在 roadmap 的「調整後端的 Process 與連線設定」。

## 決策

### 讀取使用者的全部資料

- 選項：
  1. 分頁。
  2. 維持一次回傳全部，但後端邊讀邊回傳。
- 取捨：
  - 前端要有全部的紀錄才能計算持股、績效與淨手續費，所以分頁之後，前端仍然要把每一頁都讀完。
  - 前端與後端不會同時上線，所以改成分頁時，後端還要保留一次回傳全部的舊格式，原本的問題也就還在。
  - 在隔離環境實測，邊讀邊回傳 30 萬筆交易紀錄只多用約 5 MB 記憶體，花的時間也比現在少。現在的做法則是筆數越多，用的記憶體越多。
- 結論：維持一次回傳全部，改成邊讀邊回傳。

### 限制使用者能存多少資料

- 選項：
  1. 限制每位使用者的總筆數。
  2. 限制新增的速度。
- 取捨：
  - 方案頁、歡迎頁與升級提示視窗都寫著 Standard 方案不限筆數，手續費折讓也不受額度限制（FEE-R13）。設了總筆數上限，就要改掉這些說法。
  - 邊讀邊回傳之後，讀取大量資料不會再用掉大量記憶體，所以只需要防止有人在短時間內大量寫入。
- 結論：限制新增的速度，數字見 REC-R30。

### 依來源 IP 限制 Request

- 選項：
  1. 用 Cloudflare 的 rate limiting rule。
  2. 用 nginx 的 `limit_req`。
  3. 在後端用 IP 當 `rate_limit` 的 key。
- 取捨：
  - Cloudflare 的 Free 方案只能設一條規則，計算週期固定是 10 秒，而且只能用網址路徑判斷要套用在哪些 request 上。各個 data center 也各自計算次數。
  - 在後端限制的話，每個被擋下的 request 還是會用掉一個 worker 和一次 Redis 查詢。
  - 在隔離環境用 60 條連線不停地送未登入的 request，沒有限制時，其他人的 request 有 95% 在 59 ms 內完成；加上 nginx 的限制之後是 10 ms，跟沒有人送大量 request 時差不多。
- 結論：用 nginx。

### 哪些連線送來的 `CF-Connecting-IP` 可以信任

- 選項：
  1. 在 nginx 的設定裡列出 Cloudflare 公布的 IP 範圍。
  2. 信任所有連線。
- 取捨：
  - Security group 已經只讓 Cloudflare 的 IP 範圍連進來，在 nginx 再列一次，就多一個要跟著更新的地方。
  - Cloudflare 新增 IP 範圍，而 nginx 沒有跟著更新時，從新範圍連進來的使用者會被當成同一個來源，所有人的 request 加在一起計算，很容易收到 429。
- 結論：信任所有連線，並在 nginx 的設定檔用註解寫出理由。

## 做法要點

- 這個 plan 沒有 migration。
- 前端與後端哪一個先上線都可以：
  - 前端先上線時，前端擋下超過上限的文字，後端照舊接受。
  - 後端先上線時，舊版前端會用 toast 顯示後端回的中文錯誤訊息，輸入的內容也會保留。
- Merge 之前，先在 prod 查詢現有的手續費折讓的 `memo` 與個股筆記的 `note` 有沒有超過新的上限。如果有，既有的內容仍然讀得到，但使用者下次編輯時要先縮短才能儲存，所以要先告訴開發者，由開發者決定怎麼處理。
- `rate_limit` 的 key 包含函式名稱，所以把每日的限制加在只處理新增或編輯的函式上（例如 `_create`），就會跟現有的每秒限制分開計算，也不會算進讀取列表的次數。
- 後端要先讀出最新的 `revision`，再開始讀交易紀錄。這樣即使兩者之間有其他裝置寫入，前端下次同步時也會再拿到那次變動。
- 判斷前端落後幾筆變動時，用最新的 `revision` 減掉前端送來的 `since_revision` 就好，因為 `revision` 是連續的，不用先讀出 `DataChangeLog`。
- 在隔離環境實測，如果後端回傳到一半時資料庫連線中斷，送出 request 的程式會收到不完整的回應，而且知道這個 request 失敗了。
- Nginx 要維持預設的 `proxy_buffering on`，先把後端的回應收下來，再慢慢傳給使用者，這樣網路慢的使用者才不會一直佔住 worker。
- 下面的 nginx 設定在隔離環境用 nginx 1.30.7 測過，可以直接當作起點：

  ```nginx
  map $binary_remote_addr $client_network {
      default $binary_remote_addr;
      "~(?s)^(?<network_prefix>.{8}).{8}$" $network_prefix;
  }
  limit_req_zone $client_network zone=api:10m rate=20r/s;
  limit_req_zone $client_network zone=session:10m rate=1r/s;

  # In the server block
  set_real_ip_from 0.0.0.0/0;
  set_real_ip_from ::/0;
  real_ip_header CF-Connecting-IP;
  client_max_body_size 64k;
  limit_req_status 429;
  limit_req zone=api burst=200 delay=100;
  error_page 413 @content_too_large;
  error_page 429 @too_many_requests;
  ```

  - `map` 把同一個 IPv6 /64 網段當成同一個來源，因為電信業者通常會把整個 /64 分給同一戶。`(?s)` 不能拿掉，否則位址裡剛好有換行字元（0x0a）的 byte 時，regex 就比對不到。
  - 登入與換發 access token 的 `location` 要同時寫 `limit_req zone=api burst=200 delay=100` 與 `limit_req zone=session burst=30 delay=10`，因為 `location` 裡只要寫了 `limit_req`，就不會繼承 `server` 的 `limit_req`。
  - `@content_too_large` 與 `@too_many_requests` 回傳的 JSON 分別是 `{"message": "內容太長，無法儲存。"}` 與 `{"message": "操作太頻繁，請稍後再試。"}`。
  - 這兩種回應的 CORS header 要加上 `always`，否則 nginx 不會加在 4xx 的回應上。
  - Dev 的 request 沒有 `CF-Connecting-IP`，這時 nginx 用連線本身的 IP。
- 綠界的付款通知也算在「所有 API request」的限制裡，不另外排除，因為綠界不會在短時間內送出這麼多通知。
- 隱私權政策要補上 IP 位址，因為 nginx 會用 IP 計算次數，現有的連線紀錄也已經有使用者的 IP。新的條文如下，並更新「最後更新日期」：
  - 「個人資料之蒐集」的清單加上：「您連線到本網站時使用的 IP 位址。」
  - 「個人資料之使用」的清單加上：「限制同一個來源在短時間內送出的大量連線，以維護本網站的安全與穩定。」
  - 「個人資料之保存期間」加上一段：「本網站的主機會在連線紀錄中暫時保存 IP 位址，較舊的紀錄會被新的紀錄取代。」
