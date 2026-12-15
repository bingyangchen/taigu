---
id: "0025"
title: backend-auto-deploy
status: draft
specs:
  - docs/specs/architecture.md
depends_on: []
---

# 0025 後端自動部署

## 目標

改到後端的 PR merge 進 `main` 之後，GitHub Actions build 完 `api-server` 與 scheduler 的 image，就透過 AWS Systems Manager 讓 EC2 部署這個 commit，開發者不用再 SSH 進 EC2 執行 `make deploy`。部署失敗時，EC2 上的後端回到上一個部署的版本，GitHub Actions 的這次執行標成失敗。

## 範圍

- `build-and-push-production-images.yaml` 在 push image 之後新增部署的 job：用 OIDC 取得 AWS 的暫時 credential，透過 SSM Run Command 對 prod 的 EC2 執行部署用的 SSM document，等它執行完，把 EC2 上的輸出寫進 job 的 log，並依執行結果決定 job 成功或失敗。
- 這個 workflow 的 push trigger 改用 `paths-ignore` 列出不影響後端的路徑，push 只改到這些路徑時不 build 也不部署。
- 保留手動觸發（`workflow_dispatch`），用來在部署失敗之後重新部署 `main` 最新的 commit。
- 因為現在從其他分支手動觸發這個 workflow 時，workflow 會把那個分支的 commit 當成 prod 的 image push 到 Docker Hub，所以 build 與部署的 job 都改成只在 `main` 上執行。
- 新增部署用的 SSM document，以及 GitHub Actions 用的 IAM role 的 trust policy 與 permission policy，三者都以檔案放在 repo 裡。
- EC2 上的部署流程照 [architecture.md](../specs/architecture.md) 的「後端的自動部署」改寫，`make deploy` 也用同一套流程。
- 每個 prod 的腳本都依 EC2 上的 repo 所在的 commit 決定 image tag，取代現在的 `git rev-parse main`。
- [README](../../README.md) 的「The Development Workflow」第 5、6 步與「Deploying a New Version」改寫成自動部署，「Production」加上 AWS 與 GitHub 的一次性設定步驟，以及手動部署與部署前備份的還原方式。

### 刻意不做的事

- 部署期間的停機：重啟 container 時，`scripts/restart.sh` 用 `--force-recreate` 重建全部的 container（包含 db 與 redis），從 migration 開始到新的 container 通過 health check 之前，request 會失敗，這段時間跟現在手動部署一樣。
- 資料庫的定期備份與異地備份：部署前的備份只放在同一台 EC2 上，用來還原這次 migration 造成的錯誤。
- 部署失敗時倒回 migration。

## 決策

### GitHub Actions 怎麼讓 EC2 部署

- 選項：
  1. GitHub Actions 用 OIDC 取得 AWS 的暫時 credential，透過 SSM Run Command 讓 EC2 部署。
  2. GitHub Actions 用存在 GitHub secret 的 SSH key 連進 EC2 執行 `make deploy`。
  3. 在 EC2 上跑 GitHub 的 self-hosted runner。
  4. EC2 定時檢查 Docker Hub 有沒有新的 image，自己部署，例如用 Watchtower 或 cron job。
- 取捨：
  - 選 2 時，EC2 的 SSH port 要開給 GitHub-hosted runner 連線，而 runner 的 IP 範圍很大又會變動；SSH key 長期有效，外洩之後到換掉 key 之前，拿到 key 的人都能登入 EC2。
  - 選 3 時，GitHub 的文件建議 public repo 不要用 self-hosted runner，因為別人從 fork 開的 PR 能在 runner 上執行程式碼；runner 也會跟 `api-server` 共用 EC2 的 CPU 與記憶體。
  - 選 4 時，Watchtower 只換 container，不會在換之前執行 migration；部署的結果也不會出現在 GitHub 上，失敗時開發者不會知道。
  - 選 1 時，EC2 的 instance profile 要有 SSM 的權限，EC2 上也要有在執行的 SSM Agent，Ubuntu 的官方 AMI 預先裝好了 SSM Agent。
