---
id: "0032"
title: database-backup
status: done
specs:
  - docs/specs/architecture.md
  - docs/specs/architecture/backup.md
  - docs/specs/architecture/deployment.md
  - docs/specs/architecture/logging.md
  - docs/specs/capabilities/market-data.md
depends_on: []
---

# 0032 資料庫備份

## 目標

Prod 的資料庫每 6 小時備份一次，加密之後存到 Backblaze B2（以下簡稱 B2），並且做到以下幾點：

- EC2、資料庫或 AWS 帳號出問題時，開發者可以用 B2 上的備份還原資料庫，最多遺失約 6 小時的資料。還原時不用把使用者的資料下載到自己的電腦。
- 登入 B2 的人不能讀取備份的內容。
- 入侵 EC2 的人不能在備份上傳之後的 14 天內刪除備份。
- 入侵 EC2 的人不能解密備份，除非開發者在 EC2 被入侵之後輸入過私鑰。
- 每份備份保留約 15 天後自動刪除。
- 備份時不會讓 API 變慢。
- EC2 重新開機之後會自動繼續備份。
- 沒有新的備份時，開發者會收到 Telegram 通知。
- 用到的服務都在免費額度內。

## 範圍

下面的「現有的備份程式」指的是現在在 EC2 上執行、不在這個 repo 裡的那支程式，「現有的備份」指的是它存下來的備份。

- 新增 `backup` container 與它的 image，照 [backup.md](../specs/architecture/backup.md) 定時備份資料庫，把備份存到 B2。這個 image 也包含還原備份的程式。Build、push、pull image 的 script 與 GitHub Actions 的 workflow 也要加上這個 image。
- 新增 Cloudflare Worker `backup-monitor`，沒有新的備份時用 Telegram 通知開發者。
- `scripts/prod/deploy.sh` 在執行 migration 之前改用 `backup` container 備份，不再把備份存在 `~/deploy-backups/`。
- 隱私權政策的「個人資料之保存期間」加上備份的保留期間，條文見「做法要點」。
- `make test` 與 PR 的檢查涵蓋 `backup` container 與 `backup-monitor` 的程式。
- `docs/guides/development.md` 的目錄表加上新的目錄。
- `docs/guides/operations.md`：
  - 新增設定 B2、`age` 與 `backup-monitor` 的步驟。
  - 新增還原的步驟，分成還原整個資料庫，以及只還原部分資料。
  - 修改「One-Time Setup」：
    - 加上建立 `.env.backup` 的步驟，包括換到新的 EC2 時要換掉 B2 的 key。
    - 把匯入 `backup.sql` 的步驟換成還原 B2 的備份，而且還原之後才啟動 `api-server`、`scheduler` 與 `backup`。
  - 刪除「Restoring a Pre-Deploy Backup」。
- 確認 B2 上的備份可以還原之後，停掉現有的備份程式，並刪除現有的備份，順序見「做法要點」。

### 刻意不做的事

- 備份 Redis。Redis 裡的資料遺失之後都能重新產生，所以不需要備份。
- 自動定期還原備份。自動測試會完整執行一次從備份到還原的流程，backup.md 也規定了什麼時候要手動做一次還原演練。
- 檢查後端是否正常的外部監控，留在 roadmap 的「Prod 出問題時的通知」。
- 換主機的完整流程。這份 plan 只處理怎麼備份與還原資料，換主機要做的其他事，留在 roadmap 的「Prod 換到更便宜、離使用者更近的主機」。
- EC2 被入侵時的完整處理流程。backup.md 只規定還原之前要做好哪些準備。怎麼找出並修補入侵者利用的漏洞，要看當時的情況才能決定，所以不事先寫成步驟。

## 決策

### 備份存在哪裡

- 選項：
  1. Cloudflare R2。
  2. Backblaze B2。
  3. Amazon S3。
  4. GitHub 的 private repo。
- 取捨：
  - 選 1 不用註冊新的服務，但是要綁定付款方式才能啟用，超過 10 GB 就會收費，也不能設定用量的上限。
  - 選 2 不用綁定付款方式，也可以設定儲存空間的費用上限，但是要多管理一個服務的帳號。B2 沒有亞洲的 region，不過一份備份只有約 17 MB，距離不影響使用。
  - 選 3 要收費，一個月約 0.03 美元（新加坡 region 每 GB 0.025 美元），而且備份跟 EC2 在同一個 AWS 帳號裡。
  - 選 4 不能照保留期間刪除備份，除非每次都改寫 Git 的歷史。
