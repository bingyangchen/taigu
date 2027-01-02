# 部署

## 上線順序與 Migration

```mermaid
flowchart LR
  repo("GitHub 上的 repo") --> pages("Cloudflare Pages<br/>Build 前端並提供網頁")
  repo --> actions("GitHub Actions<br/>Push 到 main 時 build image 並部署")
  repo --> builds("Workers Builds<br/>部署檢查備份的 Worker")
  actions --> hub("Docker Hub")
  actions -->|SSM Run Command| ec2("AWS EC2")
  hub --> ec2
```

各個部分的上線方式如下：

- 前端：Cloudflare Pages build 完就自動上線，設定見 frontend-build.md 的「Cloudflare Pages 專案的設定」。
- 後端的 container（`api-server` 與 `scheduler`）與 `backup` container：GitHub Actions build 完 image 之後才部署，流程見「後端的自動部署」。
- 檢查備份的 Cloudflare Worker：由 Workers Builds 部署，設定見 [backup.md](backup.md) 的「沒有新的備份時通知開發者」。

前端與後端的新版本不會同時上線，所以修改 API 或資料庫時，要讓 prod 上的前端在後端部署前後都能正常運作。

部署時先執行 migration 再重啟 container。部署失敗時，container 會回到上一個部署的 commit，但 migration 不會倒回，舊版後端就會用新的資料庫結構執行。所以修改資料庫時，也要讓舊版後端能正常運作。唯一的例外是新版後端也會拒絕的資料，例如超過新字數上限的文字，舊版後端儲存這種資料時可以失敗。

## 不相容的 API 修改

後端修改 API 之後，還沒換成新版的前端如果會出錯，這項修改就是不相容的 API 修改，例如刪除 endpoint、刪除回應的欄位、改掉欄位的名稱，或多要求一個參數。只增加 endpoint 或回應的欄位不算。

後端不用一直支援舊版前端，因為後端會拒絕太舊的前端（UPDATE-R3），前端被拒絕之後會換成新版，或請使用者換頁或重新整理（UPDATE-R4）。前端算不算太舊，由以下兩個常數決定：

- 前端的 API 版本號：寫在前端的程式碼裡，前端送出 request 時帶給後端。這個數字只能變大，前端改回之前的用法時也要再加一。
- 後端接受的最低 API 版本號：寫在後端的程式碼裡，前端的 API 版本號比它小就是太舊。

> 設計理由：前端的 API 版本號由開發者自己寫，不在 build 時自動產生（例如用 build 的時間），因為自動產生的話，程式碼裡沒有這個數字，`make test` 與 PR 的檢查就不能比對兩個常數，也就擋不下寫錯的最低 API 版本號，後端可能會拒絕所有的使用者。完整討論見 [0030](../../plans/archive/0030-auto-update-frontend.md)。

### 分成三個 PR 上線

不相容的修改依序用三個 PR 上線：

1. 後端同時支援要修改的 API 的新舊兩種用法。
2. 前端改用新的用法，前端的 API 版本號加一。
3. 後端刪掉舊的用法，後端接受的最低 API 版本號改成第二個 PR 的 API 版本號。

每個 PR 都要等前一個部署完才能 merge。第三個 PR 還要等新版前端上線至少一天，這時幾乎沒有人還在用舊版前端，所以後端開始拒絕時，很少有人的操作會失敗（UPDATE-R4）。

兩個常數不一樣，就表示後端還在支援舊版前端。

> 設計理由：不相容的修改要分成三個 PR，否則會有一段時間，使用者正在用的前端跟後端不相容。
>
> - 前兩步放在同一個 PR：前端比後端早上線，中間有一兩分鐘是新版前端呼叫舊版後端，這段時間新的用法還不存在。改成後端部署成功之後才上線前端，可以避免這個問題，但是後端部署失敗時，前端就不能上線；revert 時也會有一兩分鐘是新版前端呼叫舊版後端。
> - 後兩步放在同一個 PR：新版前端上線一兩分鐘之後，後端就開始拒絕舊版前端，還沒換頁的使用者儲存時都會失敗。Revert 時也會有一兩分鐘是舊版前端呼叫已經刪掉舊用法的後端。
>
> 完整討論見 [0030](../../plans/archive/0030-auto-update-frontend.md)。

