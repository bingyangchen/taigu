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

Prod 的 EC2、資料庫或 AWS 帳號出問題時，開發者可以用存在別處的備份還原資料庫，最多遺失約 6 小時的資料。EC2 重新開機之後，備份會自動繼續執行，備份時也不會讓 API 變慢。備份都經過加密，上傳之後的 14 天內，入侵 EC2 的人也不能刪除這些備份，滿 15 天之後則會自動刪除。沒有新的備份時，開發者會收到通知。這些功能只用到 Cloudflare 與 Telegram 這兩個已經在用的服務，用量也都在免費額度內。

## 範圍

下面的「現有的備份程式」指的是現在在 EC2 上執行、不在這個 repo 裡的那支程式，「現有的備份」指的是它存下來的備份。

- 新增 `backup` container 與它的 image，照 [backup.md](../specs/architecture/backup.md) 定時備份資料庫，把備份存到 Cloudflare R2（以下簡稱 R2）。Build、push、pull image 的 script 與 GitHub Actions 的 workflow 也要加上這個 image。
- 新增 Cloudflare Worker `backup-monitor`，沒有新的備份時用 Telegram 通知開發者。
- `scripts/prod/deploy.sh` 在執行 migration 之前改用 `backup` container 備份，不再把備份存在 `~/deploy-backups/`。
- 隱私權政策的「個人資料之保存期間」加上備份的保留期間，條文見「做法要點」。
- `make test` 與 PR 的檢查涵蓋 `backup` container 與 `backup-monitor` 的程式。
- `docs/guides/development.md` 的目錄表加上新的目錄。
- `docs/guides/operations.md`：
  - 新增設定 R2、`age` 與 `backup-monitor` 的步驟。
  - 新增還原的步驟，分成還原整個資料庫，以及只還原部分資料。
  - 「One-Time Setup」加上建立 `.env.backup` 的步驟。
  - 「One-Time Setup」裡匯入 `backup.sql` 的步驟，改成從 R2 的備份還原。
  - 刪除「Restoring a Pre-Deploy Backup」。
- 確認 R2 上的備份可以還原之後，停掉現有的備份程式，並刪除現有的備份，順序見「做法要點」。

### 刻意不做的事

- 備份 Redis，因為 Redis 裡的資料遺失之後都能重新產生。
- 自動定期還原備份。自動測試會完整執行一次從備份到還原的流程，backup.md 也規定了什麼時候要手動還原一次。
- 檢查後端是否正常的外部監控，留在 roadmap 的「Prod 出問題時的通知」。

## 決策

### 備份存在哪裡

- 選項：
  1. Cloudflare R2。
  2. Backblaze B2。
  3. Amazon S3。
  4. GitHub 的 private repo。
- 取捨：
  - 選 1 不用註冊新的服務，但是要綁定付款方式才能啟用，超過 10 GB 就會收費，也不能設定用量的上限。能上傳的 key 同時也能讀取備份。
  - 選 2 不用綁定付款方式，也可以建立只能上傳的 key，但是要多管理一個服務的帳號。
  - 選 3 要收費，一個月約 0.03 美元（新加坡 region 每 GB 0.025 美元），而且備份跟 EC2 在同一個 AWS 帳號裡。
  - 選 4 不能照保留期間刪除備份，除非每次都改寫 Git 的歷史。
- 結論：選 1。全部的備份約 1 GB，短期內不會超過 10 GB，開始產生費用時 Cloudflare 會用 email 通知。雖然 key 能讀取備份，但是備份有加密，而 bucket lock 會防止有人用這個 key 刪除備份。

### 備份的方式與頻率

- 選項：
  1. 每 6 小時用 `pg_dump` 做完整的備份。
  2. 每天做一次完整的備份。
  3. 持續封存 WAL，可以還原到任何一個時間點。
- 取捨：
  - 選 1 最多遺失約 6 小時的資料，一天的備份約 70 MB。
  - 選 2 一天的備份只有約 17 MB，但資料庫故障時最多會遺失一天的交易紀錄，而使用者不一定會發現少了哪幾筆。
  - 選 3 遺失的資料最少，但封存失敗時 WAL 會寫滿 EC2 的磁碟，讓資料庫不能寫入。
- 結論：選 1。EC2 的磁碟很少故障，所以不值得為了少遺失幾小時的資料，讓資料庫多一種停止運作的原因。

### 備份保留幾天

- 選項：
  1. 15 天。
  2. 30 天。