- 結論：選 1。EC2 不用開任何 inbound port，GitHub 也不存長期有效的 AWS credential。

### GitHub Actions 能讓 EC2 執行的指令

- 選項：
  1. 自訂一份 SSM document，只接受要部署的 commit SHA 這一個參數，參數用 `allowedPattern` 限制成 40 個十六進位字元，內容固定是部署流程；IAM role 只能對 prod 的 EC2 執行這份 document。
  2. 用 AWS 內建的 `AWS-RunShellScript`，由 workflow 傳入要執行的指令。
- 取捨：選 2 時，拿到這個 IAM role 的人能在 EC2 上用 root 執行任何指令。選 1 改 document 時要另外套用到 AWS，但 document 只負責用擁有 repo 的帳號執行 repo 裡的部署腳本，檢查、切換 commit 與部署的步驟都在 repo 的腳本裡修改。
- 結論：選 1。

### 哪些 Push 會部署

- 選項：
  1. 每個 push 到 `main` 都 build 並部署。
  2. 用 `paths` 列出影響後端的路徑，push 改到這些路徑才部署。
  3. 用 `paths-ignore` 列出不影響後端的路徑，push 只改到這些路徑時不部署。
- 取捨：每次部署都會重建全部的 container，有一段時間 request 會失敗，而 2026-11-15 到 2026-12-15 之間 `main` 的 112 個 commit 只有 31 個改到後端、`reverse-proxy/`、`compose.prod.yaml`、`Makefile` 與 prod 用到的腳本。選 2 漏列一個影響後端的路徑時，只改到那個路徑的 merge 不會部署，prod 停在舊版也沒有任何提示；選 3 漏列一個不影響後端的路徑時，只會多部署一次。選 2 與選 3 都讓不部署的 commit 沒有 image，所以也不能手動部署。
- 結論：選 3。

### 部署失敗時

- 選項：
  1. Repo 與 container 自動回到上一個部署的 commit，不倒回 migration，job 標成失敗。
  2. 停在失敗的狀態，job 標成失敗，等開發者處理。
- 取捨：新的 `api-server` 沒通過 health check 時，reverse-proxy 不會啟動，選 2 會讓網站一直連不上，直到開發者看到失敗並處理。選 1 不倒回 migration，因為 architecture.md 的「部署」要求資料庫的修改讓舊版的後端正常運作。
- 結論：選 1。

### Migration 前的備份

- 選項：
  1. 有還沒套用的 migration 時，在 EC2 上用 `pg_dump` 備份資料庫，只留最近 3 份。
  2. 用 AWS API 建立 EBS snapshot。
  3. 不備份。
- 取捨：現在手動部署時，開發者可以在 migration 之前自己備份；自動部署之後，migration 執行前沒有人在場，選 3 時出錯的 migration 就沒有備份可以還原。選 2 的 snapshot 存在 EC2 之外，EC2 的磁碟壞掉時也還在，但還原時要換掉整顆 volume。選 1 可以只還原出問題的 table，但備份跟資料庫在同一顆磁碟上。
- 結論：選 1。部署成功之後備份仍然留著，因為 migration 改錯資料時，部署流程檢查的 health check 與 scheduler 都不會失敗，通常要到部署之後有人用到那些資料才會發現。備份失敗時不執行 migration，部署照「部署失敗時」的結論處理。

### 部署的時間

- 選項：
  1. Merge 之後立刻部署。
  2. 只在盤後的固定時段部署。
- 取捨：選 1 時，盤中 merge 會在盤中重啟 scheduler 與 `api-server`。選 2 時，急著上線的修正要等到那個時段。
- 結論：選 1。要避開盤中部署時，開發者在盤後才 merge。

### 部署前要不要人核准

- 選項：
  1. `Production` environment 不設 required reviewers。
  2. 設 required reviewers，每次部署前要在 GitHub 上核准。