- 結論：選 2。雖然要多管理一個帳號，但是不會意外產生費用。

### 備份的方式與頻率

- 選項：
  1. 每 6 小時用 `pg_dump` 做完整的備份。
  2. 每天做一次完整的備份。
  3. 持續封存 WAL，可以還原到任何一個時間點。
- 取捨：
  - 選 1 最多遺失約 6 小時的資料，一天的備份約 70 MB。
  - 選 2 一天的備份只有約 17 MB，但資料庫故障時最多會遺失一天的資料。
  - 選 3 遺失的資料最少，但封存失敗時 WAL 會寫滿 EC2 的磁碟，讓資料庫不能寫入。
- 結論：選 1。EC2 的磁碟很少故障，所以不值得為了少遺失幾小時的資料，讓資料庫多一種停止運作的原因。

### 由誰執行備份

- 選項：
  1. 專門備份的 container，image 以 `db` 使用的 PostgreSQL image 為基礎。
  2. Scheduler 執行後端的 management command。
  3. EC2 的 systemd timer。
- 取捨：
  - 選 1 可以只限制備份使用的 CPU 與記憶體，`pg_dump` 直接用 PostgreSQL image 裡的版本，後端的 container 也拿不到 B2 的 key。代價是多一個 image，備份的時間也不能跟其他 cron job 一起寫在 `scheduler/jobs.py`。
  - 選 2 的 cron job 失敗時會用現有的方式通知開發者，但是不能只限制備份使用的資源，因為限制 scheduler 的 container 時，其他 cron job 也會受到影響。後端的 image 也要另外安裝跟資料庫同一個版本的 `pg_dump`。
  - 選 3 的 systemd 設定不會跟著部署更新。
- 結論：選 1。Worker 會直接檢查 B2 上有沒有新的備份，所以不需要選 2 的失敗通知。

### Migration 前的備份

- 選項：
  1. 跟定時備份一樣存到 B2。
  2. 照現在的做法存在 EC2 上，只留最近 3 份。
- 取捨：
  - 選 1 時，如果 B2 故障，有 migration 的部署會失敗，要等 B2 恢復。
  - 選 2 依份數刪除，不能保證備份在 15 天之後刪除，跟隱私權政策不符。
- 結論：選 1。B2 很少故障，而且只需要維護一種備份與一種還原的步驟。

### 備份要不要加密

- 選項：
  1. 上傳之前用 `age` 的公鑰加密，私鑰由開發者保管。
  2. 只用 B2 的伺服器端加密。
- 取捨：
  - 選 1 時，如果開發者遺失私鑰，所有備份都不能還原。
  - 選 2 時，登入 B2 帳號的人就能讀取全部使用者的資料，因為 B2 會在下載時解密。
- 結論：選 1。私鑰除了存在密碼管理器，還要離線保存一份，降低遺失的風險。

### 在哪裡解密備份

以下的「B2 key」指 EC2 上用來存取 B2 的 key。

- 選項：
  1. 在 EC2 上解密，開發者還原時才輸入私鑰。B2 key 可以下載備份。
  2. 在 EC2 上解密，私鑰一直放在 EC2 上。B2 key 可以下載備份。
  3. 在開發者的電腦解密。B2 key 只能上傳備份。
- 取捨：
  - 選 1 時，入侵者就算拿到 B2 key，也只能下載加密的備份。代價是開發者每次還原都要輸入私鑰，而且輸入時如果 EC2 已經被入侵，私鑰就可能外洩。
  - 選 2 時，入侵者會同時拿到私鑰與 B2 key。就算不能再進入 EC2，也能繼續從外部下載並解密新的備份，直到開發者換掉 B2 key 為止。
  - 選 3 時，全部使用者的資料會出現在開發者的電腦，多一個可能外洩的地方。還原時的手動步驟也比較多，緊急時容易出錯。
