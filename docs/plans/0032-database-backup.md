---
id: "0032"
title: database-backup
status: draft
specs:
  - docs/specs/architecture.md
  - docs/specs/architecture/backup.md
  - docs/specs/architecture/deployment.md
  - docs/specs/architecture/logging.md
depends_on: []
---

# 0032 資料庫備份

## 目標

Prod 的主機、資料庫或 AWS 帳號出問題時，開發者可以從 EC2 以外的地方還原資料庫，最多遺失約 4 小時的資料。Scheduler 會自動執行備份，主機重新開機之後也不用手動啟動。備份經過加密，有人入侵 EC2 時也不能刪除備份，過期的備份則會真的刪除。備份停止時，開發者會收到通知。整套機制不產生任何費用。

## 範圍

下面的「現有的備份程式」指的是現在在 EC2 上執行、不在這個 repo 裡的那支程式，「現有的備份」指的是它存下來的備份。

- 後端新增 management command `back_up_database`，照 [backup.md](../specs/architecture/backup.md) 備份資料庫，把備份存到 Backblaze B2（以下簡稱 B2）。
- Scheduler 每 4 小時執行一次 `back_up_database`。
- `scripts/prod/deploy.sh` 在執行 migration 之前改用 `back_up_database`，不再把備份存在 `~/deploy-backups/`。
- `api-server` 的 image 加上 `pg_dump` 與加密工具 `age`。
- `example.env` 與 `main/env.py` 加上備份需要的環境變數。Prod 缺少其中任何一個時，後端不會啟動。
- 隱私權政策的「個人資料之保存期間」加上備份的保存期間，條文見「做法要點」。
- `docs/guides/operations.md`：
  - 新增設定 B2、`age` 與 Healthchecks.io 的步驟。
  - 新增還原的步驟，分成還原整個資料庫，以及只還原部分資料。
  - 改正「One-Time Setup」的還原步驟，並刪除「Restoring a Pre-Deploy Backup」。
- 確認 B2 上的備份可以還原之後，停掉現有的備份程式，並刪除現有的備份，順序見「做法要點」。

### 刻意不做的事

- 備份 Redis，因為 Redis 裡的資料遺失之後都能重新產生。
- 自動定期還原備份。自動測試會完整執行一次從備份到還原的流程，backup.md 也規定了什麼時候要手動還原一次。
- 檢查後端是否正常的外部監控，留在 roadmap 的「Prod 出問題時的通知」。

## 決策

### 備份存在哪裡

- 選項：
  1. Backblaze B2。
  2. Cloudflare R2。
  3. Amazon S3。
  4. GitHub 的 private repo。
- 取捨：
  - 選 1 要多管理一個服務的帳號，也沒有亞洲的 region，但一份備份只有約 17 MB，所以距離不影響備份。
  - 選 2 不用新的帳號，但要先綁定付款方式，超過 10 GB 就開始收費，文件上也找不到費用上限的設定。R2 的 bucket lock 能防止備份被刪除，但 key 至少有讀寫的權限。
  - 選 3 一個月約 0.1 美元，而且備份跟 EC2 在同一個 AWS 帳號裡。
  - 選 4 不能照保留期間刪除備份，除非每次都改寫 Git 的歷史。
- 結論：選 1。B2 的註冊頁寫明不用信用卡，10 GB 永久免費，可以建立只能上傳的 key，也能用 Object Lock 防止備份被刪除。

### 備份的方式與頻率

- 選項：
  1. 每 4 小時用 `pg_dump` 做完整的備份，保留 35 天。
  2. 每天做一次完整的備份，保留 35 天。
  3. 每小時做一次完整的備份，保留的天數減少到 10 GB 放得下。
  4. 持續封存 WAL，可以還原到任何一個時間點。
- 取捨：
  - 選 1 約用 3.6 GB，一份備份變成現在的 2.5 倍時仍然放得下。
  - 選 2 只用約 0.6 GB，但資料庫故障時最多會遺失一天的交易紀錄，而使用者不一定會發現少了哪幾筆。
  - 選 3 最多只能保留 24 天。程式改錯資料時，使用者可能要幾個星期才會發現，所以多保留幾天比每小時備份重要。
  - 選 4 遺失的資料最少，但封存失敗時 WAL 會寫滿 EC2 的磁碟，讓資料庫不能寫入。
- 結論：選 1。Prod 只有一台 EC2，磁碟很少故障，為了少遺失幾小時的資料，讓資料庫多一種停止運作的原因並不值得。

### 由誰執行備份

- 選項：
  1. Scheduler 執行後端的 management command。
  2. EC2 的 systemd timer 執行 repo 裡的 shell script。
  3. 在 `compose.prod.yaml` 加一個專門備份的 container。
- 取捨：
  - 選 1 要在後端的 image 裡多裝 `pg_dump` 與 `age`，但備份的程式跟著後端一起部署，失敗時也用現有的方式通知開發者。
  - 選 2 不依賴後端的 image，但 systemd 的設定不會跟著部署更新，也要另外處理失敗時的通知。
  - 選 3 要多維護一個 image。如果用別人做好的 image，那個 image 就會讀到資料庫的密碼。
- 結論：選 1。

### Migration 前的備份

- 選項：
  1. 改用 `back_up_database`，備份存到 B2。
  2. 維持 [plan 0025](archive/0025-backend-auto-deploy.md) 的做法，備份留在 EC2 上，只留最近 3 份。
- 取捨：
  - 選 1 在 B2 故障時不能部署有 migration 的 commit，還原前也要先下載並解密。
  - 選 2 依份數刪除備份，不能保證備份在 35 天內刪除，跟隱私權政策不符。
