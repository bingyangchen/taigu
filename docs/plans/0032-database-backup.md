---
id: "0032"
title: database-backup
status: draft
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
    - 加上建立 `.env.backup` 的步驟。
    - 把匯入 `backup.sql` 的步驟換成還原 B2 的備份，而且還原之後才啟動 `api-server`、`scheduler` 與 `backup`。
  - 刪除「Restoring a Pre-Deploy Backup」。
- 確認 B2 上的備份可以還原之後，停掉現有的備份程式，並刪除現有的備份，順序見「做法要點」。

### 刻意不做的事

- 備份 Redis。Redis 裡的資料遺失之後都能重新產生，所以不需要備份。
- 自動定期還原備份。自動測試會完整執行一次從備份到還原的流程，backup.md 也規定了什麼時候要手動還原一次。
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

### Object Lock 使用哪一種模式

- 選項：
  1. Governance mode。
  2. Compliance mode。
- 取捨：
  - 選 1 時，開發者登入 B2 之後可以刪除還鎖著的檔案，但是拿到 B2 帳號的人也可以刪除。
  - 選 2 時，鎖定期間沒有人可以刪除檔案。有人用 EC2 上的 key 上傳大量的檔案占滿 10 GB 時，開發者也不能刪除，所以在那些檔案到期之前，都不能存新的備份。
- 結論：選 1，並開啟兩步驟驗證來保護 B2 帳號。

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

- B2：
  - 註冊帳號，region 選 US West，因為從台灣連線實測，它的延遲最低（約 150 ms）。Region 註冊之後就不能改。
  - 開啟兩步驟驗證。
  - 不要綁定付款方式，並在「Caps & Alerts」把儲存空間的費用上限設成 0 美元。
  - 建立開啟 Object Lock 的 private bucket，預設用 governance mode 鎖住 14 天。
  - 在 bucket 設定 lifecycle rule，上傳 14 天之後隱藏檔案，再過 1 天刪除。
  - 用 B2 的 CLI 建立兩個只能用在這個 bucket 的 key。給 EC2 的 key 有 `listFiles`、`readFiles` 與 `writeFiles` 權限，給 Worker 的 key 只有 `listFiles` 權限。B2 的網頁只能選唯讀、唯寫或讀寫，不能指定個別的權限。
- `age`：
  - 產生 key pair。
  - 把 `AGE-SECRET-KEY-` 開頭的那一行私鑰存在密碼管理器，不要存 `age-keygen` 產生的註解，因為還原的程式只讀取一行。
  - 另外離線保存一份私鑰。
  - 用 `age-keygen -y` 從兩份私鑰各算出公鑰。
  - 確認算出來的兩把公鑰相同。
- Telegram：建立備份專用的 topic。
- EC2：
  - 把給 EC2 的 key 與 `age` 的公鑰寫進 `.env.backup`。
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
- B2 帳號沒有綁定付款方式，所以不會產生費用。用量超過 10 GB 時，B2 會拒絕上傳，開發者會收到沒有新備份的通知。
- 有人拿到 EC2 上的 key 並上傳大量的檔案時，可能會用完 10 GB。`docs/guides/operations.md` 要寫這時怎麼處理：登入 B2 刪除這個 key 與那些檔案，再建立新的 key。

### 對 EC2 的負擔

- `backup` container 的上限先設成 0.25 個 CPU、128 MB 記憶體，上傳的速度限制在每秒 1 MB，部署之後再依 prod 的情況調整。
- 在開發者的電腦用 prod 的備份實測，限制成 0.25 個 CPU 時，匯出與加密花費的時間從 1 秒變成 4 秒，記憶體最多用到約 40 MB。Prod 的 CPU 比較慢，所以時間會更長。
- 備份的時限先設成 5 分鐘。一次備份預計不到 1 分鐘，而部署流程也要等備份完成，所以時限不能太長。
- `pg_dump` 用 `zstd` 壓縮。在 prod 實測，不限制 CPU 時，用 `zstd` 花 1.8 秒，用預設的 `gzip` 花 4.2 秒，備份都是約 17 MB。

### `backup` Container

