---
id: "0029"
title: limit-single-source-load
status: done
specs:
  - docs/specs/architecture.md
  - docs/specs/capabilities/account.md
  - docs/specs/capabilities/admin.md
  - docs/specs/capabilities/billing.md
  - docs/specs/capabilities/handling-fees.md
  - docs/specs/capabilities/issue-reports.md
  - docs/specs/capabilities/records.md
  - docs/specs/capabilities/stock-details.md
  - docs/specs/capabilities/trade-plans.md
  - docs/specs/capabilities/usage-stats.md
depends_on: []
---

# 0029 避免單一使用者或來源拖慢整個服務

## 目標

一位使用者存了很多資料，或某個來源一直送 request 時，其他使用者用起來不會變慢。後端讀取使用者的資料時，用到的記憶體不再隨筆數增加；每位使用者新增資料的速度、每段文字的長度，以及每個來源 IP 送 request 的速度也都有上限。正常使用 Taigu 時不會碰到這些上限，Standard 方案也維持不限筆數。另外，持續使用 Taigu 的使用者不會再每 30 天被登出一次。

## 範圍

- 交易紀錄、現金股利紀錄、買賣計畫與手續費折讓的列表 endpoint 改成邊讀邊回傳（見 architecture.md 的「回傳大量資料的 Endpoint」）。回應的 JSON 格式不變，前端不用改。
- 移除列表 endpoint 上前端沒有用到的過濾參數：現金股利紀錄的 `deal_times` 與 `sids`，以及買賣計畫的 `sids`。
- 前端同步交易紀錄時，如果落後超過 1,000 筆變動，後端改成回傳全部的交易紀錄。前端還沒有同步過任何變動時也一樣，否則在 REC-R19.2 的情況下，前端會漏掉較早的交易紀錄。
- 後端限制新增與編輯資料的速度（REC-R30），以及送出問題回報的速度（ISSUE-R8）。
- 後端限制要求訂閱的速度（BILL-R18），因為每次要求訂閱都會新增一筆付款紀錄。
- 手續費折讓的備註最多 100 個字（FEE-R8），個股筆記最多 4,096 個字（STOCK-R14），前端與後端都檢查。現在只有前端會去掉這兩種文字前後的空白，所以後端也要改成先去掉空白，再檢查字數，最後才儲存。
- 手續費折讓的備註、個股筆記與問題回報的內容，在資料庫的欄位也加上同樣的字數上限。問題回報的內容原本就最多 5,000 個字，這個上限不變。
- 使用者輸入的文字的字數，前端與後端都照 architecture.md 的「使用者能存多少資料」計算。問題回報的編輯器現在用的是另一種算法，所以要改過來，並在超過上限時寫出原因（ISSUE-R2）。
- 「頭像位置」最多 2,048 個字（ACCT-R9），跟資料庫 `avatar_url` 欄位的長度一樣。現在使用者輸入更長的網址時，後端會回 500。前端與後端也都改成先去掉網址前後的空白，再檢查字數。
- 頭像位置的網址去掉前後的空白之後，就照使用者輸入的樣子檢查與儲存。現在前端會先把網址裡的中文轉成 `%E6%88%91` 這類編碼再儲存，字數因此變多；如果繼續這樣做，加上字數上限之後，使用者輸入的網址就算沒有超過 2,048 個字，也可能被擋下。
- 在頭像與名字頁（ACCT-R9），欄位不符合限制的提示不再用 toast，改成顯示在那個欄位下方，因為 toast 過幾秒就會消失，之後使用者就看不出是哪個欄位有問題。
- 頭像位置格式錯誤的提示，從「無效的頭像 URL，請檢查格式是否正確」改成「頭像位置需為 http:// 或 https:// 開頭的網址。」，因為原本的提示沒有寫出要怎麼修正。
- `stock-memo/company-info` 一次最多查 10 檔股票，超過時後端回 400。
- Reverse-proxy（nginx）依來源 IP 限制 API request 的速度，上限如下表。開始排隊之後，nginx 照「長時間平均」的速度把 request 依序轉給後端；超過「短時間內最多」時，nginx 直接回 429。

  <!-- prettier-ignore -->
  | 限制的 request | 長時間平均 | 短時間內最多 | 從第幾次開始排隊 |
  | --- | --- | --- | --- |
  | 所有 API request | 每秒 20 次 | 約 200 次 | 約第 100 次 |
  | 用 Google 帳號登入、更新 access token | 每秒 1 次 | 約 30 次 | 約第 10 次 |