### 比對前端與後端的 API 版本號

後端接受的最低 API 版本號大於前端的 API 版本號時，後端會拒絕所有的使用者。為了避免這種情況，`make test` 與 PR 的檢查會比對這兩個常數，發現前端的 API 版本號比較小，檢查就失敗。

在 Cloudflare Pages 把前端 rollback 到之前的版本時，不會經過這項檢查，所以開發者要先確認那個版本的 API 版本號夠大，後端不會拒絕。

### API 版本號怎麼傳給後端

前端把 API 版本號放在 `Accept` header 的參數，例如 `Accept: application/json; version=1`。每個送給後端的 request 都要帶。

> 設計理由：API 版本號放在 `Accept`，版本號加一時就不用換網址，讀取資料時瀏覽器也不會多送 preflight。其他做法都只做得到其中一點。
>
> - 寫在網址裡，例如 `/api/v2/`：版本號每加一次，連沒有修改的 endpoint 也要換網址。只對特定網址生效的設定，也要涵蓋每個版本號的網址，例如 `reverse-proxy/nginx.conf` 替 `google-login` 與 `refresh-token` 另外設定的 rate limit。
> - 用自訂的 header：prod 的前端與後端不同網域，所以瀏覽器在讀取資料之前也要先送 preflight，每個網址都多一次往返。
>
> 用 Chromium 156 與 iOS 26.2 模擬器的 Safari 實測，`Accept` 加上參數時不會送 preflight。完整討論見 [0030](../../plans/archive/0030-auto-update-frontend.md)。

後端在檢查 CSRF 與登入狀態之前檢查 API 版本號。拒絕時，後端回 406，帶著 `message` 與前端用來判斷這種情況的 `code`，也帶著跟其他回應一樣的 CORS header。

> 設計理由：後端拒絕時不回 401 或 403，因為前端收到 401 會先更新 access token，收到 403 會當成 CSRF 檢查失敗。

新增的 endpoint 如果不是由前端呼叫，例如讓外部服務通知後端的 endpoint 或 health check，就要讓這個 endpoint 跳過 API 版本號的檢查，因為送來的 request 沒有帶 API 版本號，不跳過的話，後端會拒絕。

## Prod 的主機

Prod 的所有 container 都在同一台 EC2 上執行。這台 EC2 只有 1 GB 記憶體，另外設定了 1 GB 的 swap，作業系統、所有 container 與同時執行的 cron job 佔用的記憶體加起來，要放得進實體記憶體；外部資料大到整份載入就放不進實體記憶體時（例如證交所的證券清單），cron job 要邊讀邊處理。

> 設計理由：cron job 要放得進實體記憶體，因為 container 都在執行時，這台 EC2 可用的記憶體只剩幾百 MB，`update_securities` 曾經在把整份證券清單建成 DOM 樹時，被 OOM killer 結束。Swap 只用來應付作業系統更新這類短暫的記憶體尖峰，每天都會執行的 cron job 不能用到 swap，因為用到 swap 時，同一台 EC2 上的 API 與資料庫都會變慢。完整討論見 [plan 0028](../../plans/archive/0028-prod-oom-and-origin-access.md)。

### 只接受經過 Cloudflare 的連線

`api.taigu.tw` 的 DNS 紀錄開著 Cloudflare 的 proxy，瀏覽器的 request 先到 Cloudflare 的節點，再由 Cloudflare 轉給 EC2。EC2 的 security group 只讓 Cloudflare 公布的 IP 範圍連到 80 與 443 port，所以 request 沒辦法繞過 Cloudflare 直接連到 reverse-proxy；Cloudflare 公布的 IP 範圍改變時，開發者要一起更新 security group。Reverse-proxy 取得來源 IP 的方式也以這條規則為前提（見 usage-limits.md 的「Reverse-Proxy 對來源的限制」），所以要放寬這條規則的話，得先改掉那個方式。

