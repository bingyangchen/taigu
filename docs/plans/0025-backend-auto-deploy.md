---
id: "0025"
title: backend-auto-deploy
status: approved
specs:
  - docs/specs/architecture.md
depends_on: []
---

# 0025 後端自動部署

## 目標

改到後端的 PR merge 進 `main` 之後，GitHub Actions build 完 `api-server` 與 scheduler 的 image，就透過 AWS Systems Manager 讓 EC2 部署這次 merge 產生的 commit，開發者不用再 SSH 進 EC2 執行 `make deploy`。部署失敗時，EC2 上的後端回到上一個部署的版本，GitHub Actions 把這次的 workflow run 標成失敗。

## 範圍

- `build-and-push-production-images.yaml` 這個 workflow 在 push image 之後多了一個部署的 job：這個 job 用 OIDC 取得 AWS 的暫時 credential，透過 SSM Run Command 對 prod 的 EC2 執行部署用的 SSM document，等 EC2 執行完這份 document，再把 EC2 上的輸出寫進 job 的 log，並依執行結果決定 job 成功或失敗。
- `build-and-push-production-images.yaml` 改名成 `deploy-backend.yaml`，workflow 的 `name` 改成 `Deploy backend`。
- `deploy-backend.yaml` 的 push trigger 改用 `paths-ignore` 列出不影響後端的路徑，push 只改到這些路徑時不 build 也不部署。
- `deploy-backend.yaml` 保留手動觸發（`workflow_dispatch`），手動觸發時部署 `main` 最新的 commit。
- `deploy-backend.yaml` 的 build 與部署的 job 都只在 `main` 上執行。現在從其他分支手動觸發 `build-and-push-production-images.yaml` 時，這個 workflow 會把那個分支的 commit build 成 prod 的 image，再 push 到 Docker Hub。
- 新增部署用的 SSM document，以及 GitHub Actions 用的 IAM role 的 trust policy 與 permission policy，三者都以檔案放在 repo 裡。
- EC2 上的部署流程照 [architecture.md](../specs/architecture.md) 的「後端的自動部署」改寫成新的 `scripts/prod/deploy.sh`，SSM document 與 [README](../../README.md) 裡在 EC2 上手動部署的指令都用 `git show` 取出 `origin/main` 上的這支腳本來執行。
- 拿掉 `Makefile` 的 `deploy` target，在 EC2 上手動部署改用 README 裡的指令，理由見 architecture.md 的「後端的自動部署」。
- 每個 prod 的腳本都依 EC2 上的 repo 所在的 commit 決定 image tag，取代現在的 `git rev-parse main`。
- README 的「The Development Workflow」第 5、6 步與「Deploying a New Version」改寫成自動部署，「Production」加上 AWS 與 GitHub 的一次性設定步驟、在 EC2 上手動部署的指令，以及部署前備份的還原方式。

### 刻意不做的事

- 部署期間的停機：重啟 container 時，`scripts/restart.sh` 用 `--force-recreate` 重建全部的 container（包含 db 與 redis），從開始重建到新的 container 通過 health check 之前，request 會失敗，這段時間跟現在 SSH 進 EC2 部署時一樣。
- 資料庫的定期備份與異地備份：EC2 上已經有一支不在這個 repo 的腳本，定期把資料庫的 dump 上傳到 GitHub 上的另一個 repo，這個 plan 不改動它。部署前的備份只放在資料庫所在的那台 EC2 上，用來還原這次 migration 造成的錯誤。
- 部署失敗時倒回 migration。

## 決策

### GitHub Actions 怎麼讓 EC2 部署

- 選項：
  1. GitHub Actions 用 OIDC 取得 AWS 的暫時 credential，透過 SSM Run Command 讓 EC2 部署。
  2. GitHub Actions 用存在 GitHub secret 的 SSH key 連進 EC2 執行 `make deploy`。
  3. 在 EC2 上跑 GitHub 的 self-hosted runner。
  4. EC2 定時檢查 Docker Hub 有沒有新的 image，自己部署，例如用 Watchtower 或 cron job。
  5. 用 AWS CodeDeploy 部署：每個 revision 帶著 `appspec.yml` 與部署用的 hook 腳本，由 EC2 上的 CodeDeploy agent 執行。
