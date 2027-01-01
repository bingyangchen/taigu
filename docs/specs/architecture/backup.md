# 資料庫備份

## 備份的流程

```mermaid
flowchart LR
  schedule("每 6 小時") --> backup("backup container")
  deploy("部署流程<br/>執行 migration 之前") --> backup
  backup -->|上傳加密的備份| b2[("Backblaze B2")]
  monitor("Cloudflare Worker") -->|檢查有沒有新的備份| b2
  monitor -->|沒有新的備份時通知| telegram("開發者的 Telegram")
```

Prod 的 EC2 上有一個專門備份資料庫的 `backup` container。它用 `pg_dump` 匯出整個資料庫，加密之後上傳到 Backblaze B2（以下簡稱 B2）。每一份都是完整的備份，還原時只需要其中一份。

`backup` container 的 image 以 `db` 使用的 PostgreSQL image 為基礎，所以升級 PostgreSQL 時，兩邊要一起改。`pg_dump` 不能匯出比自己新的 PostgreSQL，而比較新的 `pg_dump` 匯出的備份，不保證能還原到舊版的 PostgreSQL。

> 設計理由：由獨立的 container 執行備份，沒有採用以下做法：
>
> - 由 scheduler 執行：Docker 以 container 為單位限制 CPU 與記憶體，所以備份跟其他 cron job 在同一個 container 時，不能只限制備份。後端的 image 還要多裝 `pg_dump`，後端的 container 也會拿到 B2 的 key。
> - 由 EC2 的 systemd timer 執行：systemd 的設定不會跟著部署更新。
>
> 完整討論見 [0032](../../plans/archive/0032-database-backup.md)。

備份的程式要遵守以下規則：

- 沒有加密的資料不能寫進磁碟，所以 `pg_dump` 的輸出要直接交給加密的程式。
- `pg_dump` 與加密的程式都成功結束之後，才能開始上傳。邊匯出邊上傳的話，`pg_dump` 中途失敗時會留下不完整的備份。EC2 上的 key 不能刪除這份備份，檢查備份的 Cloudflare Worker 也會把它當成新的備份。
- 匯出、加密或上傳失敗時，exit code 不能是 0，部署流程才會在執行 migration 之前停止（見 [deployment.md](deployment.md)）。
- 輸出與錯誤訊息不能有 key，因為部署流程執行備份時，這些內容會出現在公開的 GitHub Actions log。
- 每一次備份的時限要短於 30 分鐘。沒有時限的話，備份卡住之後，下一次備份就不會執行；時限太長的話，備份還沒完成，開發者就會收到沒有新備份的通知（見「沒有新的備份時通知開發者」）。
- 改變備份的時限時，要確認 SSM 的執行時限仍然夠長，因為部署流程也要等備份完成（見 [deployment.md](deployment.md) 的「後端的自動部署」）。

Dev 環境不會定時備份。開發者在 dev 環境測試備份時，要用另外的 bucket 與 key，否則 dev 的備份會混進 prod 的備份，prod 沒有新的備份時，開發者也不會收到通知。

### 備份的頻率

`backup` container 在台灣時間每天的 02:30、08:30、14:30 與 20:30 備份，避開抓即時行情的時間，也避開其他 cron job 開始執行的時間。一份備份約 17 MB，保留約 15 天總共約 1 GB。改變頻率或保留期間時，全部的備份要放得進 B2 免費的 10 GB，並留下資料成長的空間。

> 設計理由：沒有採用以下做法：
>
> - 每天備份一次：資料庫故障時，最多會遺失一天的交易紀錄，而使用者不一定會發現少了哪幾筆。
> - 持續封存 WAL（例如用 WAL-G 或 pgBackRest）：可以還原到任何一個時間點，EC2 故障時也只會遺失幾分鐘的資料，但是封存失敗時，PostgreSQL 會把還沒封存的 WAL 留在磁碟上。Prod 平常一天就產生約 400 MB 的 WAL，磁碟寫滿之後資料庫就不能寫入。
>
> 完整討論見 [0032](../../plans/archive/0032-database-backup.md)。

### 限制備份使用的資源

Prod 的 container 都在同一台 EC2 上（見 [deployment.md](deployment.md) 的「Prod 的主機」），所以要對備份設定以下限制，API 才不會變慢：