> 設計理由：`api.taigu.tw` 的 DNS 紀錄不改成 DNS only、讓瀏覽器直接連到 EC2，因為那樣 API 就沒有 Cloudflare 的 WAF，Cloudflare 也不再替 API 擋應用層的 DDoS 攻擊。代價是實測時，Cloudflare（Free 方案）把中華電信固網的 request 導到聖荷西的節點，每個 API request 都要往返美國一次，往返的時間遠多於後端處理 request 的時間；改用手機的行動網路連線時，Cloudflare 則把 request 導到台北的節點。完整討論見 [plan 0028](../../plans/archive/0028-prod-oom-and-origin-access.md)。

這個 security group 也套用在 leechai.app 的 EC2 上，那台 EC2 同樣只接受經過 Cloudflare 的連線。這個 security group 的每條規則都同時作用在兩台 EC2 上，所以新增、刪除或修改規則時，結果要兩台都適用；只有其中一台需要的改動，要先讓兩台 EC2 各自使用自己的 security group 再改。Taigu 換主機時，這個 security group 與它的規則要留給 leechai.app 的 EC2 繼續使用。

## 後端的自動部署

GitHub Actions 觸發部署時，會等 EC2 上的部署流程跑完，部署失敗時把這次的 workflow run 標成失敗。部署後端的 workflow（`.github/workflows/deploy-backend.yaml`）的規則如下：

- Push 到 `main` 時，GitHub Actions build image 並部署這個 commit。只改到 workflow 的 `paths-ignore` 列出的檔案時例外，不 build image 也不部署。
- 開發者在 `main` 上手動觸發這個 workflow 時，不管 `main` 最新的 commit 改到哪些檔案，GitHub Actions 都會 build 這個 commit 並交給 EC2 部署。
- 這個 workflow 只在 `main` 分支執行。

> 設計理由：手動觸發這個 workflow 時不能指定 commit，因為要回到舊版時，開發者 revert 有問題的 PR，讓 `main` 與 prod 維持同一個版本；只把 prod 換回舊版的話，`main` 上有問題的修改會在下一次 merge 時再部署出去。急著回到舊版、等不及 build 時，開發者在 EC2 上手動部署。完整討論見 [0025](../../plans/archive/0025-backend-auto-deploy.md)。

EC2 上的部署流程由 `origin/main` 最新的 commit 裡的 `scripts/prod/deploy.sh` 執行：SSM document 與開發者在 EC2 上手動部署時執行的指令，都先 `git fetch`，再用 `git show` 取出這支腳本執行，並把要部署的 commit SHA 傳給它。在 EC2 上手動部署的指令寫在 [`docs/guides/operations.md`](../../guides/operations.md)，不放在 `Makefile`，因為 EC2 上的 repo 可能停在比較舊的 commit，那個 commit 的 `Makefile` 不一定跟 `origin/main` 上的部署腳本相符。

改 `scripts/prod/deploy.sh` 的路徑或參數時，要一起改 SSM document 與 `docs/guides/operations.md` 裡在 EC2 上手動部署的指令，並把 SSM document 套用到 AWS。

> 設計理由：不執行 EC2 上的 repo 工作目錄裡的部署腳本，因為部署途中切換 commit 會改到正在執行的檔案，而 Bash 是一邊執行一邊讀檔；而且某個 commit 改壞部署腳本之後，之後的每次部署都會從壞掉的腳本開始。不執行要部署的 commit 裡的部署腳本，因為開發者在 EC2 上手動部署的如果是自動部署上線之前的 commit，那個 commit 裡沒有新的部署腳本。完整討論見 [0025](../../plans/archive/0025-backend-auto-deploy.md)。

部署流程如下：