- 取捨：
  - 選 2 時，EC2 的 SSH port 要開給 GitHub-hosted runner 連線，而 runner 的 IP 範圍很大又會變動；SSH key 長期有效，外洩之後到換掉 key 之前，拿到 key 的人都能登入 EC2。
  - 選 3 時，GitHub 的文件建議 public repo 不要用 self-hosted runner。跑在這個 runner 上的 job 就在 prod 的 EC2 上執行，不用任何 credential 就能操作 EC2，而別人從 fork 開的 PR 也會觸發 workflow，PR 還可以改 workflow，讓 job 跑在這個 runner 上，PR 裡的程式碼就會在 prod 的 EC2 上執行；GitHub 提供的 runner 則是每個 job 都在用完就丟掉的 VM 上執行，從 fork 開的 PR 也拿不到部署用的 credential。另外，runner 也會跟 `api-server` 共用 EC2 的 CPU 與記憶體。
  - 選 4 時，Watchtower 只換 container，不會在換之前執行 migration；部署的結果也不會出現在 GitHub 上，失敗時開發者不會知道。
  - 選 5 時，CodeDeploy 會記錄每次部署的結果，hook 失敗時重新部署上一個成功的 revision，但要多一個放 revision 的 S3 bucket、在 EC2 上安裝 CodeDeploy agent，而且「比目前部署的 commit 早 merge 進 `main` 時跳過」這條規則與 migration 前的備份，仍然要自己寫成 hook 腳本。
  - 選 1 時，EC2 的 instance profile 要有 SSM 的權限，EC2 上也要有在執行的 SSM Agent，Ubuntu 的官方 AMI 預先裝好了 SSM Agent。
- 結論：選 1。EC2 不用開任何 inbound port，GitHub 也不存長期有效的 AWS credential；只有一台 EC2 時，選 5 多出來的設定比它省下的腳本多。

### GitHub Actions 能讓 EC2 執行的指令

- 選項：
  1. 自訂一份 SSM document，只接受要部署的 commit SHA 這一個參數，參數用 `allowedPattern` 限制成 40 個十六進位字元，內容固定是部署流程；IAM role 只能對 prod 的 EC2 執行這份 document。
  2. 用 AWS 內建的 `AWS-RunShellScript`，由 workflow 傳入要執行的指令。
- 取捨：選 2 時，拿到這個 IAM role 的人能在 EC2 上用 root 執行任何指令。選 1 時，開發者修改 document 之後要另外套用到 AWS，但 document 只負責用擁有 EC2 上 repo 目錄的 Linux 帳號，取出並執行 `origin/main` 上的部署腳本，檢查與部署的步驟都在 repo 的腳本裡修改。
- 結論：選 1。

### 部署時執行哪一份部署腳本

- 選項：
  1. `origin/main` 最新的 commit 裡的部署腳本，由 SSM document 與在 EC2 上手動部署的指令用 `git show` 取出來執行。
  2. EC2 上的 repo 所在 commit 的部署腳本，也就是部署開始前已經 checkout 的那一份。
  3. 要部署的 commit 的部署腳本。
- 取捨：
  - 選 2 時，部署途中切換 commit 會改到正在執行的檔案，而 Bash 是一邊執行一邊讀檔；某個 commit 改壞部署腳本之後，之後的每次部署都從這份壞掉的腳本開始，就算 merge 了修好部署腳本的 commit，部署仍然由壞掉的腳本執行；開發者手動把 repo 切到其他 commit 之後，執行的腳本也跟著變。
  - 選 3 時，如果開發者在 EC2 上手動部署這個 PR 之前的 commit，那個 commit 只有舊的 `deploy.sh`，而舊的 `deploy.sh` 會切回 `main` 並 pull，部署出來的就不是開發者指定的 commit；部署失敗時切回上一個 commit 的步驟，也要另外交給一份不會因為切換 commit 而被改到的腳本。
  - 選 1 時，部署任何 commit 都用最新的部署步驟，所以 `origin/main` 上的部署腳本要能部署比較舊的 commit，例如用那個 commit 的 `compose.prod.yaml`；腳本的路徑與參數改變時，要一起改 SSM document 並套用到 AWS。
- 結論：選 1。取出來的腳本不在 repo 的工作目錄裡，切換 commit 不會改到它；某個 commit 改壞部署腳本時，merge 修好的 commit 之後，下一次部署就用修好的腳本。

### 哪些 Push 會部署

- 選項：
  1. 每個 push 到 `main` 都 build 並部署。
  2. 用 `paths` 列出影響後端的路徑，push 改到這些路徑才部署。
  3. 用 `paths-ignore` 列出不影響後端的路徑，push 只改到這些路徑時不部署。
- 取捨：每次部署都會重建全部的 container，有一段時間 request 會失敗，而 2026-11-15 到 2026-12-15 之間 `main` 的 112 個 commit 只有 31 個改到後端、`reverse-proxy/`、`compose.prod.yaml`、`Makefile` 與 prod 用到的腳本。選 2 漏列一個影響後端的路徑時，只改到那個路徑的 merge 不會部署，prod 停在舊版也沒有任何提示；選 3 漏列一個不影響後端的路徑時，只會多部署一次。選 2 與選 3 都讓不部署的 commit 沒有 image，所以這些 commit 也不能在 EC2 上手動部署。
- 結論：選 3。