- 取捨：
  - 選 1 時，使用者刪除帳號之後，資料最多只會在備份裡再留 15 天。代價是程式改錯資料時，開發者要在 15 天內發現，才能用備份改正。
  - 選 2 時，開發者有 30 天可以發現改錯的資料，但是已經刪除的帳號，資料也會在備份裡多留 15 天。
- 結論：選 1，因為使用者的資料留在備份裡的時間比較短。兩個選項分別約用 1 GB 與 2 GB，都在免費額度內，所以不用考慮費用。

### 由誰執行備份

- 選項：
  1. 專門備份的 container，image 以 `db` 使用的 PostgreSQL image 為基礎。
  2. Scheduler 執行後端的 management command。
  3. EC2 的 systemd timer。
- 取捨：
  - 選 1 可以只限制備份使用的 CPU 與記憶體，`pg_dump` 直接用 PostgreSQL image 裡的版本，也只有這個 container 拿得到 R2 的 key。代價是多一個 image，備份的時間也不能跟其他 cron job 一起寫在 `scheduler/jobs.py`。
  - 選 2 的 cron job 失敗時會用現有的方式通知開發者，但是不能只限制備份使用的資源，因為限制 scheduler 的 container 時，其他 cron job 也會受到影響。後端的 image 也要另外安裝跟資料庫同一個版本的 `pg_dump`。
  - 選 3 的 systemd 設定不會跟著部署更新。
- 結論：選 1。Worker 會直接檢查 R2 上有沒有新的備份，所以不需要選 2 的失敗通知。

### Migration 前的備份

- 選項：
  1. 跟定時備份一樣存到 R2。
  2. 照現在的做法存在 EC2 上，只留最近 3 份。
- 取捨：
  - 選 1 時，如果 R2 故障，有 migration 的部署會失敗，要等 R2 恢復。
  - 選 2 依份數刪除，不能保證備份在 15 天之後刪除，跟隱私權政策不符。
- 結論：選 1。R2 很少故障，而且只需要維護一種備份與一種還原的步驟。

### 備份要不要加密

- 選項：
  1. 用 `age` 的公鑰加密，只有開發者有私鑰。
  2. 只用 R2 預設的加密。
- 取捨：
  - 選 1 時，如果開發者遺失私鑰，所有備份都不能還原。
  - 選 2 時，拿到 EC2 上的 key 或登入 Cloudflare 帳號的人，都能讀取全部使用者的資料。
- 結論：選 1，私鑰存在兩個不同的地方。

### 什麼時候刪除現有的備份

- 選項：
  1. 確認 R2 上的備份可以還原，而且定時備份成功一次之後，全部刪除。
  2. 等 R2 上的備份累積滿 15 天之後，全部刪除。
  3. 確認 R2 上的備份可以還原，而且定時備份成功一次之後，把未滿 15 天的備份加密並上傳到另一個 R2 bucket，由 lifecycle rule 在每一份滿 15 天時刪除，其他的全部刪除。
- 取捨：
  - 選 1 刪除之後，只能還原到開始使用 R2 之後的時間點。如果程式在開始使用 R2 之前就改錯資料，而開發者在刪除之後才發現，就不能還原成正確的資料。
  - 選 2 會讓超過 15 天的備份多留約兩週，跟隱私權政策不符。
  - 選 3 要多建立一個暫時的 bucket，並替每一份備份設定刪除的日期。
- 結論：選 3，每一份備份都保留 15 天，開發者也不用記得在到期時刪除備份。另外建立 bucket，是因為定時備份用的 bucket 有 bucket lock，上傳進去的備份會再鎖住 14 天，滿 15 天時就不能刪除。

### 怎麼發現備份停止了

- 選項：
  1. Cloudflare Worker 的 cron job 檢查 R2 上最新的備份，沒有新的備份時用 Telegram 通知。
  2. 由 EC2 上的程式用 Telegram 通知。
  3. 備份成功後回報 Healthchecks.io，Healthchecks.io 太久沒有收到回報時通知。
  4. GitHub Actions 的 cron job 檢查 R2 上最新的備份。
- 取捨：
  - 選 1 要多部署一個 Worker，並把 Telegram bot 的 token 存在 Cloudflare。
  - 選 2 不用新增任何東西，但是 EC2 故障或備份的程式停止時，沒有程式可以送出通知。
  - 選 3 要多依賴一個服務。
  - 選 4 要另外存一個能讀取 bucket 的 key，而且 public repo 超過 60 天沒有活動時，GitHub 會停用 cron job。
