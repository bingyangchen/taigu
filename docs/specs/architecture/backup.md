# 資料庫備份

## 備份的流程

Prod 的 EC2 上有一個專門備份資料庫的 `backup` container。它每 6 小時備份一次，部署流程在執行 migration 之前也會用它備份（見 [deployment.md](deployment.md) 的「後端的自動部署」）。

每次備份時，`backup` container 先用 `pg_dump` 匯出整個資料庫，加密之後再上傳到 Backblaze B2（以下簡稱 B2）。每一份都是完整的備份，還原時只需要其中一份。

`backup` container 的 image 以 `db` 使用的 PostgreSQL image 為基礎，所以升級 PostgreSQL 時，兩邊要一起改。`pg_dump` 不能匯出版本比自己新的 PostgreSQL 資料庫，而比較新的 `pg_dump` 匯出的備份，不保證能還原到舊版的 PostgreSQL。

> 設計理由：用獨立的 container 備份，才能單獨限制備份使用的 CPU 與記憶體，也不會讓後端的 container 拿到 B2 的 key。由 scheduler 執行的話，這兩點都做不到；由 EC2 的 systemd timer 執行的話，systemd 的設定不會跟著部署更新。完整討論見 [0032](../../plans/archive/0032-database-backup.md)。

備份的程式要遵守以下規則：

- 沒有加密的資料不能寫進磁碟，所以 `pg_dump` 的輸出要直接交給加密的程式。
- `pg_dump` 與加密的程式都成功結束之後，才能開始上傳。邊匯出邊上傳的話，`pg_dump` 中途失敗時會留下不完整的備份。EC2 上的 key 不能刪除這份備份，檢查備份的 Cloudflare Worker 也會把它當成新的備份。
- 匯出、加密或上傳失敗時，exit code 不能是 0，部署流程才會在執行 migration 之前停止（見 [deployment.md](deployment.md)）。
- 輸出與錯誤訊息不能有 B2 的 key，因為部署流程執行備份時，這些內容會出現在公開的 GitHub Actions log。
- 每一次備份都要設定時限，否則備份卡住之後，下一次備份就不會執行。

時限只要夠完成一次備份就好。加長時限之前，開發者要確認：

- SSM 的執行時限仍然夠長，因為部署流程要等備份完成才能繼續（見 [deployment.md](deployment.md) 的「後端的自動部署」）。
- 備份仍然會在 Cloudflare Worker 檢查之前結束，否則開發者會收到沒有新備份的通知。Worker 在每次定時備份開始的 30 分鐘之後檢查（見「沒有新的備份時通知開發者」）。

Dev 環境不會定時備份。開發者在 dev 環境測試備份時，要用另外的 bucket 與 key，否則 dev 的備份會混進 prod 的備份，prod 沒有新的備份時，開發者也不會收到通知。

### 備份的頻率

`backup` container 在台灣時間每天的 02:30、08:30、14:30 與 20:30 備份，避開抓即時行情的時間，也避開其他 cron job 開始執行的時間。一份備份約 17 MB，保留約 15 天總共約 1 GB。改變頻率或保留期間時，全部的備份要放得進 B2 免費的 10 GB，並留下資料成長的空間。

> 設計理由：每 6 小時做一次完整的備份，因為每天一次的間隔太久。沒有採用持續封存 WAL 的做法（例如用 WAL-G 或 pgBackRest），因為封存失敗時，WAL 會寫滿 EC2 的磁碟，讓資料庫不能寫入。完整討論見 [0032](../../plans/archive/0032-database-backup.md)。

### 限制備份使用的資源

Prod 的 container 都在同一台 EC2 上（見 [deployment.md](deployment.md) 的「Prod 的主機」），所以要對備份設定以下限制，API 才不會變慢：

- CPU 與記憶體：在 `compose.prod.yaml` 設定 `backup` container 的上限，而且不能用到 swap。`pg_dump` 變慢時，資料庫送出資料的速度也會跟著變慢，所以 CPU 的上限也會減少資料庫的負擔。
- 上傳的速度：由上傳的程式限制。

`pg_dump` 執行時，使用者仍然可以讀寫資料，只有修改 table 結構的操作（例如 migration）要等它結束。

## 備份存在哪裡

備份存在 B2 的 private bucket。Bucket 與 key 不是由 repo 裡的檔案設定，建立的步驟寫在 [`docs/guides/operations.md`](../../guides/operations.md)，設定時要符合以下規則：

- 建立兩個只能用在這個 bucket 的 key：
  - EC2 上的 key 有 `listFiles`、`readFiles` 與 `writeFiles` 權限，可以列出、下載與上傳備份，但不能刪除備份。只有備份與還原用的 container 拿得到這個 key。
  - Cloudflare Worker 的 key 只有 `listFiles` 權限，可以列出備份，但不能下載備份。
