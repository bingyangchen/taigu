# 資料庫備份

備份、檢查備份與還原的流程如下，箭頭是資料流動的方向：

```mermaid
flowchart LR
  subgraph backing_up ["Prod 的 EC2（備份時）"]
    db[("資料庫")] -->|匯出| backup("backup container<br/>用公鑰加密")
  end
  backup -->|上傳| b2[("Backblaze B2<br/>加密的備份")]
  b2 -->|備份的清單| worker("Cloudflare Worker<br/>檢查有沒有新的備份")
  worker -->|沒有新的備份時通知| telegram("Telegram")
  b2 -->|下載| restore
  subgraph restoring ["Prod 的 EC2（還原時）"]
    restore("還原用的 container<br/>用私鑰解密") -->|還原| new_db[("新的空資料庫")]
  end
  developer("開發者") -->|輸入私鑰| restore
```

## 備份的流程

Prod 的 EC2 上有一個專門備份資料庫的 `backup` container。它每 6 小時備份一次，部署流程在執行 migration 之前也會用它備份（見 [deployment.md](deployment.md) 的「後端的自動部署」）。

每次備份時，`backup` container 先用 `pg_dump` 匯出整個資料庫，加密之後再上傳到 Backblaze B2（以下簡稱 B2）。每一份都是完整的備份，還原時只需要其中一份。

`backup` container 的 image 以 `db` 使用的 PostgreSQL image 為基礎。升級 PostgreSQL 時兩邊要一起改，因為 `pg_dump` 不能匯出大版本比自己新的 PostgreSQL 資料庫，而小版本也會修正 `pg_dump` 與 `pg_restore` 的漏洞。

> 設計理由：用獨立的 container 備份，才能單獨限制備份使用的 CPU 與記憶體，也不會讓後端的 container 拿到 B2 的 key。由 scheduler 執行的話，這兩點都做不到；由 EC2 的 systemd timer 執行的話，systemd 的設定不會跟著部署更新。完整討論見 [0032](../../plans/archive/0032-database-backup.md)。

每一次備份都要設定時限，否則備份卡住之後，下一次備份就不會執行。加長時限之前，開發者要確認 SSM 的執行時限仍然夠長，因為部署流程要等備份完成才能繼續（見 [deployment.md](deployment.md) 的「後端的自動部署」）。

只有 prod 正在使用的資料庫可以備份到 prod 的 bucket。如果裡面有其他資料庫的備份，檢查備份的 Cloudflare Worker 會把它當成 prod 的新備份，這樣 prod 停止備份時，開發者就不會收到通知。所以要遵守以下規則：

- 開發者在 dev 環境測試時，不能把備份存到這個 bucket。
- 換到新的 EC2 時，要建立新的 B2 key，並刪除舊的 EC2 使用的 key，否則舊的 EC2 重新開機之後，會繼續備份到這個 bucket。

### 備份的頻率

`backup` container 在台灣時間每天的 02:30、08:30、14:30 與 20:30 備份，避開抓即時行情的時間，也避開其他 cron job 開始執行的時間。一份備份約 17 MB，保留約 15 天總共約 1 GB。改變頻率或保留期間時，全部的備份要放得進 B2 免費的 10 GB，並留下資料成長的空間。

> 設計理由：每 6 小時做一次完整的備份，因為每天一次的間隔太久。沒有採用持續封存 WAL 的做法（例如用 WAL-G 或 pgBackRest），因為封存失敗時，WAL 會寫滿 EC2 的磁碟，讓資料庫不能寫入。完整討論見 [0032](../../plans/archive/0032-database-backup.md)。

### 限制備份使用的資源

Prod 的 container 都在同一台 EC2 上（見 [deployment.md](deployment.md) 的「Prod 的主機」），所以要對備份設定以下限制，API 才不會變慢：

- CPU 與記憶體：在 `compose.prod.yaml` 設定 `backup` container 的上限，而且不能用到 swap（原因見 [deployment.md](deployment.md) 的「Prod 的主機」）。`pg_dump` 變慢時，資料庫送出資料的速度也會跟著變慢，所以 CPU 的上限也會減少資料庫的負擔。
- 上傳的速度：由上傳的程式限制。

## 備份存在哪裡

備份存在 B2 的 private bucket。Bucket 與 key 不是由 repo 裡的檔案設定，建立的步驟寫在 [`docs/guides/operations.md`](../../guides/operations.md)，設定時要符合以下規則：

- 建立兩個只能用在這個 bucket 的 key：
  - EC2 上的 key 有 `listFiles`、`readFiles` 與 `writeFiles` 權限，可以列出、下載與上傳備份，但不能刪除備份。只有備份與還原用的 container 拿得到這個 key。
  - Cloudflare Worker 的 key 只有 `listFiles` 權限，可以列出備份，但不能下載備份。
- B2 的帳號要開啟兩步驟驗證，因為登入 B2 的人可以刪除所有的備份。
- B2 的帳號不要綁定付款方式，並把儲存空間的費用上限設成 0 美元，才不會意外產生費用。