```mermaid
flowchart TD
  start("收到要部署的 commit") --> on_main{"在 origin/main 上？"}
  on_main -->|否| failed("部署失敗")
  on_main -->|是| by_actions{"由 GitHub Actions 觸發？"}
  by_actions -->|否| checkout
  by_actions -->|是| older{"比目前部署的 commit 早 merge 進 main？"}
  older -->|是| skipped("不部署，回報成功")
  older -->|否| checkout
  subgraph steps["部署步驟"]
    checkout("把 repo 切到這個 commit") --> pull("Pull image") --> pending{"有還沒套用的 migration？"}
    pending -->|是| backup("備份資料庫") --> migrate("執行 migration")
    pending -->|否| migrate
    migrate --> restart("重啟 container") --> running{"api-server 與 scheduler 都正常執行？"}
  end
  running -->|是| succeeded("部署成功，清掉不用的 image")
  running -->|否| rollback("Repo 與 container 回到上一個部署的 commit")
  steps -->|任一步失敗| rollback
  rollback --> failed
```

> 設計理由：要部署的 commit 比目前部署的 commit 早 merge 進 `main` 時，部署流程跳過由 GitHub Actions 觸發的部署，因為連續 merge 時，各個 workflow run 不一定照 merge 的順序 build 完，比較早 merge 的 commit 如果比較晚 build 完，部署之後 prod 就會換回比較舊的版本。要部署的 commit 就是目前部署的 commit 時不跳過，因為 GitHub Actions 只有在開發者手動觸發或重新執行 workflow 時，才會再部署同一個 commit。完整討論見 [0025](../../plans/archive/0025-backend-auto-deploy.md)。

圖上沒畫出來的規則：

- 部署流程把既有的 `api-server` container 的 image tag 當成目前部署的 commit，不看 EC2 上的 repo 在哪個 commit，因為開發者可以手動切換 repo 所在的 commit。沒有既有的 `api-server` container 時（例如 EC2 剛架設好時），部署流程照常部署，失敗時只回報部署失敗。
- `db` 或 `redis` 的 image 或設定改變時（`db` 的設定包括整份 `.env`），部署流程在檢查 migration 時就會換掉那個 container，不會等到「重啟 container」。換的時候，使用者的 request 會短暫失敗。如果部署在「重啟 container」之前失敗，已經換掉的 container 不會自動換回來。
- 「備份資料庫」用 `backup` container 把備份存到 Backblaze B2（見 [backup.md](backup.md)）。Backblaze B2 故障時，有 migration 的部署會失敗，要等它恢復之後再部署。
- 部署流程把 repo 切到要部署的 commit，因為 `compose.prod.yaml` 與 reverse-proxy 的設定檔都從 repo 讀取。
- 圖上的「api-server 與 scheduler 都正常執行」指的是經過 reverse-proxy 的 `/api/health/` 回 200，而且 scheduler 的 container 重啟之後持續執行，沒有被 Docker 再重啟。
- GitHub Actions 觸發的部署與開發者在 EC2 上手動執行的部署共用一個鎖，同一時間只有一個部署在執行。
- 在 EC2 上手動部署時不跳過比目前部署的 commit 早 merge 進 `main` 的 commit，所以開發者指定這樣的 commit，就能手動回到那個版本，但 migration 一樣不倒回。「上線順序與 Migration」只要求資料庫的修改讓上一個部署的 commit 正常運作，所以要回到比上一個部署的 commit 更早 merge 進 `main` 的 commit 之前，開發者要確認那個版本跟目前的資料庫結構相容。
- 盤中部署時，重啟 container 的期間使用者的 request 會失敗，scheduler 也不會更新即時行情。

