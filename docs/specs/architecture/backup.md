# 資料庫備份

## 備份的流程

```mermaid
flowchart LR
  scheduler("scheduler<br/>每 4 小時") --> command("back_up_database")
  deploy("部署流程<br/>執行 migration 之前") --> command
  command -->|上傳加密的備份| b2[("Backblaze B2")]
  command -->|上傳之後回報成功| healthchecks("Healthchecks.io")
  healthchecks -->|超過 9 小時沒有收到回報| telegram("開發者的 Telegram")
```

後端的 management command `back_up_database` 用 `pg_dump` 匯出整個資料庫，加密之後上傳到 Backblaze B2（以下簡稱 B2）。每一份都是完整的備份，還原時只需要其中一份。

> 設計理由：由 scheduler 執行備份，因為備份的程式會跟著後端一起部署，失敗時也用現有的方式通知開發者。用 EC2 的 systemd timer 執行的話，systemd 的設定不會跟著部署更新。另外開一個備份用的 container，就要多維護一個 image，或讓別人做好的 image 讀到資料庫的密碼。完整討論見 [0032](../../plans/archive/0032-database-backup.md)。

這個 command 要遵守以下規則：

- 沒有加密的資料不能寫進磁碟，所以 `pg_dump` 的輸出要直接交給加密的程式。
- `pg_dump` 與加密的程式都成功結束之後，才能開始上傳。邊匯出邊上傳的話，`pg_dump` 中途失敗時會留下不完整的備份，而 EC2 上的 key 不能刪除它。
- 用一個 request 上傳整份備份，不用 multipart upload，因為 multipart upload 中斷時會在 B2 留下檔案的片段，而照保留期間刪除備份的 lifecycle rule 不會刪除這些片段。
- 匯出、加密或上傳失敗時，exit code 不能是 0，scheduler 才會通知開發者，部署流程才會在執行 migration 之前停止（見 [deployment.md](deployment.md)）。
- 備份上傳之後，回報 Healthchecks.io 失敗時，exit code 仍然是 0，因為備份已經存好了：
  - 連不上 Healthchecks.io 時記 WARNING，因為下一次備份時會再回報。
  - Healthchecks.io 回應 check 不存在時記 ERROR，因為之後沒有新的備份時，Healthchecks.io 也不會通知開發者。帳號超過一年沒有登入時，Healthchecks.io 會關閉帳號，check 也會跟著消失。這時 Healthchecks.io 仍然回 200，所以要看 response body 才能判斷。

只有 prod 的 scheduler 會執行備份的 cron job。開發者在 dev 環境手動執行 `back_up_database` 時，要用另外的 bucket、key 與 Healthchecks.io 的 check，否則 dev 的備份會混進 prod 的備份，prod 的備份停止時，Healthchecks.io 也可能因為收到 dev 的回報而沒有通知開發者。

`api-server` image 裡的 `pg_dump` 要跟 `db` 的 PostgreSQL 是同一個 major version，升級 PostgreSQL 時要一起改。`pg_dump` 不能匯出比自己新的 PostgreSQL，比較新的 `pg_dump` 匯出的備份，也不保證能還原到舊版的 PostgreSQL。

### 備份的頻率

一份備份約 17 MB，每 4 小時備份一次並保留 35 天，總共約 3.6 GB。改變頻率或保留期間時，全部的備份要放得進 B2 免費的 10 GB，並留下資料成長的空間。

> 設計理由：沒有採用以下做法：
>
> - 每天備份一次：資料庫故障時，最多會遺失一天的交易紀錄，而使用者不一定會發現少了哪幾筆。
> - 每小時備份一次：10 GB 最多只能保留 24 天的備份。程式改錯資料時，使用者可能要幾個星期才會發現，所以保留得久一點比較重要。
> - 持續封存 WAL（例如用 WAL-G 或 pgBackRest）：可以還原到任何一個時間點，EC2 故障時也只會遺失幾分鐘的資料，但是封存失敗時，PostgreSQL 會把還沒封存的 WAL 留在磁碟上。Prod 平常一天就產生約 400 MB 的 WAL，磁碟寫滿之後資料庫就不能寫入。
>
> 完整討論見 [0032](../../plans/archive/0032-database-backup.md)。

## 備份存在哪裡

備份存在 B2 的 private bucket。B2 的帳號、bucket 與 key 不是由 repo 裡的檔案設定，建立的步驟寫在 [`docs/guides/operations.md`](../../guides/operations.md)，設定時要符合以下規則：

- B2 的帳號不綁定付款方式，並且在 B2 的「Caps & Alerts」限制儲存空間的費用，讓用量不能超過免費的 10 GB。
- EC2 上的 key 只有上傳到這個 bucket 的權限（`writeFiles`），所以有人入侵 EC2 時，也不能用這個 key 讀取或刪除備份。
- Bucket 開啟 Object Lock，用 governance mode，每一份備份上傳之後 30 天內都不能刪除。

> 設計理由：Object Lock 不用 compliance mode，因為 compliance mode 的備份在到期之前，連開發者也不能刪除。有人用 EC2 上的 key 上傳大量的檔案、佔滿 10 GB 時，開發者要能馬上刪除這些檔案，備份才能繼續。

### 選擇 Backblaze B2 的理由