- 結論：選 1。私鑰只有在還原時才會出現在 EC2 上，外洩的機會比選 2 小。開發者也很少需要還原備份，所以每次多輸入私鑰的影響不大。

### 怎麼防止入侵者提早刪除備份

EC2 上的 key 沒有刪除的權限，但是可以隱藏備份，而 lifecycle rule 會刪除隱藏的備份。B2 從備份隱藏的時候開始計算天數。

- 選項：
  1. Lifecycle rule 在備份隱藏 14 天之後才刪除。
  2. Lifecycle rule 在備份隱藏 1 天之後刪除，再用 B2 的 Object Lock 鎖住備份 14 天。
- 取捨：
  - 選 1 時，入侵者隱藏備份之後，備份還會再保留 14 天，所以只要設定 lifecycle rule。但是上傳超過 1 天的備份都是隱藏的，列出時要多加一個參數。
  - 選 2 時，入侵者隱藏備份之後，lifecycle rule 要等 Object Lock 到期才能刪除備份。就算權限設錯，讓 EC2 上的 key 可以刪除備份，備份也不會提早刪除。但是要多設定與測試一個功能。
- 結論：選 1。兩種做法都能讓備份至少保留 14 天，選 1 比較簡單。

### 怎麼發現備份停止了

- 選項：
  1. Cloudflare Worker 的 cron job 檢查 B2 上最新的備份，沒有新的備份時用 Telegram 通知開發者。
  2. 備份失敗時，由 EC2 上的程式用 Telegram 通知開發者。
  3. 備份的程式每次成功後回報 Healthchecks.io，Healthchecks.io 太久沒有收到回報時通知開發者。
  4. GitHub Actions 的 cron job 檢查 B2 上最新的備份。
- 取捨：
  - 選 1 要多部署一個 Worker，並在 Cloudflare 存 Telegram bot 的 token 與一個只能列出檔案的 B2 key。
  - 選 2 不用新增任何東西，但是 EC2 故障或備份的程式停止時，沒有程式可以送出通知。
  - 選 3 要多依賴一個服務，而且不能確認備份真的在 B2 上。
  - 選 4 不用多部署一個 Worker，但是 public repo 超過 60 天沒有活動時，GitHub 會停用 cron job，之後就沒有程式檢查備份。
- 結論：選 1。Worker 直接檢查 B2 上的檔案，也不會因為 repo 沒有活動而停止。

## 做法要點

### 開發者在 Merge 之前要完成的設定

EC2 上缺少 `backup` container 的環境變數時，部署會失敗，所以實作時先把詳細的步驟寫進 `docs/guides/operations.md`，再請開發者在 merge 之前完成以下設定：

- B2：照 backup.md 的「備份存在哪裡」與「保留期間」設定帳號、bucket 與兩個 key。
  - Region 選 US West，因為從台灣連線實測，它的延遲最低（約 150 ms）。Region 註冊之後就不能改。
  - 用 B2 的 CLI 建立 key，因為 B2 的網頁只能選唯讀、唯寫或讀寫，不能指定個別的權限。
- `age`：
  - 產生 key pair。
  - 把私鑰存在密碼管理器。
  - 另外離線保存一份私鑰。
  - 用 `age-keygen -y` 從兩份私鑰各算出公鑰。
  - 確認算出來的公鑰都跟原本的公鑰相同。
- Telegram：建立備份專用的 topic。
- EC2：
  - 把 EC2 用的 B2 key 與 `age` 的公鑰寫進 `.env.backup`。
  - 把 `.env.backup` 的權限設成 600。

### 費用

| 項目 | 預計用量 | 免費額度 |
| --- | --- | --- |
| B2 的儲存空間 | 約 1 GB | 10 GB |
| B2 的 API | 一天約 20 次 | 上傳、列出與下載檔案的 request 都不收費 |
| B2 的下載流量 | 只有還原時會下載，一份約 17 MB | 每個月約 3 GB（平均儲存量的 3 倍） |
| Worker 的 cron job | 1 個 | 整個帳號 5 個 |
| EC2 傳到網際網路的流量 | 一個月增加約 2 GB | 一個月 100 GB，整個 AWS 帳號共用 |