- 用 Debian 的 `age` 與 `rclone` 套件，兩個都能裝在 `postgres:16.8` 的 image 裡。
- 用 `rclone` 限制上傳的速度。
- `rclone` 用 `b2` backend，不用 B2 的 S3 相容 API，因為 S3 相容 API 還需要 `listAllBucketNames` 權限。
- 還原的程式從 stdin 讀取私鑰，不從參數或環境變數讀取，否則私鑰會留在 shell 的歷史紀錄或 container 的設定裡。用 Debian 的 `age` 1.1.1 實測，可以用 Bash 的 process substitution 把變數裡的私鑰傳給 `age`，不用寫成檔案。
- 用 Bash 的 `read -rs` 讀取私鑰，貼上的私鑰才不會顯示在 terminal 上。
- 把還原用的 container 的 logging driver 設成 `none`，貼上的私鑰才不會寫進 container 的 log。實測時，只用 `read -rs` 還不夠，因為在程式開始讀取之前就貼上的私鑰，仍然會出現在 `docker logs`。
- 還原時把 `rclone cat`、`age -d` 與 `pg_restore` 用 pipe 接起來，其中一個指令失敗時，還原的程式的 exit code 不能是 0。實測時，如果備份只下載到一半，`age` 與 `pg_restore` 都會失敗。
- 還原與備份的程式用相同的 CPU 與記憶體上限。在開發者的電腦用 prod 的備份實測，在 0.25 個 CPU、128 MB 記憶體的上限內，還原一份備份約 3 秒。
- 只有備份與還原用的 container 會讀 `.env.backup`。其他 container 都會讀 `.env`，所以 B2 的 key 不能寫在 `.env`。
- 把 `.env.backup` 加進 `.gitignore`，因為 repo 是公開的。
- 刪掉 `.gitignore` 裡的 `Backup*/`。這條規則是給 Visual Studio 用的，但是在 macOS 上也會忽略 `backup-monitor/` 這類名稱以 `backup` 開頭的目錄，新增的檔案就不會進到 commit。
- 新增 `example.env.backup`，列出需要的環境變數。
- 自動測試把 `rclone` 的目的地換成本機的資料夾，用測試的資料完整執行一次從備份到還原的流程。

### `backup-monitor`

- 用 Workers Builds 連接 GitHub 的 repo，push 到 `main` 時自動部署，跟 Cloudflare Pages 部署前端的方式一樣。
- `deploy-backend.yaml` 的 `paths-ignore` 要加上 `backup-monitor/`，因為只改到 `backup-monitor` 時不用部署後端。
- 用 B2 的 `b2_list_file_names` 列出備份，key 只需要 `listFiles` 權限。
- Cloudflare 的 cron job 用 UTC，所以檢查的時間要換算。
- 關掉 Worker 的 `workers.dev` 網址，因為 Worker 不需要接收 request。
- 測試與 lint 盡量加進 `lint-and-test.yaml` 既有的 job。如果新增了 job，要請開發者把它加進 `main` 的 ruleset，否則這個 job 失敗時 PR 仍然可以 merge。

### Merge 之前要實測的事

先建立測試用的 bucket 與 key，測完之後刪除。結果跟 backup.md 不同時，照 sdd skill 的 `references/implement.md` 處理。

- `rclone` 可以用 EC2 上的 key 上傳、列出與下載備份，但不能刪除備份。
- 用這個 key 隱藏或覆蓋備份之後，原本的備份在 Object Lock 到期之前不會刪除，也還可以下載。
- Lifecycle rule 會刪除 Object Lock 已經到期的備份。在測試用的 bucket 把 Object Lock 設成 1 天，lifecycle rule 設成 1 天後隱藏、再過 1 天刪除，幾天內就能看到結果，也能確認實際上會晚幾天刪除。
- 登入 B2 的開發者可以刪除 Object Lock 還沒到期的檔案。
- 「Caps & Alerts」的儲存空間費用上限可以設成 0 美元，而且設定之後仍然可以上傳。
- `backup-monitor` 可以用 Worker 的 key（只有 `listFiles` 權限）列出備份，但不能下載備份。
- `backup-monitor` 可以把通知送到指定的 topic。

### 還原的步驟

`docs/guides/operations.md` 的還原步驟照 backup.md 的「還原」寫，另外注意以下幾點：