- B2 的帳號要開啟兩步驟驗證，因為登入 B2 的人可以刪除所有的備份。
- B2 的帳號不要綁定付款方式，並把儲存空間的費用上限設成 0 美元，才不會意外產生費用。超過免費的 10 GB 時，B2 會拒絕上傳。

> 設計理由：選擇 B2，因為它不用綁定付款方式，代價是要多管理一個服務的帳號。其他服務各有缺點。
>
> - Cloudflare R2：要綁定付款方式才能啟用，超過 10 GB 就會收費，也不能設定用量的上限。
> - Amazon S3：要收費，而且備份跟 EC2 在同一個 AWS 帳號裡，帳號被停用或被盜用時，資料庫與備份可能一起遺失。
> - GitHub 的 private repo：Git 會保留刪掉的檔案，所以過期的備份不會真的刪除。
>
> 完整討論見 [0032](../../plans/archive/0032-database-backup.md)。

### 用 Object Lock 鎖住備份

Bucket 要開啟 Object Lock，把每一份備份鎖住 14 天，防止入侵 EC2 的人用隱藏檔案的方式提早刪除備份。EC2 上的 key 可以隱藏檔案，而 lifecycle rule 會刪除隱藏滿 1 天的檔案（見「保留期間」）。

Object Lock 使用 governance mode，讓登入 B2 的開發者可以刪除還鎖著的檔案。

> 設計理由：沒有使用 compliance mode，因為使用這個模式時，連開發者也不能刪除還鎖著的檔案。有人用 EC2 上的 key 占滿 10 GB 的話，就要等到 Object Lock 到期，才能再存新的備份。完整討論見 [0032](../../plans/archive/0032-database-backup.md)。

## 加密