- 取捨：`main` 的 ruleset 要求每個 merge 都經過 PR 與 required status checks，所以 merge 本身就是使用者的核准。
- 結論：選 1。

## 做法要點

- 架構上的影響：自動部署之後，能 merge 進 `main` 的人就能在 prod 的 EC2 上執行程式碼。現在的手動部署同樣執行 `main` 上的腳本，但執行前有開發者在場；自動部署之後，只剩 `main` 的 ruleset（PR、required status checks、commit 簽章）把關。
- 上線順序：使用者依序做以下幾步，之後的部署才會自動進行。
  1. 照 README 完成 AWS 與 GitHub 的一次性設定，包含讓 EC2 上的 `git fetch` 不需要互動就能執行，例如把 remote 改成 HTTPS 的網址。
  2. Merge 這個 PR。
  3. SSH 進 EC2，把 repo 切到 merge commit。
  4. 執行 `make deploy`。

  這個 PR 改到 workflow，所以 merge 之後 workflow 會執行一次，但這時 EC2 上的 repo 還在 merge 之前的 commit，沒有新的部署腳本，所以 SSM document 要在這種情況回報部署失敗，不動 repo 與 container。

  README 寫出第 3、4 步的手動做法，部署腳本壞掉時也用這套做法。
- 實作前向使用者確認 EC2 上 repo 的路徑、擁有這個目錄的 Linux 帳號、AWS 的 region 與 EC2 的 instance ID。SSM Run Command 預設用 root 執行指令，而 `.env`、Docker 的權限與 git 的設定都屬於那個帳號，所以 SSM document 要改用那個帳號執行部署流程。
- Bash 執行腳本時是一邊執行一邊讀檔，所以腳本在執行中途改到自己的檔案時，後半段會讀到新版的內容，例如現在的 `deploy.sh` 在執行中途 `git pull`。因此部署開始時 repo 所在 commit 的部署腳本要在切換 commit 之前把整個檔案讀完，例如把內容包在檔案最後才呼叫的函式裡。這支腳本與要部署的 commit 的部署腳本依以下方式分工：
  - 這支腳本只執行切換 commit 之前的檢查、每一次切換 commit，以及部署失敗時還原 container。
  - 把 repo 切到要部署的 commit 之後，這支腳本用 child process 執行那個 commit 的部署腳本（例如 `scripts/prod/deploy-steps.sh`），由它執行從 pull image 到清掉不用的 image 的步驟，包括寫入 `.deployed-commit`。重啟 container 時不加 `--recycle`，因為 `make restart-and-recycle` 會在 health check 之前清掉上一個部署的 commit 的 image。這樣分工時，某個 commit 改壞這些步驟，只有部署那個 commit 會失敗，修好的 commit 照樣部署得上去。
  - Child process 失敗時，這支腳本把 repo 切回上一個部署的 commit，再執行那個 commit 的 `make restart` 還原 container，並明確把上一個部署的 commit 傳給 `IMAGE_TAG`，因為這個 PR 之前的 commit 的腳本沒有設定 `IMAGE_TAG` 時會用 `git rev-parse main` 決定 image tag，而 EC2 上本機的 `main` 不一定指向那個 commit。
  - 這個 PR 之前的 commit 沒有 child process 要執行的部署腳本，所以這支腳本在切換 commit 之前確認要部署的 commit 有這支腳本，沒有就拒絕部署。README 寫出回到這些版本的手動做法：把 repo 切到那個 commit，再帶著 `IMAGE_TAG` 執行 `make pull-images-prod` 與 `make restart`。

  Commit 如果改到切換 commit 之前的檢查、切換 commit 或還原 container 的步驟，新版的寫法要到下一次部署才會執行，這些步驟壞掉時，照 architecture.md 寫的手動做法部署修好的 commit。