- 說明怎麼看 B2 記錄的上傳時間（`uploadTimestamp`）。不能看 `rclone lsl` 顯示的時間，因為那是上傳的人自己填的修改時間，入侵者可以造假。
- 說明怎麼列出並還原隱藏的備份。有人用 EC2 上的 key 隱藏備份時，B2 的檔案列表預設不會顯示那些備份。
- 用 `pg_restore --exit-on-error` 還原到新的空資料庫。不能用 `pg_restore --clean` 直接還原到正在使用的資料庫，因為實測時，如果備份之後的 migration 新增了 table，而且它的 foreign key 指向備份裡已經有的 table，就會還原失敗。
- 只還原部分資料時，用 `manage.py shell` 寫回交易紀錄，並呼叫 `append_data_change_log`。不能像要刪除的「Restoring a Pre-Deploy Backup」那樣用 `psql` 直接複製資料，因為這樣不會產生新的 revision。
- 還原整個資料庫時：
  - 先在 GitHub 停用「Deploy backend」workflow，還原期間才不會部署。
  - 如果 PostgreSQL 不能啟動，就保留舊的 volume，換成新的 volume 再還原。
  - 執行 migration 與其他 `manage.py` 的 command 時，用環境變數 `DB_NAME` 指定還原出來的資料庫。
  - 用 `_store_market_index_closes` 把全部的收盤指數寫回一次，更新它們的 `revision`。
  - 向綠界[查詢訂單](https://developers.ecpay.com.tw/2890/)，從 `CustomField1` 找出是誰付的款。後端建立訂單時，會把使用者的 ID 存在這個欄位。
  - 先確認兩個資料庫都沒有連線，再用 `ALTER DATABASE ... RENAME TO` 交換它們的名稱，讓後端改用還原出來的資料庫。資料庫還有連線時，PostgreSQL 不允許改名稱。

寫完之後，在 dev 環境照步驟把兩種做法各做一次，過程中不用修改步驟才算通過。規劃時已經用 dev 的資料實測過這兩種做法，但是跟 B2 與綠界有關的步驟還沒有實測。

### 部署流程執行備份時的限制

- 部署流程的 log 是公開的，所以備份的輸出與錯誤訊息都不能有 B2 的 key。
- 部署時多花的備份時間，也要算進 deployment.md 規定的 SSM 執行時限。
- 手動部署比這個 plan 更舊的 commit 時，`compose.prod.yaml` 裡沒有 `backup` container，但是舊的 commit 也不會有還沒套用的 migration，所以部署流程不會執行備份，不用另外處理。

### 隱私權政策的條文

「個人資料之保存期間」的第一段後面加上這一段，並更新「最後更新日期」：

> 本網站會定期備份資料庫，每份備份保留約 15 天後自動刪除。您的帳號刪除之後，備份中的帳號資料也會隨著備份到期而刪除。

條文寫「約」，是因為 B2 一天只執行一次 lifecycle rule，不會剛好在滿 15 天時刪除。

### 換到 B2 的順序

以下步驟由開發者執行，實作時要寫進 PR 內文。

現有的備份也要保留到約滿 15 天。已經超過 15 天的備份直接刪除，其他備份加密之後上傳到暫時的 bucket，到期時由 lifecycle rule 自動刪除。現有的備份不能放進定時備份用的 bucket，因為那個 bucket 的 Object Lock 會再鎖住 14 天，滿 15 天時就不能刪除。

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

接著處理現有的備份：

1. 建立一個暫時的 bucket，不開啟 Object Lock。
2. 建立一個只能用在暫時的 bucket 的 key，權限跟 EC2 上的 key 一樣。
3. 在暫時的 bucket 替 `0/` 到 `13/` 這 14 個資料夾各設定一條 lifecycle rule，讓每個資料夾裡的備份都在約滿 15 天時刪除。資料夾的名稱是備份上傳時已經保留的天數，例如 `5/` 裡的備份在上傳 9 天之後隱藏，再過 1 天刪除。
4. 從現有的備份中選出未滿 15 天的備份。
5. 用 `age` 的公鑰加密這些備份。
6. 把加密的備份上傳到對應的資料夾。已經保留 14 天的備份放在 `13/`，因為 lifecycle rule 從上傳到刪除最短是 2 天。
7. 在交易時段以外，用暫時的 bucket 的 key 在 EC2 上還原其中一份備份，確認備份可以用。
8. 刪除還原出來的資料庫。
9. 以下東西刪除之後不能復原。確認定時備份成功過，而且兩個 bucket 裡的備份都可以還原之後，再刪除：
   - 現有的備份，包括每一個地方的副本，但是保留暫時的 bucket 裡的備份。
   - EC2 上的 `~/deploy-backups/`。
   - 現有的備份程式使用的 key。
10. 上傳大約 17 天之後，確認暫時的 bucket 已經沒有備份，再刪除這個 bucket 與它的 key。

Repo 是公開的，所以現有的備份有哪些副本、要刪除哪個 key，只能寫在開發者電腦上的 `docs/plans/secret_roadmap.md`。實作時更新這個檔案：

- 「可靠的資料庫備份」小節：刪掉已經完成的內容，並寫上可以刪除暫時的 bucket 的日期。開發者刪除這個 bucket 之後，刪掉整個小節。
- 「加強 Prod 的安全設定」小節：刪掉跟備份有關的前提。