### 部署失敗時

- 選項：
  1. Repo 與 container 自動回到上一個部署的 commit，不倒回 migration，job 標成失敗。
  2. 停在失敗的狀態，job 標成失敗，等開發者處理。
- 取捨：新的 `api-server` 沒通過 health check 時，reverse-proxy 不會啟動，選 2 會讓網站一直連不上，直到開發者看到失敗並處理。選 1 不倒回 migration，因為 architecture.md 的「部署」要求資料庫的修改讓舊版的後端正常運作。
- 結論：選 1。

### 部署成功之後要回到舊版時

- 選項：
  1. 開發者 revert 有問題的 PR，revert 的 commit merge 進 `main` 之後由 GitHub Actions 自動部署；等不及 build 時，開發者在 EC2 上手動部署舊的 commit。
  2. 手動觸發 `deploy-backend.yaml` 時可以指定 `main` 上的任一 commit。
- 取捨：選 2 只把 prod 換回舊版，`main` 上仍然留著有問題的修改，下一次 merge 時會再部署出去，所以開發者仍然要 revert；SSM document 也要多一個參數，讓 GitHub Actions 觸發的部署能略過「比目前部署的 commit 早 merge 進 `main` 時跳過」這條規則。選 1 的 revert 要等 CI 與 build 跑完才會部署，所以急著回到舊版時，開發者要在 EC2 上手動部署。
- 結論：選 1。

### Migration 前的備份

- 選項：
  1. 有還沒套用的 migration 時，在 EC2 上用 `pg_dump` 備份資料庫，只留最近 3 份。
  2. 用 AWS API 建立 EBS snapshot。
  3. 不備份。
- 取捨：現在開發者 SSH 進 EC2 部署時，可以在 migration 之前自己備份；自動部署之後，migration 執行前沒有人在場，選 3 時出錯的 migration 就沒有備份可以還原。選 2 的 snapshot 存在 EC2 之外，EC2 的磁碟壞掉時也還在，但還原時要換掉整顆 volume。選 1 可以只還原出問題的 table，但備份跟資料庫在同一顆磁碟上。
- 結論：選 1。部署成功之後備份仍然留著，因為 migration 改錯資料時，部署流程檢查的 health check 與 scheduler 都不會失敗，通常要到部署之後有人用到那些資料才會發現。備份失敗時不執行 migration，部署照「部署失敗時」的結論處理。

### 部署的時間

- 選項：
  1. Merge 之後立刻部署。
  2. 只在盤後的固定時段部署。
- 取捨：選 1 時，開發者在盤中 merge，部署流程就會在盤中重啟 scheduler 與 `api-server`。選 2 時，急著上線的修正要等到那個時段。
- 結論：選 1。要避開盤中部署時，開發者在盤後才 merge。

### 部署前要不要人核准

- 選項：
  1. `Production` environment 不設 required reviewers。
  2. 設 required reviewers，每次部署前要在 GitHub 上核准。
- 取捨：`main` 的 ruleset 要求每個 merge 都經過 PR 與 required status checks，所以開發者 merge 這個動作本身就是核准。
- 結論：選 1。

## 做法要點