- 結論：選 1。這樣也只需要維護一種備份與一種還原的步驟。

### 備份要不要加密

- 選項：
  1. 用 `age` 的公鑰加密，只有開發者有私鑰。
  2. 只用 B2 的 server-side encryption。
- 取捨：
  - 選 1 時，如果開發者遺失私鑰，所有備份都不能還原。
  - 選 2 時，登入 B2 帳號的人就能讀取全部使用者的資料。
- 結論：選 1，私鑰存在兩個不同的地方。

### 怎麼發現備份停止了

- 選項：
  1. 備份成功後，`back_up_database` 回報 Healthchecks.io。Healthchecks.io 太久沒有收到回報時，就通知開發者。
  2. GitHub Actions 的 cron job 檢查 B2 上最新的備份。
  3. Cloudflare Worker 的 cron job 檢查 B2 上最新的備份。
- 取捨：
  - 選 1 沒有直接檢查備份存不存在，但 `back_up_database` 是在 B2 確認上傳成功之後才回報。
  - 選 2 與選 3 都要另外存一個能讀取 bucket 的 key，選 3 還要多部署一個 Worker。
- 結論：選 1。免費方案可以監控 20 個 job，這裡只用 1 個。

## 做法要點

### 開發者在 Merge 之前要完成的設定

Prod 缺少環境變數時後端不會啟動，所以 merge 之前，開發者要先完成以下設定，並把環境變數加進 EC2 的 `.env`。實作時先把詳細的步驟寫進 `docs/guides/operations.md`，再請開發者照著做：

- B2：
  - 註冊帳號，不綁定付款方式。
  - 建立 bucket。
  - 建立 key，權限只有 `writeFiles`。
- `age`：
  - 產生 key pair。
  - 把私鑰存在密碼管理器，以及另一個離線的地方。
- Healthchecks.io：
  - 註冊帳號。
  - 建立 check。
  - 連接 Telegram。

### 實作時要實測的外部行為

以下行為在 Backblaze 的文件上找不到明確的說明，要用真的 bucket 實測。實測結果跟 backup.md 不同時，照 sdd skill 的 `references/implement.md` 處理：

- 權限只有 `writeFiles` 的 key，能用 S3 相容的 API 上傳到開啟 Object Lock 的 bucket，但不能列出、下載或刪除檔案。文件提到有些 SDK 另外需要 `listAllBucketNames`，也沒有說明支援哪些 checksum header，而新版的 boto3 預設會送。
- 沒有綁定付款方式的帳號用完 10 GB 之後，B2 會拒絕上傳。如果不方便實測，就在 B2 的「Caps & Alerts」設定儲存空間的上限，文件寫明超過上限時 B2 會拒絕上傳。
- Lifecycle rule 會刪除 Object Lock 已經到期的備份。這要等 35 天才看得到，所以留到「換到 B2 的順序」的最後一步確認。

### 上傳的方式與環境變數

- 用 S3 相容的 API 上傳，以後要換到其他服務時只要改環境變數。
- 環境變數用 `BACKUP_` 開頭，名稱裡不寫服務的名稱。

### 部署流程執行備份時的限制

- 部署流程的 log 是公開的，所以 `back_up_database` 的輸出與錯誤訊息都不能有 key 或 Healthchecks.io 的網址。`requests` 的 exception 會寫出網址，記 log 時要去掉。
- 連線到 B2 與 Healthchecks.io 都要設 timeout 與重試次數的上限。加上備份的時間之後，仍然要符合 deployment.md 對 SSM 執行時限的規定。
- `deploy.sh` 用要部署的 commit 的 image 執行備份。手動部署比這個 plan 更舊的 commit 時，image 裡沒有 `back_up_database`，但是舊的 commit 也不會有還沒套用的 migration，所以部署流程不會執行備份，不用另外處理。

### 對 Prod 主機的負擔

- `pg_dump` 用 `zstd` 壓縮。在 prod 實測，用 `zstd` 花 1.8 秒，用預設的 `gzip` 花 4.2 秒，備份都是約 17 MB。
- 備份的 cron job 避開整點，因為 `update_material_facts` 每個整點都會執行，而 EC2 的記憶體要放得下所有同時執行的 cron job。

### 隱私權政策的條文

「個人資料之保存期間」的第一段後面加上這一段：

> 本網站會定期備份資料庫，每份備份最多保存 35 天。您的帳號刪除之後，備份中的帳號資料也會在 35 天內刪除。

### 換到 B2 的順序

以下步驟由開發者在 merge 之後執行，實作時要寫進 PR 內文：

1. 在 prod 手動執行一次 `back_up_database`。
2. 確認 B2 上有這份備份，而且 Healthchecks.io 收到回報。
3. 從 B2 下載這份備份，照 `docs/guides/operations.md` 在本機還原。
4. 比對本機與 prod 每個 table 的筆數。
5. 等 scheduler 自動備份成功一次之後，停掉現有的備份程式。
6. 刪除 EC2 上的 `~/deploy-backups/`。這一步不能復原，要先確認第 3 步與第 4 步都沒有問題。
7. 第一份備份滿 35 天之後，確認 B2 已經刪除那份備份。
8. 刪除現有的備份，以及現有的備份程式使用的 key。這一步不能復原，要先確認 B2 上有最近 30 天的備份。

因為 repo 是公開的，現有的備份存在哪裡、要刪除哪個 key，都只寫在開發者電腦上的 `docs/plans/secret_roadmap.md`，不要寫進 plan、commit 或 PR。實作時更新這個檔案的「可靠的資料庫備份」小節，刪掉已經完成的內容，並加上第 7 步、第 8 步與預定的日期。