> 設計理由：GitHub Actions 透過 SSM Run Command 讓 EC2 部署，因為用 SSH 連進 EC2 的話，要把 SSH port 開給 GitHub-hosted runner，也要在 GitHub 存長期有效的 SSH key。其他做法也各有缺點。
>
> - 在 EC2 上跑 self-hosted runner：別人從 fork 開 PR 時，可以改 workflow，讓 job 跑在這個 runner 上，PR 裡的程式碼就會在 prod 的 EC2 上執行。
> - 讓 EC2 自己定時檢查新版本：部署失敗不會出現在 GitHub 上。用 Watchtower 的話，也不會在換 container 之前執行 migration。
> - AWS CodeDeploy：要在 EC2 上多裝一個 agent，而且「比目前部署的 commit 早 merge 進 `main` 時跳過」這條規則與 migration 前的備份，仍然要自己寫成 hook 腳本。
>
> 完整討論見 [0025](../../plans/archive/0025-backend-auto-deploy.md)。

SSM 送達指令與執行指令的時限加起來，要比 workflow 的部署 job 的時限短，也要比這個 job 用 OIDC 取得的 AWS credential 的有效時間（1 小時）短，job 才讀得到部署的結果。

除了 `db` 與 `redis`，部署流程要到「重啟 container」這一步才把 container 換成要部署的 commit。所以 SSM 在這之前中止部署腳本時，後端仍然執行上一個部署的 commit，但是 `db` 與 `redis` 可能已經換掉了。從「重啟 container」開始的步驟（包含 rollback）都有時限。SSM 的執行時限要比以下時間加起來長，否則 SSM 可能在 rollback 完成之前中止部署腳本：

- 等鎖的時間。
- 備份的時限。
- 一般部署時，「重啟 container」之前的其他步驟花的時間。
- 從「重啟 container」開始，每個步驟的時限。

### 部署的權限

GitHub 不存 AWS 的 access key，GitHub Actions 每次部署時用 OIDC 取得暫時的 credential。部署用的 SSM document 與 IAM role 的 policy 以檔案放在 repo 裡，套用到 AWS 的步驟寫在 `docs/guides/operations.md`；`Production` environment 則設定在 GitHub 的 repo 設定頁。

以下幾層限制讓 GitHub Actions 只能部署 `main` 上的 commit：

- IAM role 只接受 `Production` environment 的 job 拿到的 OIDC token，而 `Production` environment 只允許 `main` 分支使用。
- IAM role 只能對 prod 的 EC2 執行部署用的 SSM document。
- SSM document 只接受要部署的 commit SHA 這一個參數，所以 GitHub Actions 只能讓 EC2 執行部署流程，沒辦法略過部署流程裡的檢查。
- EC2 上的部署流程不部署 `origin/main` 以外的 commit。

> 設計理由：不用 AWS 內建的 `AWS-RunShellScript`，因為拿到這個 IAM role 的人就能透過 `AWS-RunShellScript` 在 EC2 上用 root 執行任何指令。完整討論見 [0025](../../plans/archive/0025-backend-auto-deploy.md)。

## Merge 前的檢查

`main` 的 GitHub ruleset 把 `.github/workflows/lint-and-test.yaml` 的 lint、測試、API 版本號的比對（見「比對前端與後端的 API 版本號」）與前端的 build 設成 required status checks，所以 PR 要通過這些檢查才能 merge 進 `main`。Ruleset 設定在 GitHub 的 repo 設定頁，不在 repo 的檔案裡。

> 設計理由：不用 pre-push hook 跑檢查，因為開發者能用 `--no-verify` 跳過 hook，沒在自己的 clone 裝 hook 的開發者 push 時也不會跑檢查，所以 hook 擋不住沒通過檢查的程式碼進到 PR，卻讓每次 push 都要等全部檢查跑完。PR 不是 draft 時，CI 在每次 PR 更新時會跑同樣的檢查，並且 build 前端，不過不跑 `tests/integration/`。後端與前端的檢查，各自只在 PR 改到會影響那一邊的檔案時才跑。

PR 剛轉成 ready for review、新的 `lint-and-test.yaml` run 還沒開始時，ruleset 會把 draft 期間被跳過的檢查當成通過（用 `main` 的 ruleset 實測），所以不要讓 auto-merge 或 bot 在這時 merge。

## 升級套件與 Image