- Nginx 把 request body 的上限從預設的 1 MB 降到 64 KB。
- Prod 的 nginx 直接回應 CORS preflight，不轉給後端（見 architecture.md 的「Reverse-Proxy 對來源的限制」）。Dev 的前端與後端是同一個 origin，瀏覽器不會送 preflight，所以 dev 不用設定。
- Dev 的 nginx 也套用上面的速度與大小限制，但只限制 `/api`，因為 Vite 的 dev server 開一次頁面就會送出大量 request。
- 後端因為 rate limit 回 429 時，`message` 從英文改成「操作太頻繁，請稍後再試。」，nginx 也用同一句。
- 前端更新 access token，或在更新之前確認登入狀態時，如果得到 429，原本的操作就算失敗，失敗的原因用回應的 `message`（ACCT-R5），不再用「無法完成操作，請重新整理後再試一次。」，因為重新整理只會送出更多 request。
- 登入狀態改成前端連續 30 天沒有向後端讀寫資料才到期（ACCT-R5）。現在是從登入那天開始計算，每天都使用 Taigu 的人也會在第 30 天被登出。這一項跟限制用量無關，但它就寫在這個 plan 要改的 ACCT-R5 裡，而且不難改，所以一起做。
- 更新隱私權政策（條文見「做法要點」）。

### 刻意不做的事

- 不處理大量不同 IP 同時送 request 的攻擊，這種攻擊只能靠 Cloudflare 擋。
- 不限制 `market/current-stock-info` 與 `market/company-names` 一次能查幾檔股票，因為前端會一次查詢使用者的所有持股與自選股，而且後端替每檔股票只回傳幾個欄位。
- Google 沒有回應時登入會佔住 worker、Redis 不能用時 API 回 500，以及 container 沒有記憶體上限，這幾件事都留在 roadmap 的「調整後端的 Process 與連線設定」。

## 決策

### 讀取使用者的全部資料

- 選項：
  1. 分頁。
  2. 維持一次回傳全部，但後端邊讀邊回傳。
  3. 改由後端計算持股、績效與淨手續費，前端不再讀取全部的紀錄。
- 取捨：
  - 前端要有全部的紀錄才能計算持股、績效與淨手續費，所以分頁之後，前端仍然要把每一頁都讀完。
  - 前端與後端不會同時上線，所以改成分頁時，後端還要保留一次回傳全部的舊格式，原本的問題也就還在。
  - 在隔離環境實測，邊讀邊回傳 30 萬筆交易紀錄只多用約 5 MB 記憶體，花的時間也比現在少。現在的做法則是筆數越多，用的記憶體越多。
  - 在 dev 用 1 萬筆交易紀錄實測，後端邊讀邊回傳全部的紀錄用掉約 16 ms 的 CPU 時間，後端自己讀出這些紀錄並算出庫存、投入成本與資本利得則約 9 ms。
  - 前端平常只向後端讀取有變動的交易紀錄。現金股利紀錄與手續費折讓每次都讀取全部，但筆數通常不多。
  - 改由後端計算的話，每次紀錄改變，後端都要重新計算，歷史紀錄頁的分頁與搜尋也要改由後端處理。
- 結論：維持一次回傳全部，改成邊讀邊回傳。改由後端計算能省下的負擔不多，所以等到規劃 Mobile App 時，再決定要不要為了讓網頁與 app 共用同一份算法而改（見 roadmap 的「Mobile App」）。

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

### 登入狀態什麼時候到期

- 選項：
  1. 從登入那天開始計算 30 天。
  2. 從前端最後一次向後端讀寫資料開始計算 30 天。
  3. 照選項 2 計算，另外限制從登入那天開始最多能維持多久，例如一年。
- 取捨：
  - 選項 1 與選項 3 都會讓每天使用 Taigu 的人定期被登出，只是間隔不同。
  - Refresh token 遭竊時，選項 1 最多讓偷走的人用 30 天。選項 2 要等原本的瀏覽器也送出被偷走的那個 refresh token，後端才會照 ACCT-R6 結束那次登入；如果原本的瀏覽器沒有再送出，偷走的人可以一直維持登入。