- CPU 與記憶體：在 `compose.prod.yaml` 設定 `backup` container 的上限，而且不能用到 swap。`pg_dump` 變慢時，資料庫送出資料的速度也會跟著變慢，所以 CPU 的上限也會減少資料庫的負擔。
- 上傳的速度：由上傳的程式限制。

`pg_dump` 執行時，使用者仍然可以讀寫資料，只有修改 table 結構的操作（例如 migration）要等它結束。

## 備份存在哪裡

備份存在 B2 的 private bucket。Bucket 與 key 不是由 repo 裡的檔案設定，建立的步驟寫在 [`docs/guides/operations.md`](../../guides/operations.md)，設定時要符合以下規則：

- 建立兩個只能用在這個 bucket 的 key：
  - EC2 上的 key 只有 `writeFiles` 權限，可以上傳備份，但不能列出、下載或刪除備份。只有 `backup` container 拿得到這個 key。
  - Cloudflare Worker 的 key 只有 `listFiles` 權限，可以列出備份，但不能下載備份。
- B2 的帳號要開啟兩步驟驗證，因為登入 B2 的人可以刪除所有的備份。
- B2 的帳號不要綁定付款方式，並把儲存空間的費用上限設成 0 美元，才不會意外產生費用。超過免費的 10 GB 時，B2 會拒絕上傳。

> 設計理由：選擇 B2，因為它不用綁定付款方式，也可以建立只能上傳的 key。代價是要多管理一個服務的帳號。沒有採用以下服務：
>
> - Cloudflare R2：前端與 DNS 已經在用 Cloudflare，不用多管理一個帳號，但是要綁定付款方式才能啟用，超過 10 GB 就會收費，也不能設定用量的上限。能上傳的 key 同時也能讀取備份。
> - Amazon S3：要收費，而且備份跟 EC2 在同一個 AWS 帳號裡，AWS 帳號出問題時，資料庫與備份會一起遺失。
> - GitHub 的 private repo：Git 會保留每一份刪掉的檔案，所以過期的備份不會真的刪除，GitHub 的文件也說明 Git 不是備份工具。
>
> 完整討論見 [0032](../../plans/archive/0032-database-backup.md)。

### 用 Object Lock 鎖住備份

Bucket 要開啟 Object Lock，把每一份備份鎖住 14 天，防止入侵 EC2 的人用隱藏檔案的方式提早刪除備份。EC2 上的 key 可以隱藏檔案，而 lifecycle rule 會刪除隱藏滿 1 天的檔案（見「保留期間」）。

Object Lock 使用 governance mode，讓登入 B2 的開發者可以刪除還鎖著的檔案。

> 設計理由：沒有使用 compliance mode，因為使用這個模式的話，連開發者也不能刪除還鎖著的檔案。如果有人用 EC2 上的 key 上傳大量的檔案占滿 10 GB，要等那些檔案的 Object Lock 到期之後，才能再存新的備份。完整討論見 [0032](../../plans/archive/0032-database-backup.md)。

## 加密