- 結論：選 1。Worker 直接檢查 R2 上的檔案，讀取 bucket 也不需要 key。

## 做法要點

### 開發者在 Merge 之前要完成的設定

EC2 上缺少 `backup` container 的環境變數時，部署會失敗，所以實作時先把詳細的步驟寫進 `docs/guides/operations.md`，再請開發者在 merge 之前完成以下設定：

- Cloudflare：
  - 綁定付款方式。
  - 啟用 R2。
  - 設定 budget alert。
  - 建立 bucket。
  - 在 bucket 設定 bucket lock。
  - 在 bucket 設定 lifecycle rule。
  - 建立只能用在這個 bucket 的 key，權限選「Object Read & Write」。
- `age`：
  - 產生 key pair。
  - 把私鑰存在密碼管理器，再另外存一份在離線的地方。
- Telegram：建立備份專用的 topic。
- EC2：把 R2 的 key 與 `age` 的公鑰寫進 `.env.backup`，檔案的權限設成 600。

### 費用

| 項目 | 預計用量 | 免費額度 |
| --- | --- | --- |
| R2 的儲存空間 | 約 1 GB | 10 GB |
| R2 上傳與列出檔案的次數 | 一個月約 300 次 | 一個月 100 萬次 |
| Worker 的 cron job | 1 個 | 整個帳號 5 個 |
| EC2 傳到網際網路的流量 | 一個月增加約 2 GB | 一個月 100 GB，整個 AWS 帳號共用 |

- Prod 的 EC2 從 2026-11-25 到 2027-01-01 總共只傳出 1.8 GB，所以加上備份之後仍然遠低於 100 GB。
- R2 超過 10 GB 之後，每 GB 一個月 0.0185 美元。
- 有人拿到 R2 的 key 並上傳大量的檔案時，也可能超過 10 GB。`docs/guides/operations.md` 要寫這時怎麼處理：撤銷 key、移除 bucket lock，再刪除那些檔案。

### 對 EC2 的負擔

- `backup` container 的上限先設成 0.25 個 CPU、128 MB 記憶體，上傳的速度限制在每秒 1 MB，部署之後再依 prod 的情況調整。
- 在開發者的電腦用 prod 的備份實測，限制成 0.25 個 CPU 時，匯出與加密從 1 秒變成 4 秒，記憶體最多用到約 40 MB。Prod 的 CPU 比較慢，所以時間會更長。
- 備份的時限先設成 5 分鐘。一次備份預計不到 1 分鐘，而部署流程也要等備份完成，所以時限不能太長。
- `pg_dump` 用 `zstd` 壓縮。在 prod 實測，不限制 CPU 時，用 `zstd` 花 1.8 秒，用預設的 `gzip` 花 4.2 秒，備份都是約 17 MB。

### `backup` Container

- 用 Debian 的 `age` 與 `rclone` 套件，兩個都能裝在 `postgres:16.8` 的 image 裡。
- 用 `rclone` 限制上傳的速度。
- `rclone` 的設定要加上 `no_check_bucket`，因為 R2 的 key 不能讀取 bucket 的設定。
- 只有 `backup` container 會讀 `.env.backup`。其他 container 都會讀 `.env`，所以 R2 的 key 不能寫在 `.env`。
- 把 `.env.backup` 加進 `.gitignore`，因為 repo 是公開的。
- 新增 `example.env.backup`，列出需要的環境變數。
- 自動測試把 `rclone` 的目的地換成本機的資料夾，用測試的資料完整執行一次從備份到還原的流程。

### `backup-monitor`

- 用 Workers Builds 連接 GitHub 的 repo，push 到 `main` 時自動部署，跟 Cloudflare Pages 部署前端的方式一樣。
- `deploy-backend.yaml` 的 `paths-ignore` 要加上 `backup-monitor/`，因為只改到 `backup-monitor` 時不用部署後端。
- Cloudflare 的 cron job 用 UTC，所以檢查的時間要換算。
- 關掉 Worker 的 `workers.dev` 網址，因為 Worker 不需要接收 request。
- 測試與 lint 盡量加進 `lint-and-test.yaml` 既有的 job。如果新增了 job，要請開發者把它加進 `main` 的 ruleset，否則這個 job 失敗時 PR 仍然可以 merge。

### Merge 之前要實測的事

實測時用測試用的 bucket 與 key，測完之後刪除。結果跟 backup.md 不同時，照 sdd skill 的 `references/implement.md` 處理。要實測的事如下：