- Prod 的 EC2 從 2026-11-25 到 2027-01-01 總共只傳出 1.8 GB，所以加上備份之後仍然遠低於 100 GB。
- B2 帳號沒有綁定付款方式，所以不會產生費用。
- B2 的用量超過 10 GB 時，預期 B2 會拒絕上傳，開發者會收到沒有新備份的通知。B2 的文件沒有寫沒有綁定付款方式的帳號會怎樣，開發者決定不實測。
- 有人拿到 EC2 上的 key 並上傳大量的檔案時，可能會用完 10 GB。`docs/guides/operations.md` 要寫這時怎麼處理：登入 B2 刪除這個 key 與那些檔案，再建立新的 key。

### 對 EC2 的負擔

- `backup` container 的上限先設成 0.25 個 CPU、128 MB 記憶體，上傳的速度限制在每秒 1 MB，部署之後再依 prod 的情況調整。
- 在開發者的電腦用 prod 的備份實測，限制成 0.25 個 CPU 時，匯出與加密花費的時間從 1 秒變成 4 秒，記憶體最多用到約 40 MB。Prod 的 CPU 比較慢，所以時間會更長。
- 備份的時限先設成 5 分鐘。一次備份預計不到 1 分鐘，而部署流程也要等備份完成，所以時限不能太長。
- `pg_dump` 用 `zstd` 壓縮。在 prod 實測，不限制 CPU 時，用 `zstd` 花 1.8 秒，用預設的 `gzip` 花 4.2 秒，備份都是約 17 MB。

### `backup` Container

- `age` 用 Debian 的套件，`rclone` 從官方的 image 複製到 `backup` 的 image。不能用 Debian 的 `rclone` 1.60.1，因為 B2 的 CLI 建立的 key 只能搭配 B2 第 4 版的 API 使用，而 `rclone` 從 1.73.0 開始才支援。
- 備份的程式要遵守以下規則。這些規則只跟備份的程式有關，所以實作時寫成程式裡的註解，不寫進 backup.md。
  - 沒有加密的資料不能寫進磁碟，所以 `pg_dump` 的輸出要直接交給加密的程式。
  - `pg_dump` 與加密的程式都成功結束之後，才能開始上傳。邊匯出邊上傳的話，`pg_dump` 中途失敗時會留下不完整的備份。EC2 上的 key 不能刪除這份備份，`backup-monitor` 也會把它當成新的備份。
  - 匯出、加密或上傳失敗時，exit code 不能是 0，部署流程才會在執行 migration 之前停止。
  - 輸出與錯誤訊息不能有 B2 的 key，因為部署流程執行備份時，這些內容會出現在公開的 GitHub Actions log。
- 用 `rclone` 限制上傳的速度。
- `rclone` 用 `b2` backend，不用 B2 的 S3 相容 API，因為 S3 相容 API 還需要 `listAllBucketNames` 權限。
- 還原的程式從 stdin 讀取私鑰，不從參數或環境變數讀取，否則私鑰會留在 shell 的歷史紀錄或 container 的設定裡。用 Debian 的 `age` 1.1.1 實測，可以用 Bash 的 process substitution 把 stdin 傳給 `age`，不用寫成檔案。
- 還原用的 container 不要配置 TTY（`docker compose run` 要加 `-T`），否則貼上的私鑰會出現在 container 的輸出，也會寫進 log。
- 還原時把 `rclone cat`、`age -d` 與 `pg_restore` 用 pipe 接起來。實測時，如果備份不完整、私鑰錯誤或找不到備份，還原的程式都會回報失敗。
- 還原與備份的程式用相同的 CPU 與記憶體上限。在開發者的電腦用 prod 的備份實測，在 0.25 個 CPU、128 MB 記憶體的上限內，還原一份備份約 3 秒。
- B2 的 key 寫在 `.env.backup`，只有備份與還原用的 container 會讀這個檔案。不能寫在 `.env`，否則 `api-server`、`scheduler` 與 `db` 也會拿到 B2 的 key，因為 `compose.prod.yaml` 用 `env_file` 把整個 `.env` 傳給這三個 container。
- 把 `.env.backup` 加進 `.gitignore`，因為 repo 是公開的。
- 刪掉 `.gitignore` 裡的 `Backup*/`。這條規則是給 Visual Studio 用的，但是在 macOS 上也會忽略 `backup-monitor/` 這類名稱以 `backup` 開頭的目錄，新增的檔案就不會進到 commit。
- 新增 `example.env.backup`，列出需要的環境變數。
- 自動測試把 `rclone` 的目的地換成本機的目錄，用測試的資料完整執行一次從備份到還原的流程。