> 設計理由：選擇 B2，因為它不用綁定付款方式，代價是要多管理一個服務的帳號。其他服務各有缺點。
>
> - Cloudflare R2：要綁定付款方式才能啟用，超過 10 GB 就會收費，也不能設定用量的上限。
> - Amazon S3：要收費，而且備份跟 EC2 在同一個 AWS 帳號裡，帳號被停用或被盜用時，資料庫與備份可能一起遺失。
> - GitHub 的 private repo：Git 會保留刪掉的檔案，所以過期的備份不會真的刪除。
>
> 完整討論見 [0032](../../plans/archive/0032-database-backup.md)。

## 加密

備份用 [age](https://github.com/FiloSottile/age) 的公鑰加密，所以登入 B2 的人不能讀取備份的內容。

EC2 上只有公鑰。私鑰由開發者保管，不能存在 EC2、GitHub、Cloudflare 或 B2，還原備份時才在 EC2 上輸入。如果輸入時 EC2 已經被入侵，入侵者就可能拿到私鑰。

私鑰遺失之後，備份都不能還原，所以私鑰要在密碼管理器存一份，再離線保存一份，避免同時遺失。

更換 key pair 之後，舊的私鑰要留到之前的備份都刪除為止，因為那些備份不能用新的私鑰解密。

> 設計理由：只靠 B2 的伺服器端加密不夠，因為 B2 會在下載時解密，登入 B2 的人就能讀取全部使用者的資料。完整討論見 [0032](../../plans/archive/0032-database-backup.md)。

## 保留期間

每一份備份保留約 15 天，由 bucket 的 lifecycle rule 在上傳 1 天之後隱藏，再過 14 天刪除。B2 一天只執行一次 lifecycle rule，所以實際上會在第 15 到 17 天之間刪除。隱藏的備份仍然可以列出與下載。已經刪除的帳號在備份裡的資料，也會跟著備份一起刪除。

EC2 上的 key 不能刪除備份，但是可以隱藏或覆蓋備份，而 lifecycle rule 會刪除這些備份。B2 從備份隱藏或被覆蓋的時候開始計算天數，所以從隱藏到刪除要隔 14 天，入侵 EC2 的人才不能提早刪除備份。

> 設計理由：沒有用 B2 的 Object Lock 鎖住備份，因為 lifecycle rule 已經能保證每份備份至少保留 14 天。完整討論見 [0032](../../plans/archive/0032-database-backup.md)。

隱私權政策也寫了約 15 天，所以改變保留期間時，要一起改 lifecycle rule 與隱私權政策。

不要在 B2 以外的地方長期保存備份，因為 lifecycle rule 不會刪除那些備份。

> 設計理由：執行 migration 之前的備份也存到 B2，而不是留在 EC2 上，這樣到期時會自動刪除，還原的步驟也只需要維護一種。完整討論見 [0032](../../plans/archive/0032-database-backup.md)。

## 沒有新的備份時通知開發者

Cloudflare Worker 每 3 小時檢查一次 B2 上的備份。遇到以下任一種情況，Worker 就用後端的 Telegram bot 把通知送到備份專用的 topic：

- B2 上沒有最近 7 小時內上傳的備份。
- Worker 讀取 B2 失敗。

在問題解決之前，Worker 每次檢查都會通知。

7 小時比備份的間隔多 1 小時，所以備份正常時，開發者不會收到通知。改變備份的間隔時，也要一起改這個時間。

不管是備份失敗、`backup` container 停止，還是 EC2 故障，結果都是沒有新的備份，所以備份失敗時，`backup` container 只要記 log，不用自己通知開發者。

`backup` container 重新啟動時（例如部署或 EC2 重新開機），正在執行的備份會中斷，這段時間錯過的備份也不會補執行。開發者收到通知之後，要手動備份一次。

如果停止的是 Worker，就沒有任何程式會通知開發者。

> 設計理由：由 EC2 以外的程式檢查，因為 EC2 故障時，EC2 上的程式不能送出通知。沒有用 Healthchecks.io 這類服務，因為要多依賴一個服務，而且不能確認備份真的在 B2 上。也沒有用 GitHub Actions 的 cron job，因為 public repo 超過 60 天沒有活動時，GitHub 會停用 cron job。完整討論見 [0032](../../plans/archive/0032-database-backup.md)。

Worker 的程式在 repo 的 `backup-monitor/`，由 Cloudflare 的 Workers Builds 部署。以下設定不在 repo 裡：

- 只部署 `main` 分支。
- Root directory：`backup-monitor/`。
- Build watch paths：`backup-monitor/*`。

`backup-monitor/package.json` 用 `overrides` 換掉 `wrangler` 帶的 `ws`，因為那個版本有已知的漏洞。升級 `wrangler` 時，如果新版帶的 `ws` 已經修正，就刪掉這項設定。

## 還原

開發者在 EC2 上還原備份，步驟寫在 [`docs/guides/operations.md`](../../guides/operations.md)。還原時用 `backup` 的 image 另外啟動一個 container，從 B2 下載備份，用開發者輸入的私鑰解密，再交給 `pg_restore`。還原要遵守以下規則：

- 私鑰不能留在 EC2 上的檔案、環境變數、shell 的歷史紀錄或 container 的 log 裡。
- 解密後的備份不能存成檔案。
- 備份要還原到新的空資料庫。這樣選錯備份或還原失敗時，正在使用的資料庫不受影響，可以重來。
- 如果是程式或 migration 改錯資料，要先部署修正過的版本再還原，否則同樣的錯誤會再發生一次。
- 如果 EC2 被入侵，還要遵守以下規則：
  - 還原之前先換到新的 EC2，並換掉原本的 EC2 上所有的 key 與密碼，以及加密備份的 key pair。
  - 依 B2 記錄的上傳時間，選擇入侵之前的備份。不能依檔名選擇，因為入侵者可以用 EC2 上的 key 上傳假的備份。

> 設計理由：在 EC2 上還原，就不用把使用者的資料下載到開發者的電腦，少一個可能外洩的地方。私鑰不能一直放在 EC2 上，否則入侵者拿到私鑰與 EC2 上的 B2 key 之後，就算不能再進入 EC2，也能繼續從外部下載並解密新的備份。完整討論見 [0032](../../plans/archive/0032-database-backup.md)。

### 只還原部分資料

Prod 的資料庫還能用，只有部分資料錯誤或遺失時（例如 migration 改錯資料），開發者從還原出來的資料庫找出正確的資料，再寫回 prod 的資料庫。這樣不會影響使用者在備份之後新增或修改的資料。

前端用 revision 同步交易紀錄，沒有新的 revision 就不會收到改正之後的資料。所以改正、補回或刪除交易紀錄時，要替每一筆新增 `DataChangeLog`（見 [data-model.md](data-model.md) 的「交易紀錄的變動」），並且跟寫回的資料在同一個 transaction 裡寫入。改正證券的名稱時，也要替這檔證券的每一筆交易紀錄新增 `DataChangeLog`。

股票收盤價與收盤指數不用從備份還原，用回補資料的 command 重新抓取就好（見 [deployment.md](deployment.md) 的「回補資料」）。

### 還原整個資料庫

Prod 的資料庫不能用時（例如資料庫讀不到、EC2 故障或被入侵），開發者要還原整個資料庫。還原期間要停止 `api-server`、`scheduler` 與 `backup` 這三個 container，避免使用者與 cron job 寫入資料，也避免還原完成之前就執行定時備份。部署流程會啟動全部的 container，所以還原期間也不能部署。

還原出來的資料庫會回到備份的時間點，但後端的程式、使用者的瀏覽器與綠界不會。啟動這三個 container 之前，要先完成以下步驟：

- 執行 migration，讓資料庫的結構符合現在部署的後端。
- 刪除所有的 `RefreshToken`，讓所有使用者重新登入，原因如下：
  - 備份之後才失效的 refresh token，還原之後會變回有效。
  - 瀏覽器裡的交易紀錄可能跟還原之後的資料庫不同，而前端只會向後端讀取有變動的部分（見 [frontend-data.md](frontend-data.md) 的「交易紀錄的同步」）。登入失效時，前端會清除瀏覽器裡的交易紀錄（ACCT-R17），重新登入之後再讀取全部的紀錄。
- 重做開發者在備份之後做過的這些修改：
  - 刪除帳號。
  - 新增或移除 superuser。
  - 新增或移除白名單裡的使用者。
- 對照綠界的訂單，補上備份之後的付款紀錄與停止自動續訂的紀錄。如果沒有先補上付款紀錄，已經付款的使用者會變回 Free 方案，還能再訂閱一次，結果被重複扣款。
- 如果訂單的使用者不在還原出來的資料庫裡，就在綠界終止定期扣款並退款。這位使用者在備份之後才註冊，重新登入時會得到新的使用者 ID，所以不能補上付款紀錄。

啟動這三個 container 之後，用回補資料的 command 補上備份之後的股票收盤價與收盤指數（見 [deployment.md](deployment.md) 的「回補資料」）。這個 command 不會補上股票的目前價格，所以在交易時段以外還原時，目前價格要等到下一個交易時段才會更新。

除了上面補上的資料，使用者在備份之後新增的資料會消失，修改或刪除過的資料則會變回備份時的樣子。

### 還原演練

備份成功，不代表可以還原。例如公鑰填錯，或 EC2 上的 B2 key 不能下載備份時，備份仍然會成功。所以以下任何一項改變之後，開發者都要演練一次，也就是重新備份，再把這份備份還原到新的空資料庫：

- 備份與還原的腳本。
- Rclone。
- 加密用的公鑰與私鑰，以及 B2 的 key。
- PostgreSQL 的大版本。
- `backup` 的 image 用的 Debian 版本，因為加密與解密用的 age 也會跟著換。

演練會增加 prod 資料庫的負擔，所以要在交易時段以外進行。確認備份可以用之後，刪除演練用的資料庫。