- 權限是「Object Read & Write」的 key 可以上傳備份，但不能刪除或覆蓋 bucket lock 還沒到期的備份，也不能修改 bucket lock。
- Lifecycle rule 會刪除 bucket lock 已經到期的備份。在測試用的 bucket 把 bucket lock 設成 1 天，lifecycle rule 設成 2 天，幾天內就能看到結果。
- 用檔名與日期指定的 lifecycle rule，會在那個日期之後刪除指定的備份，不會刪除其他備份。
- `backup-monitor` 可以把通知送到指定的 topic。

### 還原的步驟

`docs/guides/operations.md` 的還原步驟照 backup.md 的「還原」寫，另外注意以下幾點：

- 還原整個資料庫之前，先停止 `api-server`、`scheduler` 與 `backup`，還原期間才不會有資料寫入，`backup` 也不會備份到還原一半的資料庫。
- 還原整個資料庫之後，要用指令刪除所有的 `RefreshToken`，並更新所有 `MarketIndexHistory` 的 `revision`。這些指令要直接寫在步驟裡。
- 只還原部分交易紀錄時，用 `manage.py shell` 寫回資料並呼叫 `append_data_change_log`。現在的步驟用 `psql` 直接複製資料，前端不會收到改正之後的紀錄。

### 部署流程執行備份時的限制

- 部署流程的 log 是公開的，所以備份的輸出與錯誤訊息都不能有 key，也不能有 bucket 的網址。
- 部署時多花的備份時間，也要算進 deployment.md 規定的 SSM 執行時限。
- 手動部署比這個 plan 更舊的 commit 時，`compose.prod.yaml` 裡沒有 `backup` container，但是舊的 commit 也不會有還沒套用的 migration，所以部署流程不會執行備份，不用另外處理。

### 隱私權政策的條文

「個人資料之保存期間」的第一段後面加上這一段，並更新「最後更新日期」：

> 本網站會定期備份資料庫，每份備份保留 15 天，到期後自動刪除。您的帳號刪除之後，備份中的帳號資料也會隨著備份到期而刪除。

### 換到 R2 的順序

以下步驟由開發者執行，實作時要寫進 PR 內文。

Merge 之前：

1. 完成「開發者在 Merge 之前要完成的設定」。
2. 用 `wrangler` 從這個分支手動部署 `backup-monitor`。
3. 把 Telegram bot 的 token、chat ID 與備份專用 topic 的 ID 存成 `backup-monitor` 的 secret。
4. 等 `backup-monitor` 檢查一次。這時 R2 上還沒有備份，所以應該會收到 Telegram 通知。

Merge 之後：

1. 在 Workers Builds 連接 GitHub 的 repo。
2. 在 prod 手動執行一次備份，同時測量 API 的回應時間。
3. 從 R2 下載這份備份。
4. 照 `docs/guides/operations.md` 在本機還原這份備份。
5. 比對本機還原出來的資料庫與 prod 每個 table 的筆數。
6. 刪除下載的備份，以及本機還原出來的資料庫。
7. 等定時備份成功一次之後，停掉現有的備份程式。
8. 建立一個暫時的 bucket，不設定 bucket lock。
9. 從現有的備份中選出未滿 15 天的備份，用 `age` 的公鑰加密。
10. 把加密的備份上傳到暫時的 bucket。
11. 用 `wrangler r2 bucket lifecycle add` 的 `--expire-date`，替每一份備份設定滿 15 天時刪除的 lifecycle rule。
12. 從暫時的 bucket 下載其中一份備份。
13. 照 `docs/guides/operations.md` 在本機還原這份備份，確認備份可以用。
14. 刪除下載的備份，以及本機還原出來的資料庫。
15. 以下東西刪除之後不能復原，所以確認第 5 步、第 7 步與第 13 步都沒有問題之後再刪除：
    - 現有的備份的每一份副本，暫時的 bucket 裡的除外。
    - EC2 上的 `~/deploy-backups/`。
    - 現有的備份程式使用的 key。
16. 大約 15 天後，確認暫時的 bucket 已經沒有備份，再刪除這個 bucket。

Repo 是公開的，所以現有的備份有哪些副本、要刪除哪個 key，只能寫在開發者電腦上的 `docs/plans/secret_roadmap.md`。實作時更新這個檔案：

- 「可靠的資料庫備份」小節：刪掉已經完成的內容，並寫上 merge 之後第 16 步的日期。開發者做完這一步之後，刪掉整個小節。
- 「加強 Prod 的安全設定」小節：刪掉跟備份有關的前提。