### `backup-monitor`

- 用 Workers Builds 連接 GitHub 的 repo，push 到 `main` 時自動部署，跟 Cloudflare Pages 部署前端的方式一樣。
- `deploy-backend.yaml` 的 `paths-ignore` 要加上 `backup-monitor/`，因為只改到 `backup-monitor` 時不用部署後端。
- 用 B2 的 `b2_list_file_names` 列出沒有隱藏的備份，key 只需要 `listFiles` 權限。API 要用第 4 版，原因跟 `rclone` 的版本一樣。
- 備份上傳 1 天之後就會隱藏，所以備份停止之後，Worker 會列不到任何備份。這時也要通知開發者，而且自動測試要包含這種情況。
- 關掉 Worker 的 `workers.dev` 網址，因為 Worker 不需要接收 request。
- 測試與 lint 盡量加進 `lint-and-test.yaml` 既有的 job。如果新增了 job，要請開發者把它加進 `main` 的 ruleset，否則這個 job 失敗時 PR 仍然可以 merge。

### Merge 之前要實測的事

先建立測試用的 bucket 與 key，等下一節的事也確認完再刪除。結果跟 backup.md 不同時，照 sdd skill 的 `references/implement.md` 處理。

- `rclone` 可以用 EC2 上的 key 上傳、列出、下載與隱藏備份，但不能刪除備份。
- 備份被隱藏之後，還原的程式仍然可以用 EC2 上的 key 還原這份備份。
- 用相同的檔名上傳另一份備份之後，還原的程式仍然可以用 EC2 上的 key 還原先上傳的那一份。
- 「Caps & Alerts」的儲存空間費用上限可以設成 0 美元，而且設定之後仍然可以上傳。
- `backup-monitor` 可以用 Worker 的 key（只有 `listFiles` 權限）列出備份，但不能下載備份。
- `backup-monitor` 可以把通知送到指定的 topic。

### Merge 之後要確認的事

Lifecycle rule 從備份隱藏的時候開始計算刪除的時間。測試時把 lifecycle rule 設成上傳 1 天之後隱藏，隱藏 2 天之後刪除，備份應該會在第 3 到 5 天之間刪除。

這項不用在 merge 之前確認，因為 prod 的備份大約兩週之後才會開始刪除，在那之前就會有結果。結果跟預期不同時，調整 bucket 的 lifecycle rule。確認之後，再刪除現有的備份，以及測試用的 bucket 與 key。

### 還原的步驟

`docs/guides/operations.md` 的還原步驟照 backup.md 的「還原」寫，另外注意以下幾點：

- 用 `rclone` 列出備份時要加 `--b2-versions`，否則不會顯示隱藏的備份。
- EC2 被入侵時，入侵者可以用相同的檔名上傳假的備份，也可以偽造 `rclone` 顯示的檔名與時間，所以要照以下步驟指定備份：
  1. 呼叫 B2 的 API `b2_list_file_versions`。
  2. 用回傳的 `uploadTimestamp` 找出入侵之前上傳的備份。
  3. 把 `uploadTimestamp` 換算成 UTC 時間。
  4. 還原時加上 `--b2-versions`。如果這份備份已經被隱藏或覆蓋，還要在輸入的檔名裡加上這個時間，例如 `example.age` 要寫成 `example-v2027-01-01-023012-345.age`。還沒有被隱藏或覆蓋的備份只能寫原本的檔名，加上時間的話 `rclone` 會找不到。

  用 `rclone` 1.76.1 實測，`rclone` 會找出上傳時間跟檔名裡的時間完全相同的備份。如果只寫原本的檔名，`rclone` 會下載最新的那一份。
- 用 `pg_restore --exit-on-error` 還原。

只還原部分資料的步驟如下：

1. 在同一個 PostgreSQL 裡另外建立一個資料庫。
2. 把備份還原到新建立的資料庫。
3. 用 `manage.py shell` 把正確的資料寫回 prod 的資料庫。改到交易紀錄時，要用 `append_data_change_log` 新增 `DataChangeLog`。
4. 確認資料庫的名稱是新建立的那一個，再刪除它。