> 設計理由：備份不能產生費用，過期時要真的刪除，還沒過期時，入侵 EC2 的人也不能刪除。以下服務各有做不到的地方，所以沒有採用：
>
> - Amazon S3：只有帳號建立之後的前 12 個月有免費額度，而且備份跟 EC2 在同一個 AWS 帳號裡，AWS 帳號出問題時，資料庫與備份會一起遺失。
> - Cloudflare R2：同樣有 10 GB 的免費額度，但超過之後就開始收費，文件上找不到費用上限的設定，也沒有只能上傳的 key。
> - GitHub 的 private repo：Git 會保留每一份刪掉的檔案，所以過期的備份不會真的刪除，GitHub 的文件也說明 Git 不是備份工具。
>
> 完整討論見 [0032](../../plans/archive/0032-database-backup.md)。

## 加密

備份用 [age](https://github.com/FiloSottile/age) 的公鑰加密，EC2 上只有公鑰。私鑰由開發者保管，不能放在 EC2、GitHub 或 B2，所以有人登入 B2 的帳號時，也讀不到使用者的資料。

私鑰遺失之後，備份都不能還原，所以私鑰要存在兩個不同的地方。更換 key pair 之後，舊的私鑰還要再保留 35 天，因為更換之前的備份只能用舊的私鑰解密。

## 保留期間

每一份備份最多保留 35 天，已經刪除的帳號在備份裡的資料，也會在 35 天內跟著刪除。Bucket 的 lifecycle rule 在上傳 31 天之後隱藏備份，再過 1 天刪除，剩下的幾天是留給 B2 執行 lifecycle rule 的時間，因為 B2 一天只執行一次。

- 隱私權政策也寫了 35 天，所以改變保留期間時，要一起改 lifecycle rule、Object Lock 的天數與隱私權政策。
- Object Lock 的天數要比 lifecycle rule 的天數少，因為 B2 不會刪除還在鎖定期間的備份。
- 不要在 B2 以外的地方長期保存備份，因為 lifecycle rule 不會刪除那些備份。
- 為了練習還原或查資料而下載的備份，以及從備份還原出來的資料庫，用完之後都要刪除。

> 設計理由：執行 migration 之前的備份也存到 B2，不在 EC2 上只留最近幾份，因為依份數刪除的話，不能保證備份在 35 天內刪除。都存到 B2，也只需要維護一種備份與一種還原的步驟。完整討論見 [0032](../../plans/archive/0032-database-backup.md)。

## 沒有新的備份時通知開發者

Healthchecks.io 超過 9 小時沒有收到備份成功的回報時，用 Telegram 通知開發者。EC2 故障、scheduler 停止，或 cron job 沒有執行時，後端自己不會通知（見 [logging.md](logging.md) 的「錯誤通知」），所以要由 EC2 以外的服務檢查。

9 小時表示連續兩次都沒有備份成功。部署時重啟 scheduler 可能會讓一次備份中斷，但 4 小時後就會再備份一次，所以只少一次時不用通知。

> 設計理由：不用 GitHub Actions 的 cron job 檢查 B2 上最新的備份，因為 public repo 超過 60 天沒有活動時，GitHub 會停用 cron job，而且 GitHub 要多存一個能讀取 bucket 的 key。用 Cloudflare Worker 的 cron job 檢查，同樣要多存這個 key，還要多部署一個 Worker。完整討論見 [0032](../../plans/archive/0032-database-backup.md)。

## 還原

還原的步驟寫在 [`docs/guides/operations.md`](../../guides/operations.md)。因為私鑰不能放在 EC2，所以還原 prod 的資料時，要在開發者的電腦解密，再把解密的結果直接傳給 EC2 上的 `pg_restore`。

以下情況要從 B2 下載一份備份，在本機實際還原一次，確認備份可以用：

- 第一次設定好備份之後。
- 更換 age 的 key pair 之後。
- 修改 `back_up_database` 或升級 PostgreSQL 的 major version，並且部署之後。

### 還原整個資料庫

Prod 的資料庫會回到備份的時間點，但後端的程式、前端與外部服務不會，所以要遵守以下規則：

- 啟動 `api-server` 與 `scheduler` 之前，先執行 migration，讓資料庫的結構符合現在部署的後端。如果是因為 migration 改錯資料才要還原，就先部署已經修正 migration 的 commit。
- 有些資料由前端用 revision 同步，後端在還原之後產生的 revision，要比還原之前的都大（見 [frontend-data.md](frontend-data.md) 的「交易紀錄的同步」）。
- 開發者要補上備份之後的這些變動：
  - 使用者付款或停止自動續訂：對照綠界的特店後台補上。
  - 開發者刪除的帳號：再刪除一次。
  - 股票收盤價與大盤的收盤指數：用回補資料的 command 補上（見 [deployment.md](deployment.md) 的「回補資料」）。

### 只還原部分資料

把備份還原到另一個資料庫，再把需要的資料寫回 prod 的資料庫。有些資料由前端用 revision 同步，寫回這些資料時要一起產生新的 revision，否則前端不會收到改正之後的資料：

- 交易紀錄：在同一個 transaction 裡，替每一筆改正、補回或刪除的紀錄新增 `DataChangeLog`。
- 收盤指數：用 `_store_market_index_closes` 寫入（見 [frontend-data.md](frontend-data.md) 的「歷史收盤指數的同步」）。