- 架構上的影響：自動部署之後，能 merge 進 `main` 的人就能在 prod 的 EC2 上執行程式碼。現在 SSH 進 EC2 部署時同樣執行 `main` 上的腳本，但執行前有開發者在場；自動部署之後，只剩 `main` 的 ruleset（PR、required status checks、commit 簽章）把關。
- 上線順序：merge 這個 PR 之前，使用者照 README 完成 AWS 與 GitHub 的一次性設定，包含讓 EC2 上的 `git fetch` 不需要互動就能執行，例如把 remote 改成 HTTPS 的網址。這個 PR 改到 workflow，所以 merge 之後 workflow 會部署 merge commit，這次部署由 `origin/main` 上的新部署腳本執行，部署失敗時，EC2 上的 repo 與 container 回到這個 PR 之前的 commit。
- 實作前向使用者確認 EC2 上 repo 的路徑、擁有這個目錄的 Linux 帳號、AWS 的 region 與 EC2 的 instance ID。SSM Run Command 預設用 root 執行指令，而 `.env`、Docker 的權限與 git 的設定都屬於那個帳號，所以 SSM document 要改用那個帳號執行部署流程。
- 部署腳本自己執行 pull image、migration 與重啟 container，把要部署或要回到的 commit 明確設成 `IMAGE_TAG`，不呼叫 EC2 上的 repo 所在的 commit 裡的 make target，因為部署失敗或在 EC2 上手動部署時，repo 可能切到這個 PR 之前的 commit，那些 commit 的腳本沒有設定 `IMAGE_TAG` 時會用 `git rev-parse main` 決定 image tag。重啟 container 時不像現在的 `make restart-and-recycle` 一樣清掉不用的 image，因為 `make restart-and-recycle` 會在 health check 之前就清掉上一個部署的 commit 的 image。
- EC2 上的 repo 停在這個 PR 之前的 commit 時，那個 commit 的 `Makefile` 還有舊的 `deploy` target，所以 README 寫明在 EC2 上手動部署時執行 README 裡的指令，不執行 `make deploy`。
- 因為連續 merge 時，各個 workflow run 的 build 不一定照 merge 的順序完成，所以要部署的 commit 比目前部署的 commit 早 merge 進 `main` 時，EC2 上的部署流程會跳過由 GitHub Actions 觸發的部署，prod 才不會倒回舊版；workflow 的 concurrency 讓同一時間只有一個 workflow run 在部署，EC2 上的鎖再擋下 GitHub Actions 觸發的部署與在 EC2 上手動部署同時執行。
- 安全設定的細節：
  - IAM role 的 trust policy 只接受 `token.actions.githubusercontent.com` 發的 token，`aud` 是 `sts.amazonaws.com`，`sub` 是 `repo:bingyangchen/taigu:environment:Production`。
  - `Production` environment 的 deployment branch 只允許 `main`。
  - IAM role 對 prod 的 EC2 與部署用的 SSM document 有 `ssm:SendCommand`，另外只有讀取執行結果的權限。
  - Workflow 預設的 `permissions` 只有 `contents: read`，只有部署的 job 有 `id-token: write`，部署的 job 也不拿 Docker Hub 的 secret。
  - 部署的 job 用到的第三方 action，例如 `aws-actions/configure-aws-credentials`，用完整的 commit SHA 固定版本。
  - EC2 的 IAM instance profile 要有 `AmazonSSMManagedInstanceCore`。
- Scheduler 的 container 在 `compose.prod.yaml` 裡沒有設定 `healthcheck`，所以部署流程在重啟 container 之後等一段固定的時間（例如 30 秒），再確認 scheduler 的 container 還在執行，而且 `docker inspect` 回傳的 `RestartCount` 是 0；讓 `main.py` 一啟動就失敗的錯誤，例如 import 失敗或設定錯誤，會在這段時間內讓 scheduler 的 container 停止或重新啟動。
- 這個 repo 是 public repo，任何人都看得到 workflow run 的 log，而部署的 job 會把 EC2 上的輸出寫進 log，所以部署腳本不能印出 `.env` 的值或其他 credential，例如不開 `set -x`、不印出環境變數。
- `GetCommandInvocation` 回傳的 stdout 有長度上限（AWS 文件寫的是前 24,000 個字元），所以部署流程的輸出要精簡，例如 `docker pull` 加上 `--quiet`，失敗時的錯誤訊息才不會被截掉。
- 實作要在 merge 前驗證部署流程的以下每一條路徑：
  - 部署成功。
  - 要部署的 commit 不在 `origin/main` 上。
  - 由 GitHub Actions 觸發時，要部署的 commit 比目前部署的 commit 早 merge 進 `main`。
  - 由 GitHub Actions 觸發時，要部署的 commit 就是目前部署的 commit。
  - 在 EC2 上手動部署比目前部署的 commit 早 merge 進 `main` 的 commit。
  - 在 EC2 上手動部署目前部署的 commit。
  - 要部署的 commit 沒有 image。
  - 備份或 migration 失敗。
  - 重啟 container 失敗。
  - `api-server` 沒通過 health check。
  - Scheduler 啟動之後停止或重新啟動。
  - 清掉不用的 image 失敗。
  - EC2 上的 repo 停在其他 commit 時部署。
  - 沒有既有的 `api-server` container 時部署失敗。
  - 部署失敗，回到這個 PR 之前的 commit，也就是 merge 之後的第一次部署失敗。
  - 在 EC2 上手動部署這個 PR 之前的 commit。

  驗證不能在 prod 的 EC2 上製造失敗，驗證方式由實作決定。
- 待驗證：workflow run 失敗時，GitHub 預設會寄信給觸發這次 workflow run 的人，而 push 到 `main` 時，觸發的人應該是 merge 的人。實作要確認使用者 merge 之後部署失敗時收得到通知，收不到的話，在 PR 裡寫出要在 GitHub 的哪個設定打開通知。