還原整個資料庫時，要注意以下幾點：

- 一律還原到新的空 volume，這樣不管有沒有換 EC2，都用同一套步驟。
- 沒有換 EC2 時，`db` 原本的 volume 會換成空的，所以要先複製一份。確認還原出來的資料都沒問題之後，才能刪除複製的那一份。
- 補上付款紀錄時，用綠界的[查詢訂單](https://developers.ecpay.com.tw/2890/) API 回傳的 `CustomField1` 找出是誰付的款。後端建立訂單時，會把使用者的 ID 存在這個欄位。
- 用 `correct_securities_history` 與 `correct_market_indices_history` 回補收盤價與收盤指數時，`--since` 填備份的日期。如果更早的資料也有錯，就填更早的日期。

還原的步驟寫進 `docs/guides/operations.md` 之後，在 dev 環境照步驟各做一次「只還原部分資料」與「還原整個資料庫」，過程中不用修改步驟才算通過。

規劃時已經實測過怎麼寫回部分資料、怎麼換成新的 volume，以及還原整個資料庫時要怎麼修改資料，但是還沒有實測跟 B2 與綠界有關的步驟。

### 隱私權政策的條文

「個人資料之保存期間」的第一段後面加上這一段，並更新「最後更新日期」：

> 本網站會定期備份資料庫，每份備份保留約 15 天後自動刪除。您的帳號刪除之後，備份中的帳號資料也會隨著備份到期而刪除。

### 換到 B2 的順序

以下步驟由開發者執行，實作時要寫進 PR 內文。

Merge 之前：

1. 完成「開發者在 Merge 之前要完成的設定」。
2. 用 `wrangler` 從這個分支手動部署 `backup-monitor`。
3. 把只有 `listFiles` 權限的 B2 key、Telegram bot 的 token、chat ID 與備份專用 topic 的 ID 存成 `backup-monitor` 的 secret。
4. 等 `backup-monitor` 檢查一次。這時 B2 上還沒有備份，所以應該會收到 Telegram 通知。

Merge 之後，先確認新的備份可以用：

1. 在 Workers Builds 連接 GitHub 的 repo。
2. 在 prod 手動執行一次備份，同時測量 API 的回應時間。
3. 在交易時段以外，照 `docs/guides/operations.md` 在 EC2 上還原這份備份。私鑰從密碼管理器複製，才能確認保存的私鑰可以用。
4. 比對每個 table 在 prod 的資料庫與還原出來的資料庫裡各有幾筆資料。
5. 刪除還原出來的資料庫。
6. 等定時備份成功一次之後，停掉現有的備份程式。

接著處理現有的備份，未滿 15 天的先留在 EC2 上，到期再刪除：

1. 把未滿 15 天的備份移到 EC2 上的 `~/old-backups/`，包括 `~/deploy-backups/` 裡的。要用 `mv` 移動，檔案的修改時間才不會改變。
2. 在 EC2 的 crontab 加上一行，每天執行 `find ~/old-backups -type f -mtime +14 -delete`。實測時，這個指令只會刪除滿 15 天的檔案。
3. 以下東西刪除之後不能復原。確認定時備份成功過、B2 上的備份可以還原，而且 B2 會照預期自動刪除備份之後，再刪除：
   - 現有的備份，包括每一個地方的副本，但是保留 `~/old-backups/`。
   - `~/deploy-backups/`。
   - 現有的備份程式與它使用的 key。
4. 大約 15 天之後，確認 `~/old-backups/` 已經沒有檔案。
5. 刪除 `~/old-backups/`。
6. 刪除 crontab 裡的那一行。

Repo 是公開的，所以現有的備份有哪些副本、要刪除哪個 key，只能寫在開發者電腦上的 `docs/plans/secret_roadmap.md`。實作時更新這個檔案：

- 「可靠的資料庫備份」小節：刪掉已經完成的內容，並寫上可以刪除 `~/old-backups/` 的日期。開發者刪除這個目錄之後，刪掉整個小節。
- 「加強 Prod 的安全設定」小節：刪掉跟備份有關的前提。