備份用 [age](https://github.com/FiloSottile/age) 的公鑰加密，EC2 上只有公鑰。私鑰由開發者保管，不能放在 EC2、GitHub、Cloudflare 或 B2。

私鑰遺失之後，備份都不能還原，所以私鑰要存在兩個不同的地方。更換 key pair 之後，要等更換之前的備份都刪除了，才能刪掉舊的私鑰，因為那些備份只能用舊的私鑰解密。

> 設計理由：只靠 B2 的伺服器端加密不夠，因為 B2 會在下載時解密，登入 B2 的人就能讀取全部使用者的資料。完整討論見 [0032](../../plans/archive/0032-database-backup.md)。

## 保留期間

每一份備份保留約 15 天，由 bucket 的 lifecycle rule 在上傳 14 天之後隱藏，再過 1 天刪除。B2 一天只執行一次 lifecycle rule，所以實際上會在第 15 到 17 天之間刪除。已經刪除的帳號在備份裡的資料，也會跟著備份一起刪除。

隱私權政策也寫了約 15 天，所以改變保留期間時，要一起改 lifecycle rule、Object Lock 的天數與隱私權政策。

為了讓到期的備份真的刪除，要遵守以下規則：

- Object Lock 的天數要比 lifecycle rule 從上傳到刪除的天數少，因為 lifecycle rule 不能刪除還鎖著的備份。
- 不要在 B2 以外的地方長期保存備份，因為 lifecycle rule 不會刪除那些備份。
- 以下東西用完之後都要刪除：
  - 下載的備份。
  - 為了練習或查資料，從備份還原出來的資料庫。
  - 還原整個資料庫之後，prod 換下來的舊資料庫。

> 設計理由：執行 migration 之前的備份也存到 B2，這樣只需要維護一種備份與一種還原的步驟。原本的做法是存在 EC2 上，只留最近 3 份，所以不能保證備份在 15 天之後刪除。完整討論見 [0032](../../plans/archive/0032-database-backup.md)。

## 沒有新的備份時通知開發者

每次定時備份開始的 30 分鐘之後，Cloudflare Worker 檢查 B2 上的備份。遇到以下任一種情況，Worker 就用後端的 Telegram bot 把通知送到備份專用的 topic：

- 這次定時備份開始之後，B2 上還沒有新的備份。
- Worker 讀取 B2 失敗。

在問題解決之前，Worker 每次檢查都會通知。

不管是備份失敗、`backup` container 停止，還是 EC2 故障，結果都是沒有新的備份，所以備份失敗時，`backup` container 只要記 log，不用自己通知開發者。

`backup` container 重新啟動時（例如部署或 EC2 重新開機），正在執行的備份會中斷，這段時間錯過的備份也不會補執行。開發者收到通知之後，要手動備份一次。

如果停止的是 Worker，就沒有任何程式會通知開發者。

Worker 的程式在 repo 的 `backup-monitor/`，由 Cloudflare 的 Workers Builds 部署。Workers Builds 的設定不在 repo 裡，設定如下：

- 只部署 `main` 分支。
- Root directory：`backup-monitor/`。
- Build watch paths：`backup-monitor/*`。

修改以下設定時，EC2 與 Worker 兩邊要一起改：

- 備份的時間：`backup` container 與 Worker 由不同的流程部署，不會同時上線，所以改完之後，開發者可能會收到一次不必要的通知。
- Telegram bot 的 token：後端使用 EC2 上 `.env` 裡的 token，Worker 使用存在 Cloudflare 的 secret。

> 設計理由：由 EC2 以外的程式檢查，因為 EC2 故障時，EC2 上的程式不能送出通知。沒有採用以下做法：
>
> - Healthchecks.io 這類服務：備份的程式每次成功後回報給它，它太久沒有收到回報時就通知開發者。這樣要多依賴一個服務，而且不能確認備份真的在 B2 上。
> - GitHub Actions 的 cron job：public repo 超過 60 天沒有活動時，GitHub 會停用 cron job，之後就沒有程式檢查備份。
>
> 完整討論見 [0032](../../plans/archive/0032-database-backup.md)。

## 還原

還原的步驟寫在 [`docs/guides/operations.md`](../../guides/operations.md)。EC2 上的 key 不能下載備份，私鑰也不能放在 EC2，所以還原 prod 的資料時，開發者要登入 B2 下載備份，在本機解密，再把解密的結果直接傳給 EC2 上的 `pg_restore`。

依 prod 現在的資料庫還能不能用，選擇以下其中一種做法：

- 還能用，只有部分資料錯誤或遺失，例如 migration 改錯資料：只還原部分資料，這樣不會影響使用者在備份之後新增或修改的資料。
- 不能用，例如資料庫讀不到，或 EC2 被入侵：還原整個資料庫。

兩種做法都要遵守以下規則：

- 一發現需要還原，就先停用 bucket 的 lifecycle rule，等資料都還原並確認沒問題之後再啟用。否則還沒還原完，lifecycle rule 就可能刪除需要的備份。
- 如果是程式或 migration 改錯資料，先部署修正過的版本，再開始還原。否則還原之後，同樣的錯誤會再發生一次。
- 把備份還原到另一個新的空資料庫。這樣選錯備份或還原失敗時，prod 正在使用的資料庫不受影響，可以重來。

以下情況要從 B2 下載一份備份，在本機實際還原一次，確認備份可以用：

- 第一次設定好備份之後。
- 更換 age 的 key pair 之後。
- 修改備份的程式或升級 PostgreSQL 的 major version，並且部署之後。

### 只還原部分資料

從還原出來的資料庫找出正確的資料，再寫回 prod 的資料庫。有些資料由前端用 revision 同步，如果寫回時沒有產生新的 revision，前端就不會收到改正之後的資料。這些資料要用以下方式寫回：

- 交易紀錄：替每一筆改正、補回或刪除的紀錄新增 `DataChangeLog`，而且要跟交易紀錄在同一個 transaction 裡寫入。
- 收盤指數：用 `_store_market_index_closes` 寫入（見 [frontend-data.md](frontend-data.md) 的「歷史收盤指數的同步」）。

### 還原整個資料庫

還原期間要停止 `api-server`、`scheduler` 與 `backup`，避免使用者與 cron job 寫入資料，也避免 `backup` 在還原完成之前就執行備份。換到新的 EC2 時，也要等還原完成之後才能啟動這三個 container。部署流程會啟動全部的 container，所以還原期間也不能部署。

還原出來的資料庫會回到備份的時間點，但後端的程式、使用者的瀏覽器與綠界不會。完成以下步驟之後，才能讓後端改用還原出來的資料庫，並啟動這三個 container：

- 執行 migration，讓資料庫的結構符合現在部署的後端。
- 刪除所有的 `RefreshToken`，讓所有使用者重新登入，原因如下：
  - 備份之後才失效的 refresh token，還原之後會變回有效。
  - 瀏覽器裡的交易紀錄可能跟還原之後的資料庫不同，而前端只會向後端讀取有變動的部分（見 [frontend-data.md](frontend-data.md) 的「交易紀錄的同步」）。登入失效時，前端會清除瀏覽器裡的交易紀錄（ACCT-R17），重新登入之後再讀取全部的紀錄。
- 把所有 `MarketIndexHistory` 的 `revision` 改成目前的時間，讓前端重新讀取全部的收盤指數，因為登入失效時，前端不會清除收盤指數。
- 重做開發者在備份之後做過的這些修改：
  - 刪除帳號。
  - 新增或移除 superuser。
  - 新增或移除白名單裡的使用者。
- 對照綠界的訂單，補上備份之後的付款紀錄與停止自動續訂的紀錄。如果沒有先補上付款紀錄，已經付款的使用者會變回 Free 方案，還能再訂閱一次，結果被重複扣款。

啟動這三個 container 之後，用回補資料的 command 補上備份之後的股票收盤價與收盤指數（見 [deployment.md](deployment.md) 的「回補資料」）。

備份之後才註冊的使用者不在還原出來的資料庫裡，重新登入時會得到新的使用者 ID，跟綠界訂單上的不同，所以不能在啟動這三個 container 之前補上他們的付款紀錄。處理方式要看舊的資料庫還能不能讀取：

- 可以讀取：從舊的資料庫查出付款的使用者的 email，等這位使用者重新登入之後，再補上付款紀錄。
- 不能讀取：沒有辦法知道是誰付的款，所以對於找不到使用者的訂單，要在綠界終止定期扣款並退款。

使用者在備份之後新增、修改或刪除過的其他資料，都會變回備份時的樣子。

### EC2 被入侵時怎麼還原

除了「還原整個資料庫」的步驟，還要遵守以下規則：

- 一發現被入侵，就不能再讓使用者的 request 送到這台 EC2，因為入侵者可以從 request 取得使用者的登入 cookie。
- 還原到新的 EC2，因為被入侵的 EC2 上可能還有入侵者留下的程式。
- 只用入侵之前上傳的備份，因為入侵之後的備份可能包含入侵者改過的資料。備份是什麼時候上傳的，要看 B2 記錄的上傳時間，不能看檔名，因為入侵者可以用 EC2 上的 key 與 age 的公鑰，以任何檔名上傳假的備份。

在新的 EC2 上 pull `api-server`、`scheduler` 與 `backup` 的 image 之前，開發者要依序完成以下步驟：

1. 換掉 `.env` 與 `.env.backup` 裡所有的 key 與密碼，以及 TLS 憑證的私鑰。只刪除 `RefreshToken` 不夠，因為入侵者可以用舊的 `SECRET_KEY` 產生任何使用者的 access token。
2. 撤銷舊的 key 與密碼。
3. 刪除 Docker Hub 上這三個 container 所有的 image，因為入侵者可能改過任何一個版本的 image。
4. 重新 build 並 push 要部署的 image。