- 連續 merge 時，各個 workflow 的 build 不一定照 merge 的順序完成。EC2 上「由 GitHub Actions 觸發、要部署的 commit 是目前部署的 commit 或它的祖先時跳過」這條檢查讓 prod 不會倒回舊版；workflow 的 concurrency 讓同一時間只有一個 workflow run 在部署，EC2 上的鎖再擋下 GitHub Actions 觸發的部署與手動的 `make deploy` 同時執行。
- 安全設定的細節：
  - IAM role 的 trust policy 只接受 `token.actions.githubusercontent.com` 發的 token，`aud` 是 `sts.amazonaws.com`，`sub` 是 `repo:bingyangchen/taigu:environment:Production`。
  - `Production` environment 的 deployment branch 只允許 `main`。
  - IAM role 對 prod 的 EC2 與部署用的 SSM document 有 `ssm:SendCommand`，另外只有讀取執行結果的權限。
  - Workflow 預設的 `permissions` 只有 `contents: read`，只有部署的 job 有 `id-token: write`，部署的 job 也不拿 Docker Hub 的 secret。
  - 部署的 job 用到的第三方 action，例如 `aws-actions/configure-aws-credentials`，用完整的 commit SHA 固定版本。
  - EC2 的 IAM instance profile 要有 `AmazonSSMManagedInstanceCore`。
- `.deployed-commit` 放在 repo 根目錄，不放在 home directory，因為部署腳本從自己所在的位置就找得到 repo 根目錄，SSM 觸發與手動執行時找到的都是同一個檔案；SSM Run Command 以 root 啟動，換成擁有 repo 的帳號時，`$HOME` 會不會跟著換取決於切換帳號的方式，兩種執行方式可能讀到不同的檔案。
- `.deployed-commit` 要加進 `.gitignore`，因為現在的 `deploy.sh` 會用 `git status --porcelain` 確認 repo 沒有未 commit 的修改，沒加進去的話，這個檔案會讓這項檢查失敗。
- Scheduler 的 container 在 `compose.prod.yaml` 裡沒有設定 `healthcheck`，所以部署流程在重啟 container 之後等一段固定的時間（例如 30 秒），再確認 scheduler 的 container 還在執行，而且 `docker inspect` 回傳的 `RestartCount` 是 0；`main.py` 在啟動時就會失敗的錯誤，例如 import 失敗或設定錯誤，會在這段時間內讓 container 停止或重新啟動。
- `GetCommandInvocation` 回傳的 stdout 有長度上限（AWS 文件寫的是前 24,000 個字元），所以部署流程的輸出要精簡，例如 `docker pull` 加上 `--quiet`，失敗時的錯誤訊息才不會被截掉。
- 實作要在 merge 前驗證部署流程的以下每一條路徑：
  - 部署成功。
  - 要部署的 commit 不在 `origin/main` 上。
  - 由 GitHub Actions 觸發時，要部署的 commit 是目前部署的 commit 或它的祖先。
  - 手動執行 `make deploy` 時，部署目前部署的 commit 或它的祖先。
  - 要部署的 commit 沒有 image。
  - 備份或 migration 失敗。
  - 重啟 container 失敗。
  - `api-server` 沒通過 health check。
  - Scheduler 啟動之後停止或重新啟動。
  - 清掉不用的 image 失敗。
  - EC2 上的 repo 所在的 commit 還沒有新的部署腳本。
  - 手動把 repo 切到其他 commit 之後部署被拒絕。
  - 手動把 repo 切到其他 commit 之後部署失敗。
  - 還沒有 `.deployed-commit` 時部署失敗，也就是這個 PR merge 之後的第一次部署。
  - 手動部署這個 PR 之前的 commit 時被拒絕。

  驗證不能在 prod 的 EC2 上製造失敗，驗證方式由實作決定。
- 待驗證：GitHub Actions 的執行失敗時，GitHub 預設會寄信給觸發的人，push 到 `main` 時觸發的人應該是 merge 的人。實作要確認使用者 merge 之後部署失敗時收得到通知，收不到的話，在 PR 裡寫出要在 GitHub 的哪個設定打開通知。