- 結論：開發者決定用選項 2，因為持續使用 Taigu 的人不應該被登出。
- Refresh token 遭竊的風險留給 roadmap 的「登出其他裝置」處理。使用者登出其他裝置時，偷走 refresh token 的人也會一起被登出。這個功能要另外設計設定頁的畫面，所以不放在這個 plan 裡。

## 做法要點

- 這個 plan 有三個 migration，把手續費折讓的 `memo`、個股筆記的 `note` 與問題回報的 `body` 從 `text` 改成 `varchar`，長度跟字數上限一樣，讓資料庫也擋下太長的文字。實作時要注意以下幾點：
  - 個股筆記的上限配合資料庫原本的長度，訂為 4,096 個字。Django 的 model 與 `0001_initial` 都寫 `text`，但在 dev 查到的 `note` 欄位實際上是 `varchar(4096)`，因為 2026-05-17 合併 migration 時，沒有改到當時已經存在的資料庫。Prod 的資料庫也是在那之前建立的，所以很可能也一樣。
  - 用 `RunSQL` 執行 `ALTER COLUMN ... TYPE`，`AlterField` 只放在 `state_operations`，用來更新 Django 記錄的欄位定義。如果直接用 `AlterField` 改資料庫，它產生的 SQL 會帶有 `USING memo::varchar(100)` 這樣的型別轉換，在 dev 實測時，PostgreSQL 會把超過上限的內容截斷，而且不會出現錯誤。
  - 只要有內容超過上限，migration 就會失敗，部署也會停下來，prod 則繼續執行舊版後端。
  - 從 migration 執行完到新版後端上線之前，以及部署失敗、後端回到舊版時，使用者儲存超過 100 個字的手續費折讓備註會得到 500。因為新版後端同樣不接受這種備註，所以不另外處理。
- 前端與後端哪一個先上線都可以：
  - 前端先上線時，前端擋下超過上限的文字，後端照舊接受。
  - 後端先上線時，舊版前端會用 toast 顯示後端回的中文錯誤訊息，輸入的內容也會保留。
- Merge 之前，先在 prod 查詢現有的手續費折讓的 `memo` 與個股筆記的 `note` 有沒有超過新的上限。如果有，migration 會失敗，所以要先告訴開發者，由開發者決定怎麼處理。
- 實作 REC-R30 時，要保留現有的每秒限制，並注意以下幾點：
  - 新的 `rate_limit` 加在只處理新增或編輯的函式上，例如 `_create`。加在同時處理讀取列表的函式上的話，讀取列表也會受到同樣的限制。
  - `rate_limit` 的 key 要加上 `rate` 與 `capacity`，同一個函式才能疊兩個 `rate_limit`，例如 `create_trade_plan`。現在的 key 由 HTTP method、函式名稱與使用者組成，兩個限制會共用同一份次數。在 dev 用現在的 key 實測，每秒限制放在外層時，所有 request 都得到 429；放在內層時，新的限制沒有作用。
  - 改好 key 之後，把每秒限制放在外層，這樣被每秒限制擋下的 request 就不會用掉 REC-R30 的次數。
- 送出問題回報與要求訂閱的函式不用疊兩個 `rate_limit`，直接把現有的每秒限制換成新的限制，因為新的限制更嚴。
- 實作 ACCT-R5 與 ACCT-R6 時：
  - `rotate_refresh_token` 與 `replace_refresh_token` 都不再沿用舊 token 的 `expires_at`，`_create_refresh_token` 的 `expires_at` 參數也就可以拿掉。`test_tokens.py` 與 `test_views.py` 現在有測試檢查到期時間不變，要改成新的規則。
  - `_get_refresh_token` 改成只找還沒過期的 token，`rotate_refresh_token` 與 `replace_refresh_token` 就不用各自檢查 token 有沒有過期。這樣後端收到過期的 token 時一律只拒絕，不會因為每天的 cron job 還沒刪除它，就讓同一次登入的 refresh token 都失效。
  - `change_google_binding` 因為 refresh token 已經失效而刪除登入 cookie 時，要像登出一樣呼叫 `revoke_refresh_token`，並補上測試。現在只刪除 cookie，沒有照 ACCT-R6 結束那次登入。
  - 上線前就登入的使用者不用另外處理，前端下一次更新 access token 時，後端就會照新的規則計算到期時間。如果舊的到期時間先到，使用者要多登入一次。