Dependabot 每週依 `.github/dependabot.yml` 的設定，檢查 `api-server/poetry.lock` 裡的 Python 套件，以及 Dockerfile 與 Compose 檔裡的 image。有新版時，Dependabot 會開 PR，由開發者看過 release notes，再決定要不要 merge。

Dependabot 每週把 Python 套件的小版本更新，以及這些更新需要一起升級的套件，合併成一個 PR，所以裡面可能有大版本。其他大版本則各開一個 PR。在開發者升級到那個大版本，或在它的 PR 留言 `@dependabot ignore this major version` 之前，每週的 PR 不會包含同一個套件的小版本更新。所以不想升級時，一定要留言。

遇到嚴重的漏洞時，開發者要自己升級，不能只等 Dependabot 開 PR，原因如下：

- 套件有漏洞時，GitHub 不一定會發 alert。就算發了 alert，Dependabot 也不一定會開 PR。在這個 repo 的紀錄裡，有幾次發了 alert 之後，Dependabot 沒有執行更新，也沒有留下錯誤訊息，而 GitHub 的文件沒有說明什麼情況會這樣。
- Image 有漏洞時，GitHub 不會發 alert，Dependabot 也要等修好的新版發布滿 7 天才會開 PR。

### 官方重新發布的 Image

官方會定期重新發布最新小版本的 image。Tag 不變，但是裡面的系統套件會換成修好漏洞的版本。GitHub Actions 每次部署後端時，都會用到重新發布的 image。急著修漏洞時，開發者可以手動觸發部署後端的 workflow。

> 設計理由：Compose 檔裡 PostgreSQL、Redis 與 nginx 的 image，以及 Dockerfile 用的官方 image，都只固定 tag，不固定 digest。固定 digest 的話，要等開發者 merge PR，才會用到重新發布的 image。只固定 tag 也有代價：重新發布的 image 不經過 PR 就會部署到 prod，有問題時，rollback 也不一定換得回原本的 image。

### Image 使用的 Debian 版本

PostgreSQL 的 image tag 一定要寫出 Debian 的版本，例如 `16.16-bookworm`。沒有寫的話，升級小版本時可能會連 Debian 一起換掉，例如 `16.8` 用的是 bookworm，`16.16` 用的卻是 trixie。

替 PostgreSQL 的 image 換 Debian 版本之前，開發者必須先規劃怎麼重建 index。不同版本的 Debian 排序文字的結果可能不同，既有的 index 卻維持原本的順序，所以沒有重建的話，查詢可能漏掉資料，unique constraint 也可能擋不住重複的資料。

官方只替最近兩個 Debian 版本發布 Python 與 PostgreSQL 的 image，而 Dependabot 不會自己換 Debian 版本。所以 Debian 推出新版本之前，開發者要先換掉這兩種 image 用的舊版本，例如在 trixie 的下一版推出之前，先把 bookworm 換成 trixie。否則 Dependabot 之後不會再替這兩種 image 開 PR。

## Scheduler 執行的 Cron Job

Scheduler 沒有自己的 cron job 程式：它的 image 以同一個 tag 的 `api-server` image 為基礎，每個 cron job 都執行後端的一個 management command。

除了抓即時行情的 command，每個 cron job 執行的 command 最多執行 2 小時，時間到了還沒執行完，scheduler 就會結束它。所以新增或修改 cron job 時，要確認它在 2 小時內執行得完。有些 command 執行到最後才寫入資料庫，例如 `update_securities`，中途被結束就不會存下任何資料。

Command 不用替沒有處理的 exception 另外記 log，因為 cron job 發生以下情況時，scheduler 會記 ERROR 並通知開發者（見 [logging.md](logging.md)）：

- Exit code 不是 0。
- 執行滿 2 小時而被結束。
- 錯過執行時間，或因為上一次還沒執行完而被略過。抓即時行情的 cron job 例外，因為 scheduler 一分鐘後就會再執行一次。

