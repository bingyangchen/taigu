# 單一使用者或來源的用量上限

所有使用者共用同一台主機（見 deployment.md 的「Prod 的主機」），所以 reverse-proxy 與後端限制每個來源和每位使用者能用掉多少資源。這樣即使某位使用者存了很多資料，或某個來源一直送 request，其他使用者用起來也不會變慢。後端能向證交所送出的 request 也是所有使用者共用的，所以每位使用者最多只有 100 檔股票，後端會優先向證交所抓（MKT-R26）。大量不同的 IP 同時送 request 的攻擊，不在這些限制處理的範圍內。

## Reverse-Proxy 對來源的限制

Reverse-proxy 依來源 IP 限制所有 API request 的速度，其中登入（`google-login`）與更新 access token（`refresh-token`）的 endpoint 限制得更嚴。Request 送得太快時，reverse-proxy 先讓超出的 request 排隊，排不下時回 429，不會轉給後端。Reverse-proxy 也只接受 64 KB 以內的 request body，某個 endpoint 需要更大的 body 時，只替那個 endpoint 提高上限。

同一個 IP 後面可能有很多使用者，例如同一個公司網路裡的人，所以依來源 IP 的上限要夠寬，讓他們同時正常使用也碰不到。這項限制只用來擋下異常大量的 request，每位使用者的額度仍由後端分開計算（見「需要登入的 Endpoint 的 Rate Limit」）。

不用登入就能呼叫的 endpoint 只靠這項限制，不能加上後端的 `rate_limit` decorator，因為 `rate_limit` 依使用者計算次數，所有還沒登入的人會共用同一份額度。新增這種 endpoint 時，如果處理一次要花很多資源，例如要等外部服務回應，就在 reverse-proxy 替它設更嚴的限制。

來源 IP 取自 Cloudflare 在 request 加上的 `CF-Connecting-IP` header，因為 reverse-proxy 收到的連線都來自 Cloudflare 的節點。

Prod 的前端與後端屬於不同的 origin，所以 reverse-proxy 自己回應 request 時，要遵守以下規則，前端才能正確判斷發生了什麼事：

- 拒絕 request 的回應（429，以及 request body 太大時的 413）都是帶有中文 `message` 的 JSON，也帶著跟後端一樣的 CORS header，之後增加其他拒絕 request 的規則時也要這樣做。少了 CORS header，前端就讀不到回應，會當成連不上後端（ACCT-R18）。
- 瀏覽器送出的 CORS preflight（`OPTIONS`）由 reverse-proxy 直接回應，不計算次數，也不轉給後端。這是因為 preflight 如果得到 429，就算回應帶著 CORS header，瀏覽器也不會送出後面真正的 request，前端同樣會當成連不上後端。改變後端允許的 origin、header 或 method 時，reverse-proxy 的設定也要一起改。
- 連不上後端時回的 502 與 504 不加 CORS header，這樣前端才會當成連不上後端，照 ACCT-R18 自動再試。

> 設計理由：這項限制設在 reverse-proxy，不設在 Cloudflare，因為 Cloudflare 的 Free 方案只能設一條 rate limiting rule，計算週期固定是 10 秒，各個 data center 也各自計算次數。也不設在後端，因為那樣每個被擋下的 request 還是會用掉一個 worker。完整討論見 [0029](../../plans/archive/0029-limit-single-source-load.md)。

## 需要登入的 Endpoint 的 Rate Limit

需要登入、又有 rate limit 的 endpoint 都先確認登入狀態，再套用 rate limit，所以未登入的 request 在確認登入狀態時就得到 401，不會用掉後端 rate limit 的額度。

> 設計理由：Rate limit 把同一個 endpoint、同一種 HTTP method 的未登入 request 都算在同一個 key，所以 rate limit 放在確認登入狀態之前的話，access token 過期的 request 會跟其他未登入的 request 共用額度，剛好有其他未登入的 request 用完額度時，這個 request 會得到 429，前端也不會更新 access token 再重送。沒有改成在遇到未登入的 request 時用 IP 當 key，因為同一個 IP 後面的使用者（例如同一個公司網路裡的人）仍會共用 rate limit 的額度，而且 access token 過期的 request 會先用掉一次額度、得到 401，更新 access token 之後重送時再用一次。完整討論見 [0001](../../plans/archive/0001-oauth-state-check.md)。

後端依使用者、endpoint 與 HTTP method 分開計算 rate limit 的額度，不依網址路徑裡的資料 ID 分開計算，否則使用者換一個 ID 就能得到新的額度。替網址路徑裡有資料 ID 的 endpoint 加上 `rate_limit` decorator 時，`capacity` 要設得夠大，讓使用者能連續操作好幾筆資料，不會得到 429。同一個 endpoint 有好幾個 rate limit 時，每個 rate limit 都有自己的額度。

## 使用者能存多少資料

新增存使用者資料的功能時，要遵守以下規則：

- 使用者能自由輸入的文字都有字數上限，前端、後端與資料庫的欄位都用同一個上限（例如 ACCT-R9、FEE-R8、STOCK-R14 與 ISSUE-R2）。如果計算字數時不算前後的空白，後端就要先去掉這些空白再儲存。連同空白一起儲存的話，總長度可能會超過資料庫欄位的上限，導致儲存失敗。
- 字數是文字裡 Unicode code point 的數量：中文字、英文字母、數字、標點、空白、換行與大部分的 emoji 都算 1 個字，由好幾個 code point 組成的 emoji 照組成的數量計算。前端不能用字串的 `length` 計算，因為 JavaScript 的 `length` 會把「😀」這類 emoji 算成 2 個字。
- 使用者能一直新增的資料都有新增速度的上限，不只限制每秒的次數，也限制長時間累積下來的筆數（例如 REC-R30、ISSUE-R8 與 BILL-R18）。

## 回傳大量資料的 Endpoint

一次可以查詢好幾檔股票的 endpoint，如果替每檔股票回傳很多資料，後端就限制一次能查幾檔，例如 `stock-memo/company-info`。

交易紀錄、現金股利紀錄、買賣計畫與手續費折讓的列表 endpoint 都會回傳使用者的全部資料。後端用 `api-server/main/core/streaming.py` 的 `stream_json_list` 邊從資料庫讀取邊回傳，不先把全部資料載入記憶體，所以不論使用者存了多少資料，讀取一次用到的記憶體都差不多。後端也只讀出需要的欄位，因為替每一筆資料建立 model instance 會多用很多 CPU 時間。新增會回傳使用者全部資料的 endpoint 時也要這樣做。

Reverse-proxy 要先把後端的回應收下來，再慢慢傳給使用者，這也是 nginx 的預設行為（`proxy_buffering on`）。如果改了 nginx 的設定，或在後端的回應加上 `X-Accel-Buffering: no`，因而關掉這個行為，使用者的網路很慢時，後端的 worker 就要等使用者收完整份列表，才能處理下一個 request。

後端開始回傳之後，就不能再改 status code，所以讀到一半失敗時，後端會中斷回應。這時前端收到的是不完整的 JSON，會當成讀取失敗處理（見 REC-R29）。

> 設計理由：回傳使用者全部資料的 endpoint 不分頁，因為前端要有全部的紀錄才能計算持股、績效與淨手續費，分頁之後前端還是得把每一頁都讀完。這些數字也沒有改由後端計算，因為後端自己計算時，同樣要先從資料庫讀出全部的紀錄，能省下的負擔不多。完整討論見 [0029](../../plans/archive/0029-limit-single-source-load.md)。