備份用 [age](https://github.com/FiloSottile/age) 的公鑰加密，所以登入 B2 的人不能讀取備份的內容。EC2 上只有公鑰，所以入侵者就算拿到 EC2 上的 B2 key，也不能解密備份。但是開發者還原備份時會在 EC2 上輸入私鑰，如果當時 EC2 已經被入侵，入侵者就可能拿到私鑰。

私鑰由開發者保管，不能存在 EC2、GitHub、Cloudflare 或 B2，還原備份時才輸入（見「還原」）。

私鑰遺失之後，備份都不能還原，所以私鑰要在密碼管理器存一份，再離線保存一份，避免同時遺失。

更換 key pair 之後，舊的私鑰要留到之前的備份都刪除為止，因為那些備份不能用新的私鑰解密。

> 設計理由：只靠 B2 的伺服器端加密不夠，因為 B2 會在下載時解密，登入 B2 的人就能讀取全部使用者的資料。完整討論見 [0032](../../plans/archive/0032-database-backup.md)。

## 保留期間

每一份備份保留約 15 天，由 bucket 的 lifecycle rule 在上傳 14 天之後隱藏，再過 1 天刪除。B2 一天只執行一次 lifecycle rule，所以實際上會在第 15 到 17 天之間刪除。已經刪除的帳號在備份裡的資料，也會跟著備份一起刪除。

隱私權政策也寫了約 15 天，所以改變保留期間時，要一起改 lifecycle rule、Object Lock 的天數與隱私權政策。

為了讓到期的備份真的刪除，要遵守以下規則：

- Object Lock 的天數要比 lifecycle rule 從上傳到刪除的天數少，因為 lifecycle rule 不能刪除還鎖著的備份。
- 不要在 B2 以外的地方長期保存備份，因為 lifecycle rule 不會刪除那些備份。

> 設計理由：執行 migration 之前的備份也存到 B2，而不是留在 EC2 上，這樣到期時會自動刪除，還原的步驟也只需要維護一種。完整討論見 [0032](../../plans/archive/0032-database-backup.md)。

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

修改備份的時間時，`backup` container 與 Worker 兩邊要一起改。兩邊由不同的流程部署，不會同時上線，所以改完之後，開發者可能會收到一次不必要的通知。

> 設計理由：由 EC2 以外的程式檢查，因為 EC2 故障時，EC2 上的程式不能送出通知。沒有用 Healthchecks.io 這類服務，因為要多依賴一個服務，而且不能確認備份真的在 B2 上。也沒有用 GitHub Actions 的 cron job，因為 public repo 超過 60 天沒有活動時，GitHub 會停用 cron job。完整討論見 [0032](../../plans/archive/0032-database-backup.md)。

## 還原

開發者在 EC2 上還原備份，步驟寫在 [`docs/guides/operations.md`](../../guides/operations.md)。還原時用 `backup` 的 image 另外啟動一個 container，執行 image 裡還原備份的程式。開發者輸入私鑰之後，這個程式從 B2 下載備份並解密，再交給 `pg_restore`。

私鑰只能在程式執行時輸入，不能留在 EC2 上的檔案、環境變數、shell 的歷史紀錄或 container 的 log 裡。解密後的備份也不能存成檔案。

> 設計理由：在 EC2 上還原，就不用把使用者的資料下載到開發者的電腦，少一個可能外洩的地方。私鑰不能一直放在 EC2 上，否則入侵者拿到私鑰與 EC2 上的 B2 key 之後，就算不能再進入 EC2，也能繼續從外部下載並解密新的備份。完整討論見 [0032](../../plans/archive/0032-database-backup.md)。

依 prod 現在的資料庫還能不能用，選擇以下其中一種做法：

- 還能用，只有部分資料錯誤或遺失，例如 migration 改錯資料：只還原部分資料，這樣不會影響使用者在備份之後新增或修改的資料。
- 不能用，例如資料庫讀不到、EC2 故障或被入侵：還原整個資料庫。

兩種做法都要遵守以下規則：

- 一發現需要還原，就先停用 bucket 的 lifecycle rule，等資料都還原並確認沒問題之後再啟用。否則還沒還原完，lifecycle rule 就可能刪除需要的備份。
- 如果是程式或 migration 改錯資料，先部署修正過的版本，再開始還原。否則還原之後，同樣的錯誤會再發生一次。
- 如果 EC2 被入侵，開始還原之前要先做好這些準備：
  - 換到新的 EC2，因為入侵者可能在原本的 EC2 上留下惡意程式。
  - 換掉 EC2 上所有的 key 與密碼，因為入侵者可能已經拿到舊的。
  - 更換加密備份的 key pair。開發者如果在原本的 EC2 上輸入過私鑰，入侵者也可能已經拿到私鑰。
  - 選擇入侵之前上傳的備份。上傳的時間要看 B2 的紀錄，不能看檔名，因為入侵者可以用 EC2 上的 key 上傳假的備份。
- 把備份還原到另一個新的空資料庫。這樣選錯備份或還原失敗時，prod 正在使用的資料庫不受影響，可以重來。
- 確認資料都沒問題之後，刪除不再需要的資料庫：
  - 只還原部分資料時，刪除從備份還原出來的資料庫。
  - 還原整個資料庫時，刪除換下來的舊資料庫。

### 只還原部分資料

從還原出來的資料庫找出正確的資料，再寫回 prod 的資料庫。有些資料由前端用 revision 同步，如果寫回時沒有產生新的 revision，前端就不會收到改正之後的資料。這些資料要用以下方式寫回：

- 交易紀錄：改正、補回或刪除了交易紀錄，或改正了證券的名稱時，替受影響的每一筆交易紀錄新增 `DataChangeLog`（見 [data-model.md](data-model.md) 的「交易紀錄的變動」）。`DataChangeLog` 要跟寫回的資料在同一個 transaction 裡寫入。
- 收盤指數：用 `_store_market_index_closes` 寫入（見 [frontend-data.md](frontend-data.md) 的「歷史收盤指數的同步」）。

### 還原整個資料庫

還原期間要停止 `api-server`、`scheduler` 與 `backup` 這三個 container，避免使用者與 cron job 寫入資料，也避免還原完成之前就執行定時備份。部署流程會啟動全部的 container，所以還原期間也不能部署。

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
- 如果訂單的使用者不在還原出來的資料庫裡，就在綠界終止定期扣款並退款。這位使用者在備份之後才註冊，重新登入時會得到新的使用者 ID，所以不能補上付款紀錄。

啟動這三個 container 之後，用回補資料的 command 補上備份之後的股票收盤價與收盤指數（見 [deployment.md](deployment.md) 的「回補資料」）。

除了上面補上的資料，使用者在備份之後新增的資料會消失，修改或刪除過的資料則會變回備份時的樣子。

### 確認備份可以還原

做完以下任何一件事之後，開發者都要確認備份可以還原：

- 在 EC2 上設定或更換 `age` 的公鑰。公鑰填錯時，備份仍然會成功，但是開發者的私鑰不能解密這些備份。
- 在 EC2 上設定或更換 B2 的 key。Key 沒有 `readFiles` 權限時，備份仍然會成功，但是還原時不能下載備份。
- 修改備份或還原的程式。
- 升級 PostgreSQL 的 major version。

確認時先重新備份一次，再把這份備份還原到新的空資料庫。還原會增加 prod 資料庫的負擔，所以要在交易時段以外還原。確認備份可以用之後，刪除還原出來的資料庫。