Scheduler 重新啟動時（例如部署），正在執行的 cron job 會中斷，原本該在這段時間執行的 cron job 也不會補執行。錯過執行時間的 cron job 不會有通知，因為重新啟動後的 scheduler 不知道哪些 cron job 錯過了。中斷的 cron job 也可能沒有通知，因為 scheduler 可能還沒記 ERROR 就停止了。

抓即時行情的 cron job（MKT-R1）執行的 management command 跟其他 cron job 不同，啟動之後一直執行到 14:00 才結束。週一到週五 09:00 到 13:59，scheduler 每分鐘檢查這個 command 有沒有在執行，沒有就啟動它，所以 scheduler 重新啟動（例如部署）或這個 command 中途結束之後，scheduler 會在一分鐘內再啟動這個 command；scheduler 停止時也結束這個 command。

> 設計理由：由 scheduler 檢查並啟動這個 command，抓即時行情的時間就能跟其他 cron job 一樣寫在 `scheduler/jobs.py` 裡。另外開一個 container 執行的話，要靠 Docker 的 restart policy 重新啟動這個 command，而 restart policy 沒辦法設定交易時段，所以這個 command 得整天執行，自己判斷什麼時候開始與停止抓行情。
>
> 沒有讓 scheduler 每分鐘直接執行這個 command，因為上一次還沒結束時，APScheduler 會略過這一次，並記一筆 WARNING，一天會多出約 300 筆不需要處理的 log。
>
> 完整討論見 [0027](../../plans/archive/0027-realtime-quotes-every-30-seconds.md)。

這個 command 沒有執行時間的上限，卡住時 scheduler 不會結束它，也不會通知開發者。所以它送 request 給證交所與讀取 Redis 時都設了 timeout，之後加上會等待其他服務的步驟時，也要設 timeout。寫入資料庫時沒有設，因為後端沒有任何程式會長時間鎖住行情的資料。

這個 command 每次寫入股票的行情或盤中走勢的資料點時，都在記憶體裡記下這筆行情的資料時間與抓取時間，用來判斷之後抓到的行情能不能寫入（MKT-R1、MKT-R27）。這份紀錄只在同一個 process 裡有效，所以必須遵守以下限制：

- 同一時間只能有一個 process 執行這個 command。舊的 process 結束之前，scheduler 不能啟動新的 process。
- 交易時段只有這個 command 可以寫入 `Security` 的 `quote_date`、`quantity`、`price` 與 `fluct_price`，以及 `StockPricePerMinute` 與 `MarketIndexPerMinute`。
  - 例外：開發者手動執行的 `correct_securities_history` 可以改正 `price` 與 `fluct_price`，因為已下市或停止買賣的股票沒有新的行情，不改正的話，錯的價格會一直留著。
  - `correct_securities_history` 改正時，必須在同一個 SQL `UPDATE` 裡確認 `quote_date` 仍是要改正的那一天，才不會蓋掉剛寫入的新行情。

> 設計理由：不把資料時間與抓取時間存進資料庫，因為 `Security`、`StockPricePerMinute` 與 `MarketIndexPerMinute` 都要為此加上欄位，好處卻很小。代價是這個 command 在交易時段重新啟動之後，最初幾次抓到的行情即使比較舊，也會蓋掉上次執行時寫入的行情，但兩者通常只差一點。

這個 command 先抓有人在看的股票（MKT-R26）。有人在看的股票由後端的 API 在前端抓價格時記到 Redis，這個 command 再從 Redis 讀取。以後新增讓前端定時抓股票價格的 endpoint 時，那個 endpoint 也要把前端抓的股票記到 Redis，否則這些股票會被當成沒有人在看，使用者看到的價格會比較舊。

## 回補資料

需要連外部服務才能回補的資料，由開發者在 prod 手動執行 management command 回補。什麼時候要執行哪個 command，寫在 [`docs/guides/operations.md`](../../guides/operations.md) 的「Backfilling Market Data」。

> 設計理由：不用 Django 的 data migration 回補，因為 migration 也會在 CI 與測試這些不該連外部服務的環境執行。完整討論見 [plan 0015](../../plans/archive/0015-securities-tax-rates.md)。