- 後端要先讀出最新的 `revision`，再開始讀交易紀錄。這樣即使兩者之間有其他裝置寫入，前端下次同步時也會再拿到那次變動。
- 判斷前端落後幾筆變動時，用最新的 `revision` 減掉前端送來的 `since_revision` 就好，因為 `revision` 是連續的，不用先讀出 `DataChangeLog`。
- REC-R19.1 的後端測試與前端測試都用 `since_revision=0` 測後端只回傳變動的情況，要改用大於 0 的值。前端測試的 stub backend（`frontend/src/testing/accountRecords.ts`）收到 `since_revision=0` 時，也要改成回傳全部的交易紀錄。
- 前端的 `tradeRecordsCacheVersion` 要改成 2，讓已經漏掉交易紀錄的裝置重新讀取全部的交易紀錄。
- 列表 endpoint 用 `values` 與 `iterator` 讀取資料，再把每一批紀錄一起轉成 JSON。在 dev 用 1 萬筆交易紀錄實測，這樣約用掉 16 ms 的 CPU 時間，先建立 model instance 再轉成 JSON 則約 111 ms。
- 在隔離環境實測，如果後端回傳到一半時資料庫連線中斷，送出 request 的程式會收到不完整的回應，並丟出錯誤。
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
  if ($request_method = OPTIONS) { return 204; }
  ```

  - `map` 把同一個 IPv6 /64 網段當成同一個來源，因為電信業者通常會把整個 /64 分給同一戶。`(?s)` 不能拿掉，否則位址裡剛好有換行字元（0x0a）的 byte 時，regex 就比對不到。
  - 登入與更新 access token 的 `location` 要同時寫 `limit_req zone=api burst=200 delay=100` 與 `limit_req zone=session burst=30 delay=10`，因為 `location` 裡只要寫了 `limit_req`，就不會繼承 `server` 的 `limit_req`。
  - `@content_too_large` 與 `@too_many_requests` 回傳的 JSON 分別是 `{"message": "內容太長，無法儲存。"}` 與 `{"message": "操作太頻繁，請稍後再試。"}`。
  - 這兩種回應的 CORS header 要加上 `always`，否則 nginx 不會加在 4xx 的回應上。
  - `if` 裡的 `return` 會在 `limit_req` 之前執行，所以 preflight 不會用掉次數。
  - Preflight 的 CORS header 寫在 `server`，因為 `server` 裡的 `if` 不能寫 `add_header`。這些 header 的值要用 `map` 設成只有 `OPTIONS` 時才有值，其他時候是空字串，這樣 nginx 就不會加上這些 header。否則後端的回應會有兩份 CORS header，瀏覽器會拒絕這種回應。
  - Preflight 的回應要跟現在 django-cors-headers 回的一樣，也就是允許的 origin、header、method、credentials 與 86,400 秒的 max age。
  - Dev 的 request 沒有 `CF-Connecting-IP`，這時 nginx 用連線本身的 IP。
- ACCT-R13.8 原本寫的是 reverse-proxy 回 502，但 prod 的前端讀不到這種回應，會當成連不上後端，所以 spec 改成後端回 500。這個情境的測試也要跟著改，前端的行為不變。
- 綠界的付款通知也算在「所有 API request」的限制裡，不另外排除，因為綠界不會在短時間內送出這麼多通知。
- 隱私權政策要補上 IP 位址，因為 nginx 會用 IP 計算次數，現有的連線紀錄也已經有使用者的 IP。除了更新「最後更新日期」，還要加上以下條文：
  - 「個人資料之蒐集」的清單加上：「您連線到本網站時使用的 IP 位址。」
  - 「個人資料之使用」的清單加上：「限制同一個來源在短時間內送出的大量連線，以維護本網站的安全與穩定。」
  - 「個人資料之保存期間」加上一段：「本網站的主機會在連線紀錄中暫時保存 IP 位址，較舊的紀錄會被新的紀錄取代。」
