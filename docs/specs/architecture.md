# 技術架構

## 服務

### Prod 環境

```mermaid
flowchart LR
  browser("瀏覽器") --> cloudflare("Cloudflare")
  cloudflare --> pages("Cloudflare Pages<br/>前端：React、TypeScript")
  cloudflare --> proxy
  subgraph ec2 ["AWS EC2"]
    proxy("reverse-proxy<br/>Nginx") --> api("api-server<br/>Django")
    api --> db[("PostgreSQL")]
    api --> redis[("Redis")]
    scheduler("scheduler<br/>APScheduler") --> db
    scheduler --> redis
  end
```

### Dev 環境

```mermaid
flowchart LR
  browser("瀏覽器") --> proxy
  device("其他裝置") -->|tunnel 開著時| cloud("Cloudflare")
  cloud --> cloudflared
  subgraph local ["開發者的本機"]
    cloudflared("cloudflared") --> proxy
    proxy("reverse-proxy<br/>Nginx") -->|/api| api("api-server<br/>Django")
    proxy -->|/design/| design("design-server<br/>design/ 的草稿")
    proxy -->|其他路徑| frontend("前端的 dev server<br/>React、TypeScript")
    api --> db[("PostgreSQL")]
    api --> redis[("Redis")]
    scheduler("scheduler<br/>APScheduler") --> db
    scheduler --> redis
  end
```

Dev 環境的每個服務都是本機的 container，前端與後端都在 `local.taigu.tw` 這個網域，所以前端的 request 不像 prod 那樣跨網域（cookie 的設定見「登入」）。

#### 從其他裝置連到 Dev 環境

開發者執行 `make tunnel` 時，Cloudflare 把 `.env` 的 `TUNNEL_HOST` 這個 `taigu.tw` 子網域（以下稱 tunnel 網址）收到的 request 轉給 dev 的 reverse proxy，tunnel 的設定步驟寫在 [`docs/guides/development.md`](../guides/development.md)。其他裝置在 tunnel 網址上可以登入測試帳號（見「Dev 環境的測試帳號登入」）。

Google 登入與更換綁定的 Google 帳號在 tunnel 網址上也能用，因為 dev 的 OAuth client 登記了 tunnel 網址的 `/login` 與 `/settings/account-binding` 這兩個 redirect URI（見「Dev 與 Prod 用不同的 OAuth Client」）。

綠界付款在 tunnel 網址上不能用，因為付款完成後，綠界把瀏覽器帶回 `local.taigu.tw` 底下的網址，其他裝置連不到這個網域。

> 設計理由：其他裝置透過 tunnel 連進來，不在 Wi-Fi 下直接連開發者本機的 IP，因為直接連的話，每台裝置都要另外安裝 mkcert 的 CA 並設定 `local.taigu.tw` 的 DNS，而且用行動網路的裝置連不到開發者本機的 IP。

##### 用 Cloudflare Tunnel 開 Tunnel

`make tunnel` 用 Cloudflare Tunnel 的 named tunnel，每位開發者各自有一個 tunnel 與子網域。

> 設計理由：Cloudflare Tunnel 每個方案都能用，不另外收費，Cloudflare 的文件也沒有寫傳輸額度，而且 `taigu.tw` 的 DNS 本來就由 Cloudflare 管理，子網域不用另外買。不用 ngrok 的免費方案，因為它有每月的傳輸額度，用完之後 tunnel 就不能用。不用 trycloudflare.com 的 quick tunnel，因為它的網址每次都不同，後端就沒辦法只多接受一個固定的子網域（見「後端只多接受 `TUNNEL_HOST` 這個子網域」）。不用 Tailscale Funnel，因為它有不公開、也不能調整的頻寬上限。

##### Tunnel 網址沒有存取限制

打開 tunnel 網址之前，不用先輸入帳號密碼或用 Google 登入。子網域不加上隨機字串，可以用 `dev.taigu.tw` 這類常見的名稱。

> 設計理由：這是專案負責人的決定，讓開發者在其他裝置上打開網址就能開始測試。代價是 tunnel 開著的期間，知道網址的人都能登入測試帳號，也連得到前端的 Vite dev server、`/design/` 的草稿，以及 `DEBUG` 開啟時 Django 的錯誤頁，所以開發者只在需要時執行 `make tunnel`，用完就執行 `make stop-tunnel` 關掉。網址每次都一樣，而且 `dev.taigu.tw` 這類常見的子網域名稱，別人用子網域字典掃描 `taigu.tw` 就找得到，不必等網址外流。專案負責人接受這個代價。

##### 後端只多接受 `TUNNEL_HOST` 這個子網域

`.env` 沒有設定 `TUNNEL_HOST` 時，`make tunnel` 不會開啟 tunnel。`ENV` 是 `dev` 時，後端在 `ALLOWED_HOSTS` 與 `CSRF_TRUSTED_ORIGINS` 裡只多加上 `TUNNEL_HOST` 這個子網域。後端要加上這個子網域，是因為 cloudflared 轉給 reverse proxy 的 request 保留原本的 `Host` header（用 cloudflared 2026.12.0 實測），所以後端讀到的 `Host` header 是 `TUNNEL_HOST`。

> 設計理由：後端只多接受開發者自己的子網域，不接受 `taigu.tw` 底下的所有子網域，因為那樣的話，`taigu.tw` 底下其他網站的頁面也能通過 dev 後端的 CSRF origin 檢查。`TUNNEL_HOST` 是必填，因為子網域設定在 Cloudflare 的後台，`make tunnel` 從 `TUNNEL_TOKEN` 讀不出子網域。

##### Dev 與 Prod 用不同的 OAuth Client

Dev 的 `.env` 填的是 dev 專用的 OAuth client，這個 client 登記 `local.taigu.tw` 與每位開發者的 `TUNNEL_HOST` 的 redirect URI；prod 的 OAuth client 只登記 `taigu.tw` 的 redirect URI。

> 設計理由：後端不檢查前端送來的 `redirect_uri`，只靠 Google 拒絕 OAuth client 沒有登記的網址。如果 prod 的 OAuth client 也登記了 tunnel 網址，能收到 tunnel 網址 request 的人，例如持有 `TUNNEL_TOKEN` 的人，就能向 prod 的後端要一個 redirect URI 是 tunnel 網址的授權網址，騙使用者用它登入 Google，再把 tunnel 網址收到的 code 送回 prod 的後端，以那位使用者的身分登入 prod。Dev 用自己的 OAuth client 之後，dev 收到的 code 只能用 dev 的 client secret 換 token，prod 的後端換不到；實測時，開發者把 prod 的後端產生的授權網址裡的 redirect URI 換成 tunnel 網址，Google 顯示 `redirect_uri_mismatch`。另一個做法是讓後端拒絕不屬於自己環境的 `redirect_uri`，但這樣 dev 與 prod 仍共用 OAuth client，每位開發者的 `.env` 都要放 prod 的 client secret，安全也改成取決於後端這段檢查有沒有寫對，所以沒有採用。

### Scheduler 執行的 Cron Job

Scheduler 沒有自己的 cron job 程式：它的 image 以同一個 tag 的 `api-server` image 為基礎，每個 cron job 都執行後端的一個 management command。

抓即時行情的 cron job（MKT-R1）執行的 management command 跟其他 cron job 不同，啟動之後一直執行到 14:00 才結束。週一到週五 09:00 到 13:59，scheduler 每分鐘檢查這個 command 有沒有在執行，沒有就啟動它，所以 scheduler 重新啟動（例如部署）或這個 command 中途結束之後，scheduler 會在一分鐘內再啟動這個 command；scheduler 停止時也結束這個 command。

這個 command 在記憶體裡記下每一筆行情與盤中走勢的點是哪一次送出的 request 抓到的，用來確保比較早送出的 request 不會蓋掉比較晚送出的 request 抓到的行情（MKT-R1）。所以同一時間只能有一個這個 command 的 process 在執行，舊的 process 結束之前，scheduler 不能啟動新的 process；交易時段也只有這個 command 寫入 `Security` 的行情欄位、`StockPricePerMinute` 與 `MarketIndexPerMinute`。

> 設計理由：不另外開一個 container 執行這個 command，因為 Docker 的 restart policy 只會在 process 結束時重新啟動它，不知道交易時段，所以這個 command 得整天執行，自己判斷什麼時候開始與停止抓行情，抓即時行情的時間就不會跟其他 cron job 一樣寫在 `scheduler/jobs.py` 裡。也不用 APScheduler 的 `max_instances`：這個做法是每分鐘照常執行這個 command，上一次還在執行就略過這一次，但 APScheduler 每略過一次就記一筆 warning，一天約 300 筆，其他 cron job 真的被略過時記下的 warning 就很難找到。完整討論見 [plan 0027](../plans/archive/0027-realtime-quotes-every-30-seconds.md)。

### 回補資料

需要連外部服務才能回補的資料，用 management command 回補，由開發者在 prod 手動執行，什麼時候要執行寫在 [`docs/guides/operations.md`](../guides/operations.md) 的「Backfilling Market Data」。股票的收盤價就是這種資料：平日 15:00 的 cron job 只寫入當天的收盤價（MKT-R8），所以保留期間（MKT-R9）延長時，新納入保留期間的日期沒有收盤價，要由開發者執行 `backfill_securities_history` 補上。

> 設計理由：回補不寫成 Django 的 data migration，因為 migration 也會在 CI 與測試這些不該連外部服務的環境執行。完整討論見 [0015](../plans/archive/0015-securities-tax-rates.md)。

## 部署

```mermaid
flowchart LR
  repo("GitHub 上的 repo") --> pages("Cloudflare Pages<br/>Build 前端並提供網頁")
  repo --> actions("GitHub Actions<br/>Push 到 main 時 build image 並部署")
  actions --> hub("Docker Hub")
  actions -->|SSM Run Command| ec2("AWS EC2")
  hub --> ec2
```

前端在 Cloudflare Pages build 完就自動上線，後端（`api-server` 與 scheduler 的 container）則要等 GitHub Actions build 完 image 之後才部署（見「後端的自動部署」），所以前端與後端的新版本不會同時上線，修改 API 或資料庫時，要讓 prod 上的前端在後端部署前後都能正常運作。

部署時先執行 migration 再重啟 container。部署失敗時，container 會回到上一個部署的 commit，但 migration 不會倒回，舊版後端就會用新的資料庫結構執行。所以修改資料庫時，也要讓舊版後端能正常運作。唯一的例外是新版後端也會拒絕的資料，例如超過新字數上限的文字，舊版後端儲存這種資料時可以失敗。

### Prod 的主機

Prod 的所有 container 都在同一台 EC2 上執行。這台 EC2 只有 1 GB 記憶體，另外設定了 1 GB 的 swap，作業系統、所有 container 與同時執行的 cron job 佔用的記憶體加起來，要放得進實體記憶體；外部資料大到整份載入就放不進實體記憶體時（例如證交所的證券清單），cron job 要邊讀邊處理。

> 設計理由：cron job 要放得進實體記憶體，因為 container 都在執行時，這台 EC2 可用的記憶體只剩幾百 MB，`update_securities` 曾經在把整份證券清單建成 DOM 樹時，被 OOM killer 結束。Swap 只用來應付作業系統更新這類短暫的記憶體尖峰，每天都會執行的 cron job 不能用到 swap，因為用到 swap 時，同一台 EC2 上的 API 與資料庫都會變慢。完整討論見 [plan 0028](../plans/archive/0028-prod-oom-and-origin-access.md)。

#### 只接受經過 Cloudflare 的連線

`api.taigu.tw` 的 DNS 紀錄開著 Cloudflare 的 proxy，瀏覽器的 request 先到 Cloudflare 的節點，再由 Cloudflare 轉給 EC2。EC2 的 security group 只讓 Cloudflare 公布的 IP 範圍連到 80 與 443 port，所以 request 沒辦法繞過 Cloudflare 直接連到 reverse-proxy；Cloudflare 公布的 IP 範圍改變時，開發者要一起更新 security group。Reverse-proxy 取得來源 IP 的方式也以這條規則為前提（見「Reverse-Proxy 對來源的限制」），所以要放寬這條規則的話，得先改掉那個方式。

> 設計理由：`api.taigu.tw` 的 DNS 紀錄不改成 DNS only、讓瀏覽器直接連到 EC2，因為那樣 API 就沒有 Cloudflare 的 WAF，Cloudflare 也不再替 API 擋應用層的 DDoS 攻擊。代價是實測時，Cloudflare（Free 方案）把中華電信固網的 request 導到聖荷西的節點，每個 API request 都要往返美國一次，往返的時間遠多於後端處理 request 的時間；改用手機的行動網路連線時，Cloudflare 則把 request 導到台北的節點。完整討論見 [plan 0028](../plans/archive/0028-prod-oom-and-origin-access.md)。

這個 security group 也套用在 leechai.app 的 EC2 上，那台 EC2 同樣只接受經過 Cloudflare 的連線。這個 security group 的每條規則都同時作用在兩台 EC2 上，所以新增、刪除或修改規則時，結果要兩台都適用；只有其中一台需要的改動，要先讓兩台 EC2 各自使用自己的 security group 再改。Taigu 換主機時，這個 security group 與它的規則要留給 leechai.app 的 EC2 繼續使用。

### 後端的自動部署

GitHub Actions 觸發部署時，會等 EC2 上的部署流程跑完，部署失敗時把這次的 workflow run 標成失敗。部署後端的 workflow（`.github/workflows/deploy-backend.yaml`）的規則如下：

- Push 到 `main`，而且改到影響後端的檔案時，GitHub Actions build image 並部署這個 commit。
- Push 只改到不影響後端的檔案時，GitHub Actions 不 build image 也不部署。
- 開發者在 `main` 上手動觸發這個 workflow 時，不管 `main` 最新的 commit 改到哪些檔案，GitHub Actions 都會 build 這個 commit 並交給 EC2 部署。
- 這個 workflow 不在 `main` 以外的分支執行。

> 設計理由：手動觸發這個 workflow 時不能指定 commit，因為要回到舊版時，開發者 revert 有問題的 PR，讓 `main` 與 prod 維持同一個版本；只把 prod 換回舊版的話，`main` 上有問題的修改會在下一次 merge 時再部署出去。急著回到舊版、等不及 build 時，開發者在 EC2 上手動部署。完整討論見 [0025](../plans/archive/0025-backend-auto-deploy.md)。

EC2 上的部署流程由 `origin/main` 最新的 commit 裡的 `scripts/prod/deploy.sh` 執行：SSM document 與開發者在 EC2 上手動部署時執行的指令，都先 `git fetch`，再用 `git show` 取出這支腳本執行，並把要部署的 commit SHA 傳給它。在 EC2 上手動部署的指令寫在 [`docs/guides/operations.md`](../guides/operations.md)，不放在 `Makefile`，因為 EC2 上的 repo 可能停在比較舊的 commit，那個 commit 的 `Makefile` 不一定跟 `origin/main` 上的部署腳本相符。

改 `scripts/prod/deploy.sh` 的路徑或參數時，要一起改 SSM document 與 `docs/guides/operations.md` 裡在 EC2 上手動部署的指令，並把 SSM document 套用到 AWS。

> 設計理由：不執行 EC2 上的 repo 工作目錄裡的部署腳本，因為部署途中切換 commit 會改到正在執行的檔案，而 Bash 是一邊執行一邊讀檔；而且某個 commit 改壞部署腳本之後，之後的每次部署都會從壞掉的腳本開始。不執行要部署的 commit 裡的部署腳本，因為開發者在 EC2 上手動部署的如果是自動部署上線之前的 commit，那個 commit 裡沒有新的部署腳本。完整討論見 [0025](../plans/archive/0025-backend-auto-deploy.md)。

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
    pending -->|是| backup("用 pg_dump 備份資料庫") --> migrate("執行 migration")
    pending -->|否| migrate
    migrate --> restart("重啟 container") --> running{"api-server 與 scheduler 都正常執行？"}
  end
  running -->|是| succeeded("部署成功，清掉不用的 image")
  running -->|否| rollback("Repo 與 container 回到上一個部署的 commit")
  steps -->|任一步失敗| rollback
  rollback --> failed
```

> 設計理由：要部署的 commit 比目前部署的 commit 早 merge 進 `main` 時，部署流程跳過由 GitHub Actions 觸發的部署，因為連續 merge 時，各個 workflow run 不一定照 merge 的順序 build 完，比較早 merge 的 commit 如果比較晚 build 完，部署之後 prod 就會換回比較舊的版本。要部署的 commit 就是目前部署的 commit 時不跳過，因為 GitHub Actions 只有在開發者手動觸發或重新執行 workflow 時，才會再部署同一個 commit。完整討論見 [0025](../plans/archive/0025-backend-auto-deploy.md)。

圖上沒畫出來的規則：

- 部署流程把既有的 `api-server` container 的 image tag 當成目前部署的 commit，不看 EC2 上的 repo 在哪個 commit，因為開發者可以手動切換 repo 所在的 commit。沒有既有的 `api-server` container 時（例如 EC2 剛架設好時），部署流程照常部署，失敗時只回報部署失敗。
- 部署流程把 repo 切到要部署的 commit，因為 `compose.prod.yaml` 與 reverse-proxy 的設定檔都從 repo 讀取。
- 圖上的「api-server 與 scheduler 都正常執行」指的是經過 reverse-proxy 的 `/api/health/` 回 200，而且 scheduler 的 container 重啟之後持續執行，沒有被 Docker 再重啟。
- 清掉不用的 image 失敗時，部署仍然算成功。
- GitHub Actions 觸發的部署與開發者在 EC2 上手動執行的部署共用一個鎖，同一時間只有一個部署在執行。
- 在 EC2 上手動部署時要指定 commit。
- 在 EC2 上手動部署時不跳過比目前部署的 commit 早 merge 進 `main` 的 commit，所以開發者指定這樣的 commit，就能手動回到那個版本，但 migration 一樣不倒回。「部署」一節的開頭只要求資料庫的修改讓上一個部署的 commit 正常運作，所以要回到比上一個部署的 commit 更早 merge 進 `main` 的 commit 之前，開發者要確認那個版本跟目前的資料庫結構相容。
- 盤中部署時，重啟 container 的期間使用者的 request 會失敗，scheduler 也不會更新即時行情。

> 設計理由：GitHub Actions 透過 SSM Run Command 讓 EC2 部署，沒有採用以下做法：
>
> - SSH 連進 EC2：EC2 的 SSH port 要開給 GitHub-hosted runner 的 IP 範圍，GitHub 也要存長期有效的 SSH key。
> - 在 EC2 上跑 self-hosted runner：跑在這個 runner 上的 job 就在 prod 的 EC2 上執行，不用任何 credential 就能操作 EC2。別人從 fork 開的 PR 也會觸發 workflow，而且 PR 可以改 workflow，讓 job 跑在這個 runner 上，PR 裡的程式碼就會在 prod 的 EC2 上執行。GitHub 提供的 runner 則是每個 job 都在用完就丟掉的 VM 上執行，從 fork 開的 PR 也拿不到部署用的 credential。
> - 讓 EC2 自己定時檢查新版本（例如 Watchtower）：不會在換 container 之前執行 migration，部署失敗也不會出現在 GitHub 上。
> - AWS CodeDeploy：要多一個放 revision 的 S3 bucket 與 EC2 上的 agent，而且「比目前部署的 commit 早 merge 進 `main` 時跳過」這條規則與 migration 前的備份，仍然要自己寫成 hook 腳本。
>
> 完整討論見 [0025](../plans/archive/0025-backend-auto-deploy.md)。

SSM 送達指令與執行指令的時限加起來，要比 workflow 的部署 job 的時限短，也要比這個 job 用 OIDC 取得的 AWS credential 的有效時間（1 小時）短，job 才讀得到部署的結果。

部署流程要到「重啟 container」這一步才把 container 換成要部署的 commit，所以 SSM 在這之前中止部署腳本時，prod 仍然執行上一個部署的 commit。從這一步開始的步驟（包含 rollback）都有時限，SSM 的執行時限要比等鎖的時間、一般部署在這一步之前花的時間，以及這些時限加起來長，否則 SSM 可能在 rollback 完成之前中止部署腳本。

#### 部署的權限

GitHub 不存 AWS 的 access key，GitHub Actions 每次部署時用 OIDC 取得暫時的 credential。部署用的 SSM document 與 IAM role 的 policy 以檔案放在 repo 裡，套用到 AWS 的步驟寫在 `docs/guides/operations.md`；`Production` environment 則設定在 GitHub 的 repo 設定頁。

以下幾層限制讓 GitHub Actions 只能部署 `main` 上的 commit：

- IAM role 只接受 `Production` environment 的 job 拿到的 OIDC token，而 `Production` environment 只允許 `main` 分支使用。
- IAM role 只能對 prod 的 EC2 執行部署用的 SSM document。
- SSM document 只接受要部署的 commit SHA 這一個參數，所以 GitHub Actions 只能讓 EC2 執行部署流程，沒辦法略過部署流程裡的檢查。
- EC2 上的部署流程不部署 `origin/main` 以外的 commit。

> 設計理由：不用 AWS 內建的 `AWS-RunShellScript`，因為拿到這個 IAM role 的人就能透過 `AWS-RunShellScript` 在 EC2 上用 root 執行任何指令。完整討論見 [0025](../plans/archive/0025-backend-auto-deploy.md)。

### Merge 前的檢查

`main` 的 GitHub ruleset 把 `.github/workflows/lint-and-test.yaml` 的 lint、測試與前端的 build 設成 required status checks，所以 PR 要通過這些檢查才能 merge 進 `main`。Ruleset 設定在 GitHub 的 repo 設定頁，不在 repo 的檔案裡。

> 設計理由：不用 pre-push hook 跑檢查，因為開發者能用 `--no-verify` 跳過 hook，沒在自己的 clone 裝 hook 的開發者 push 時也不會跑檢查，所以 hook 擋不住沒通過檢查的程式碼進到 PR，卻讓每次 push 都要等全部檢查跑完。PR 不是 draft 時，CI 在每次 PR 更新時會跑同樣的檢查，並且 build 前端，不過不跑 `tests/integration/`。後端與前端的檢查，各自只在 PR 改到會影響那一邊的檔案時才跑。

PR 剛轉成 ready for review、新的 `lint-and-test.yaml` run 還沒開始時，ruleset 會把 draft 期間被跳過的檢查當成通過（用 `main` 的 ruleset 實測），所以不要讓 auto-merge 或 bot 在這時 merge。

### 前端的 Build

Cloudflare Pages 專案的設定不在 repo 裡：build command 是 `npm run build`，輸出目錄是 `frontend/build/`，Node 版本則由 Pages 讀 `frontend/.node-version` 決定。實際部署時，build log 顯示安裝的是這個檔案寫的版本，不是 Cloudflare 的預設版本。

> 設計理由：Pages 專案不設定環境變數 `NODE_VERSION`，因為 `NODE_VERSION` 與 `.node-version` 同時存在時哪一個優先還沒有實測。

前端的 build target 寫在 `vite.config.ts`，是 Chrome 111、Edge 111、Firefox 114、Safari 16.4 與 iOS 16.4 以上的瀏覽器，跟 Vite 8 預設的 build target 相同，所以只能升到 iOS 15 的 iPhone（例如 iPhone 6s、iPhone 7）可能無法使用 Taigu。

> 設計理由：不加上 `@vitejs/plugin-legacy` 支援更舊的瀏覽器，因為它會另外產生附 polyfill 的 bundle，service worker 也要多 precache 這一份。完整討論見 [0010](../plans/archive/0010-frontend-vite-migration.md)。

前端的 SCSS 在有標準 CSS 屬性時只寫標準屬性，由 Autoprefixer 依 build target 的瀏覽器版本補上需要的前綴，例如 Safari 不支援 `user-select`，Autoprefixer 會補上 `-webkit-user-select`。

> 設計理由：`vite build` 壓縮 CSS 時也會補前綴，但 dev server 不壓縮 CSS，少了 Autoprefixer，在 iPhone 上開發時看到的畫面會跟正式站不同。在 iOS 26.2 模擬器的 Safari 實測，dev server 的頁面在長按清單時會選取整頁的文字，正式站的 build 不會。不在 SCSS 裡手寫前綴，因為新寫的屬性漏了前綴時，stylelint 抓不到。

前端的 JS 與 CSS 依使用者什麼時候需要，分成以下幾個部分下載：

- 第一次載入的部分：每個人開啟 Taigu 時都會下載，包括不需要登入的頁面，以及各個頁面共用的程式碼。不需要登入的頁面用到的元件也都放在這裡，例如歡迎頁的安裝步驟說明，不等使用者點按鈕才下載，因為訪客的瀏覽器沒有 service worker 保留舊版的檔案，如果點了按鈕才下載，前端上線新版之後，還開著的舊版頁面就會下載失敗。
- 頁面程式（見 ACCT-R18）：`frontend/src/pages/loggedInPages.ts` 列出的所有頁面，由 `frontend/src/utils/loggedInPage.tsx` 一次下載。
- ECharts：放在獨立的檔案，跟頁面程式一起下載。前端改版時，只要 ECharts 的版本與用到的 ECharts 元件都沒有改變，這個檔案的檔名就不變，瀏覽器不用重新下載。
- 後台：見「後台」。

`vite.config.ts` 的 `checkFirstLoad` 在 build 時檢查第一次載入的 JS，裡面有 ECharts 或 `pages/Main`、`pages/Settings`、`pages/Admin` 底下的模組時，build 就會失敗。只要第一次載入的部分有一個檔案直接 import 了它們，所有訪客就會多下載這些程式碼，而畫面上看不出來，所以在 build 時擋下。PR 的檢查會 build 前端（見「Merge 前的檢查」），所以 build 失敗的 PR 不能 merge。

> 設計理由：頁面程式一次全部下載，不是每個頁面各自在使用者打開時才下載。各自下載的話，前端上線新版之後，還開著的舊版頁面可能下載不到其他頁面的檔案（service worker 還沒安裝完，或瀏覽器不能用 service worker 時，瀏覽器沒有保留舊版的檔案），只能重新載入整頁，使用者填到一半的內容就不見了。一次全部下載的話，頁面畫出來之後，使用者在這些頁面之間切換都不用再下載。後台的程式碼不放進頁面程式，因為只有 superuser 會用到，放進去的話，每個使用者都要等後台的程式碼也下載完，才看得到頁面。

每個檔案都直接從共用元件自己的檔案 import 需要的元件。`frontend/src/components/` 底下沒有集中 export 所有元件的 `index.ts`，因為從那樣的檔案 import 任何一個元件，都會載入所有的共用元件，包括圖表。

### Service Worker 的更新

使用者第一次進入要登入才能使用的頁面時，前端才安裝 service worker。安裝之後，瀏覽器在每次載入整頁時，自己檢查 service worker 有沒有新版，有的話就安裝。新版 service worker 接管頁面時（`controllerchange` 事件），不論使用者是否登入，前端都把網址換成 `/` 並重新載入整頁，讓頁面也換成新版。

> 設計理由：還沒登入的訪客不安裝 service worker，因為安裝時會下載 precache 清單上的所有檔案，包括頁面程式、ECharts 與後台。訪客在歡迎頁仍然可以安裝 Taigu：在 Chrome 159 實測，網站沒有 service worker 時，瀏覽器也會送出 `beforeinstallprompt`。

`vite-plugin-pwa` 把 `frontend/src/service-worker.ts` 另外 build 成 `/service-worker.js`，並把 `frontend/build/` 裡的 `index.html` 與 `assets/` 底下的檔案寫進 service worker 的 precache 清單，不過影片（`.mp4`）不進 precache，service worker 也不 cache 影片，一律向網路取得，因為 Safari 播放影片時用 Range request 分段取得檔案，而 Workbox 預設從 cache 回應整個檔案；影片不需要離線播放，所以不另外加上處理 Range request 的 `workbox-range-requests`。瀏覽器只會用註冊時的網址與 scope 更新已經安裝的 service worker，所以 service worker 的網址要維持 `/service-worker.js`，scope 要維持 `/`。

字型檔（`.woff2`）也不進 precache。前端用的 Chiron GoRound TC 依 `unicode-range` 切成 118 個字型檔，瀏覽器只下載頁面上出現的字所在的檔案。Service worker 在瀏覽器第一次取得某個字型檔時把它存進 `fonts` cache，之後從 cache 回應，所以離線時只有下載過的字型檔可用，其他字以系統字型顯示。

> 設計理由：不把字型檔放進 precache，因為 precache 會在安裝 service worker 時下載全部 118 個字型檔，共約 17 MB，瀏覽器就不能再依 `unicode-range` 只下載頁面用到的字型檔。後台的 chunk 為了避免舊版頁面載入失敗而留在 precache（見「後台」），但字型檔不必留在 precache，因為字型套件升版之後，舊版頁面要求的舊字型檔即使已經不在 Cloudflare Pages 上，也只是這些舊字型檔涵蓋的字改用系統字型顯示。

### 公開頁面的 Prerender

`npm run build` 完成後，`postbuild` 執行 `frontend/scripts/prerender.mjs`，用 Vite 的 SSR build 把 `frontend/src/prerender.tsx` build 成在 Node 執行的程式，再用 `renderToString` 產生 `/welcome`、`/privacy-policy`、`/terms-of-service` 三個頁面的內容與 head tag，寫進 `index.html` 的副本，存成 `welcome.html` 這類 HTML 檔。Cloudflare Pages 直接用這些檔案回應這三個網址，其他網址都回 `index.html`（使用者看到的結果見 PUB-R7）。

這三個網址列在 `frontend/src/publicPages.ts`，prerender 依這份清單產生 HTML，`service-worker.ts` 也依這份清單讓 service worker 不用 app shell 回應這三個網址。

> 設計理由：Prerender 用 Vite 的 SSR build 產生 HTML，不用 headless Chrome 擷取 build 出來的頁面，因為 SSR build 與 client build 用同一份 Vite 設定，產生的 class name 與 asset 的網址都相同，而且 build 時不用安裝 Chrome。完整討論見 [0010](../plans/archive/0010-frontend-vite-migration.md)。

這三個頁面在 Node 裡 render，所以頁面與它們 import 的模組在載入與 render 時，都不能讀取 `window`、`localStorage`、IndexedDB 這類只有瀏覽器才有的 API，讀取時 `npm run build` 會失敗。

#### 前端接手 Prerender 的 HTML

前端用 `createRoot` render，JavaScript 載入之後重新 render 整頁，取代 prerender 產生的 DOM。

> 設計理由：不用 `hydrateRoot` 沿用 prerender 的 DOM，因為 hydrate 時，prerender 產生的 HTML 與前端在瀏覽器裡第一次 render 的結果要完全相同，而頁面裡有會隨時間改變的內容，例如頁尾用 `new Date().getFullYear()` 算出的年份，跨年之後，build 時算出的年份就與前端算出的不同。代價是前端重新 render 時，歡迎頁已經播過的進場動畫會再播一次。完整討論見 [0010](../plans/archive/0010-frontend-vite-migration.md)。

## 登入

### 登入 Cookie

後端把 JWT 放在 HTTP-only cookie，前端的 JavaScript 讀不到；會修改資料的 request，前端從 CSRF cookie 讀出 CSRF token，放進 header。

Prod 的前端在 `taigu.tw`、後端在 `api.taigu.tw`，dev 環境的兩者都在 `local.taigu.tw`，所以 prod 的 CSRF cookie 設在 `.taigu.tw`，前端才讀得到，放 JWT 的 cookie 則只屬於後端的網域。

### 跨分頁更新 Access Token

登入狀態維持多久，以及 refresh token 的 rotation，見 ACCT-R5 與 ACCT-R6。

Access token 過期時，前端用 refresh token 向後端取得新的 access token，後端同時替換 refresh token。

更新 access token 與更換綁定的 Google 帳號都會修改目前瀏覽器的登入 cookie，因此前端跨分頁協調這兩種操作，同一時間只由一個分頁執行。多個分頁需要更新 access token 時的流程如下圖。

```mermaid
sequenceDiagram
  participant A as 分頁 A
  participant B as 分頁 B
  participant C as 跨分頁協調
  participant S as 後端
  A->>C: 等待執行權
  C-->>A: 取得執行權
  B->>C: 等待執行權
  A->>S: 確認目前登入狀態
  alt 仍需更新 access token
    A->>S: 更新 access token
    S-->>A: 更新登入 cookie
  end
  A->>C: 釋放執行權
  C-->>B: 取得執行權
  B->>S: 確認目前登入狀態
  S-->>B: 登入狀態已由其他分頁更新
  B->>C: 釋放執行權
  A->>S: 使用最新 cookie 與重新組合的 CSRF header 重送原 request
  B->>S: 使用最新 cookie 與重新組合的 CSRF header 重送原 request
```

登入狀態檢查只驗證 access token，不讀取完整帳號資料，也不占用帳號資料讀取的 rate limit。

### CSRF 失敗與重試

後端在 CSRF 檢查失敗時回傳錯誤原因，前端依 ACCT-R16 決定是否重試。取得 CSRF cookie 的 GET 不要求有效的 access token，因此 access token 過期時仍能恢復 refresh request；取得 cookie 不會登入、更換綁定的 Google 帳號或修改帳號資料。被 CSRF middleware 拒絕的 request 不進入原本的 view，也不消耗 OAuth state。

```mermaid
flowchart TD
  send("送出 request") --> result{"結果"}
  result -->|CSRF token 缺少或不一致| recover("取得 CSRF token")
  recover -->|成功| retry("重新組合 header 並重送一次")
  recover -->|失敗| failure("依原操作顯示失敗")
  retry --> after{"結果"}
  after -->|成功| done("完成操作")
  after -->|再次 CSRF 失敗| failure
  after -->|確認登入失效| cleanup("依 ACCT-R5 處理")
  result -->|來源失敗或其他 CSRF 原因| failure
  result -->|成功| done
```

### 更換綁定的 Google 帳號時替換 Refresh Token Family

更換綁定的 Google 帳號時，後端在同一個資料庫 transaction 內更新帳號資料、撤銷目前 refresh token 的舊 family，並建立新的 family。其他瀏覽器的 family 不變，access token 的驗證方式也不變。

> 設計理由：後端在更換綁定的 Google 帳號時建立新的 family，所以舊 family 的 refresh token 之後再被使用時，後端只撤銷已作廢的舊 family，不會連帶撤銷新 family 的 refresh token。完整討論見 [0005](../plans/archive/0005-login-account-fixes.md)。

### 開啟要登入才能使用的頁面時確認登入狀態

ACCT-R3 裡要登入才能使用的頁面，都放在同一個 layout route 底下，前端用這個 route 的 loader（`frontend/src/utils/loginCheck.ts` 的 `requireLogin`）讀取帳號資料，確認登入狀態，等 loader 結束之後才畫出底下的頁面。等待期間的畫面依以下規則決定：

- 整頁載入時，例如開啟 Taigu 或重新整理頁面，畫面顯示 `LoadingScreen`，沒有網路或連不上後端時依 ACCT-R18 顯示。之後換成頁面自己顯示的 `LoadingScreen` 時，例如儀表板讀取交易紀錄時，前端讓 `LoadingScreen` 的動畫從原本的進度接著播放。
- 從登入頁、歡迎頁這類不需要登入的頁面換過來時，畫面也顯示 `LoadingScreen`，沒有網路或連不上後端時依 ACCT-R18 顯示。

前端依讀取帳號資料的結果處理：

- 讀到帳號資料時，依 ACCT-R18 等頁面程式下載完，再畫出頁面。
- 後端回 401 時，前端依 ACCT-R5 把畫面換到歡迎頁，並且取代瀏覽紀錄裡原本開啟的網址，所以使用者按上一頁時不會再開啟那個頁面。
- 其他失敗時，前端不畫出頁面，依 ACCT-R18 顯示失敗的畫面與「重試」。

> 設計理由：頁面程式由這個 loader 下載，不用 React Router 的 lazy route，因為用 React Router 7.18.7 實測，lazy route 在 loader 確認登入之前就開始下載，沒登入的訪客也會下載；下載失敗時，React Router 直接顯示錯誤頁面，前端沒辦法依 ACCT-R18 顯示「重試」。

瀏覽器保存的帳號資料（見 ACCT-R17）還沒清除完時，前端不會往下做。開始確認登入狀態之前就沒有清除完的話，前端先清除完，才讀取帳號資料；後端這次回 401 的話，前端也先清除完，才換到歡迎頁。Service worker 沒有回覆清除完成時（見「Service Worker 與帳號資料」），前端就無法清除完，依 ACCT-R18 算失敗。

整頁載入時，`LoginCheckScreen`（依 ACCT-R18 的狀態顯示 `LoadingScreen` 的元件）是這個 layout route 的 `HydrateFallback`；從不需要登入的頁面換過來時，React Router 不會畫出 `HydrateFallback`，所以在 loader 結束之前，root route 裡的 `LoginCheckLayout` 會把 `LoginCheckScreen` 疊在原本的頁面上。

前端依 `Api` 在 `fetch` 本身失敗時丟出的 `ConnectionError` 判斷 ACCT-R18 的「連不上後端」，後端回了表示錯誤的 status code 時不算。

使用者沒有網路時開啟 Taigu，要靠 service worker 與 precache 才看得到 ACCT-R18 的畫面。瀏覽器還沒有安裝 service worker（例如使用者從來沒有登入過），或已經清掉 service worker 與 precache（例如 Safari 清除網站資料）時，使用者會看到瀏覽器自己的離線頁面。

#### 換頁時不重新確認登入狀態

使用者在要登入才能使用的頁面之間切換時，前端不會重新執行 layout route 的 loader。

> 設計理由：使用者已經在要登入才能使用的頁面裡時，頁面送出的 request 收到 401，前端就會依 ACCT-R5 處理登入失效，所以換頁時再執行 loader 只會讓每次換頁多等一次 request。

#### 頁面使用 Loader 讀到的帳號資料

前台（`Main`）或後台掛載時，store 裡已經有帳號資料的話，前端直接使用這份資料，例如前台用它讀取交易紀錄，後台用它判斷使用者是不是 superuser。接著前端在背景重新讀取一次帳號資料，不過在後台，只有使用者是 superuser 時才重新讀取。

> 設計理由：前端沒有在 loader 剛讀過帳號資料時讓頁面跳過重新讀取，因為前端得另外記錄帳號資料是不是剛由 loader 讀到的，而背景多讀的這一次不會讓使用者多等。

#### 換到歡迎頁時不重新載入整頁

前端在 loader 確認未登入時，用 React Router 換到歡迎頁，不重新載入整頁。不過前端在頁面畫出來之後才確認登入已失效時（ACCT-R5），會重新載入整頁，換到歡迎頁。

> 設計理由：前端在 loader 確認未登入時不必重新載入整頁，因為這時頁面還沒讀取任何帳號資料，而且前端清除帳號資料時，Redux store 也會回到初始狀態。

### 跨分頁清除帳號資料

主動登出與登入失效時的清除規則見 ACCT-R17。登入時，前端也會清除殘留的舊帳號資料，並保留原分頁有效的返回紀錄。這些操作共用以下跨分頁清除機制。

前端會一併清除 IndexedDB、localStorage、sessionStorage 與記憶體中的帳號資料，避免仍開著的分頁把舊資料重新寫回。

前端在送出 request、重試、處理回應與寫入交易紀錄前檢查登入版本，並透過 Redux 忽略清除前開始的非同步操作結果。跨分頁清除與失敗後接手的流程如下：

```mermaid
sequenceDiagram
  participant A as 執行清除的分頁
  participant B as 其他分頁
  participant L as 清除用的 Web Lock
  participant S as localStorage
  A->>L: 等待清除鎖
  L-->>A: 取得清除鎖
  A->>S: 設定待清除標記並更新登入版本
  S-->>B: 通知登入版本已改變
  B->>B: 重新載入登入頁
  B->>L: 等待同一輪清除
  alt 原分頁完成清除
    A->>A: 清除帳號資料
    A->>S: 移除待清除標記
    A->>L: 釋放清除鎖
    L-->>B: 取得清除鎖
    B->>S: 確認已沒有待清除標記
    B->>L: 釋放鎖並繼續讀寫
  else 原分頁關閉或清除失敗
    A-->>L: 釋放清除鎖
    L-->>B: 取得清除鎖
    B->>S: 讀取待清除標記與既有登入版本
    B->>B: 沿用既有版本完成剩餘清除
    B->>S: 移除待清除標記
    B->>L: 釋放鎖並繼續讀寫
  end
```

### Service Worker 與帳號資料

前端清除帳號資料時，依下圖請 service worker 把其他分頁換到登入頁，並刪除舊版 service worker 留下的 API cache：

```mermaid
sequenceDiagram
  participant F as 執行清除的分頁
  participant W as Service Worker
  participant P as 其他分頁
  F->>W: 通知清除帳號資料
  W->>P: 重新開啟登入頁
  W->>W: 刪除舊版 service worker 留下的 API cache
  alt 確認清除完成
    W-->>F: 回覆清除完成
  else 未確認清除完成
    F->>F: 保留待清除標記並停止操作
  end
```

> 設計理由：前端送出 request 之前，不確認控制頁面的 service worker 是不是會 cache API 回應的舊版。新版前端在舊版 service worker 底下執行的情況，只會發生在使用者從 `frontend/src/publicPages.ts` 列的公開頁面開啟 Taigu 時，因為其他網址都由舊版 service worker 用它 precache 的舊版前端回應；而且只持續到這次開啟頁面時新版 service worker 安裝完成為止，因為新版 service worker 安裝完就立刻啟用，並接管已經開著的頁面。要在這段時間內，使用者剛好登出、換另一個帳號登入，後端又回應得慢，舊版 service worker 才可能拿前一個帳號的回應來回覆；為了這種情況，前端得一直留著只為舊版 service worker 存在的程式。完整討論見 [0026](../plans/archive/0026-remove-api-cache.md)。

### 分頁儲存與跨分頁協調

前端將返回網址存在 sessionStorage，保留 path、query string 與最初記住網址的時間。[瀏覽器文件](https://developer.mozilla.org/en-US/docs/Web/API/Window/sessionStorage) 說明頁面還原可能保留 sessionStorage，有 opener 的新分頁也可能取得一份副本。因此前端接受瀏覽器還原或複製分頁時帶回的紀錄，仍依 ACCT-R3 的原期限判定；一般另開分頁不共用紀錄。在 Chromium 156 實測，一般新分頁不共用返回紀錄，有 opener 的新分頁則取得相同的網址與原始時間。

同一個瀏覽器的 Taigu 分頁共用 Web Locks API 的鎖，讓各個分頁依序更新 access token、登入、登出、更換綁定的 Google 帳號與清除帳號資料。瀏覽器沒有提供 Web Locks API 時，前端不執行這些操作，因為好幾個分頁同時更新 access token 會觸發 ACCT-R6。

### Google 授權

登入（ACCT-R1）與更換綁定的 Google 帳號（ACCT-R11）的 request 照下圖的順序處理，授權要通過的檢查見 ACCT-R12：

```mermaid
sequenceDiagram
  participant B as 前端
  participant A as 後端
  participant G as Google
  B->>A: 開始 Google 授權
  A-->>B: 回傳 Google 的授權網址，並把 state 與 code verifier 存進簽章的 cookie
  B->>G: 開啟授權網址
  G-->>B: 使用者同意授權之後，帶著 code 與 state 回到 Taigu
  B->>A: 送出 code 與 state，並帶上 cookie
  opt 更換綁定的 Google 帳號時 access token 已經過期
    A-->>B: 回 401，不刪除 cookie
    B->>A: 更新 access token 之後，重送同一個 request
  end
  alt state 跟 cookie 裡的不一致，或沒有 cookie
    A-->>B: 回 400 與 ACCT-R13 的錯誤提示
  else state 一致
    A->>A: 刪除 cookie
    A->>G: 用 code 與 code verifier 換 token
    alt Google 接受授權結果
      G-->>A: 回傳 ID token
      A-->>B: 完成登入或更換綁定的 Google 帳號
    else Google 不接受授權結果，或連不上 Google
      A-->>B: 回 400 或 502 與 ACCT-R13 的錯誤提示
    end
  end
```

後端同時用 client secret 與 PKCE 向 Google 換 token，因為 Google 接受 web application 類型、帶 client secret 的 OAuth client 使用 PKCE（用真實的 Google 帳號實測）。

放 `state` 與 PKCE 的 code verifier 的 cookie 由 Django 的 `SECRET_KEY` 簽章，而且是 HTTP-only，只屬於後端的網域，SameSite 是 `Strict`；cookie 的期限，以及同一個瀏覽器開始好幾次授權時哪一次能通過檢查，見 ACCT-R12。

> 設計理由：`state` 與 code verifier 存在後端簽章的 cookie，而不是 Django session 或前端的 sessionStorage。不用 Django session，是因為後端用 JWT cookie 維持登入，沒有用 Django session，存進 Django session 的話，每次開始授權都要在資料庫寫一筆 session，還要另外清掉過期的 session；存在前端的 sessionStorage、由前端比對 `state` 的話，後端仍然會拿任何送來的 `code` 去換 token，而且 code verifier 會變成 JavaScript 讀得到的值。放在 SameSite 為 `Strict` 的 cookie 可行，是因為在桌面 Chrome（版本沒有記錄）與 Playwright 1.64 的 Chromium 實測時，頁面從 Google 被帶回之後，前端送給後端的 request 仍帶著這個 cookie，而 prod 的前端與後端分別在 `taigu.tw` 與 `api.taigu.tw`，屬於同一個 site，所以 SameSite 的規則跟 dev 環境一樣。完整討論見 [0001](../plans/archive/0001-oauth-state-check.md)。

授權沒有完成時，後端把 ACCT-R13 的錯誤提示放在回應的 `message`，前端把 `message` 顯示成錯誤提示。回應的 status code 依原因而不同：

- 沒通過 `state` 的檢查、Google 不接受授權結果，或無法確認 ID token 真的來自 Google 時，後端回 400。
- 連不上 Google 或 Google 回 5xx 時，後端回 502。
- Google 的 token endpoint 回 `invalid_grant` 以外的錯誤（例如 client secret 錯誤時的 `invalid_client`）時，後端不處理這些錯誤，request 會得到 500，因為這些錯誤代表後端的設定有問題，不是這次授權的問題。

上面這些授權失敗都不能回 401 或 403，因為前端收到 401 時會先更新 access token，403 則保留給 CSRF 檢查失敗，由 ACCT-R16 處理。

Google 帶回的 `error` 只由前端處理，不會送到後端。使用者在 Google 的畫面取消授權時，Google 帶回 Taigu 的網址有 `error=access_denied` 與 `state`，沒有 `code`（用真實的 Google 帳號實測）；依 [Google 的文件](https://developers.google.com/identity/protocols/oauth2/web-server)，`redirect_uri_mismatch`、`admin_policy_enforced` 這類錯誤顯示在 Google 自己的錯誤頁，不會帶回 Taigu。

### Dev 環境的測試帳號登入

Dev 環境的登入頁多一個按鈕，不經過 Google 授權，直接登入一個綁定假 Google 帳號的測試帳號，讓開發者與 agent 不用真實的 Google 帳號就能在瀏覽器操作要登入才能使用的頁面。這個測試帳號第一次登入時才由後端建立，並照 BILL-R2 開始試用期，所以 dev 的資料庫重建之後也能直接登入。

這個登入方式只能存在於 dev 環境，前端與後端各自擋一次：

- 後端的 `POST /api/account/dev-login` 只在 `ENV` 是 `dev` 時處理 request，其他環境一律回 404，這個檢查在 CSRF 檢查之前執行，所以沒有 CSRF token 的 request 也得到 404。這是唯一的安全邊界：任何人都能直接對 prod 的後端送 request，不會經過前端。
- 前端只在 `import.meta.env.DEV` 是 true 時 render 這個按鈕。Prod 的前端由 Cloudflare Pages 用 `vite build` 產生，這個值在 build 時就是 false，按鈕的程式碼不會進到 prod 的 bundle。

> 設計理由：前端不用 `Env` 判斷網域是不是 `local.taigu.tw` 來決定顯示按鈕，因為那是執行時的判斷，按鈕的程式碼仍會進到 prod 的 bundle，讓人從 bundle 看到這個 endpoint。

## 單一使用者或來源的用量上限

所有使用者共用同一台主機（見「Prod 的主機」），所以 reverse-proxy 與後端限制每個來源和每位使用者能用掉多少資源。這樣即使某位使用者存了很多資料，或某個來源一直送 request，其他使用者用起來也不會變慢。大量不同的 IP 同時送 request 的攻擊，不在這些限制處理的範圍內。

### Reverse-Proxy 對來源的限制

Reverse-proxy 依來源 IP 限制所有 API request 的速度，其中登入（`google-login`）與更新 access token（`refresh-token`）的 endpoint 限制得更嚴。Request 送得太快時，reverse-proxy 先讓超出的 request 排隊，排不下時回 429，不會轉給後端。Reverse-proxy 也只接受 64 KB 以內的 request body，某個 endpoint 需要更大的 body 時，只替那個 endpoint 提高上限。

同一個 IP 後面可能有很多使用者，例如同一個公司網路裡的人，所以依來源 IP 的上限要夠寬，讓他們同時正常使用也碰不到。這項限制只用來擋下異常大量的 request，每位使用者的額度仍由後端分開計算（見「需要登入的 Endpoint 的 Rate Limit」）。

不用登入就能呼叫的 endpoint 只靠這項限制，不能加上後端的 `rate_limit` decorator，因為 `rate_limit` 依使用者計算次數，所有還沒登入的人會共用同一份額度。新增這種 endpoint 時，如果處理一次要花很多資源，例如要等外部服務回應，就在 reverse-proxy 替它設更嚴的限制。

來源 IP 取自 Cloudflare 在 request 加上的 `CF-Connecting-IP` header，因為 reverse-proxy 收到的連線都來自 Cloudflare 的節點。

Prod 的前端與後端屬於不同的 origin，所以 reverse-proxy 自己回應 request 時，要遵守以下規則，前端才能正確判斷發生了什麼事：

- 拒絕 request 的回應（429，以及 request body 太大時的 413）都是帶有中文 `message` 的 JSON，也帶著跟後端一樣的 CORS header，之後增加其他拒絕 request 的規則時也要這樣做。少了 CORS header，前端就讀不到回應，會當成連不上後端（ACCT-R18）。
- 瀏覽器送出的 CORS preflight（`OPTIONS`）由 reverse-proxy 直接回應，不計算次數，也不轉給後端。這是因為 preflight 如果得到 429，就算回應帶著 CORS header，瀏覽器也不會送出後面真正的 request，前端同樣會當成連不上後端。改變後端允許的 origin、header 或 method 時，reverse-proxy 的設定也要一起改。
- 連不上後端時回的 502 與 504 不加 CORS header，這樣前端才會當成連不上後端，照 ACCT-R18 自動再試。

> 設計理由：這項限制設在 reverse-proxy，不設在 Cloudflare，因為 Cloudflare 的 Free 方案只能設一條 rate limiting rule，計算週期固定是 10 秒，各個 data center 也各自計算次數。也不設在後端，因為那樣每個被擋下的 request 還是會用掉一個 worker。完整討論見 [0029](../plans/archive/0029-limit-single-source-load.md)。

### 需要登入的 Endpoint 的 Rate Limit

需要登入、又有 rate limit 的 endpoint 都先確認登入狀態，再套用 rate limit，所以未登入的 request 在確認登入狀態時就得到 401，不會用掉後端 rate limit 的額度。

> 設計理由：Rate limit 把同一個 endpoint、同一種 HTTP method 的未登入 request 都算在同一個 key，所以 rate limit 放在確認登入狀態之前的話，access token 過期的 request 會跟其他未登入的 request 共用額度，剛好有其他未登入的 request 用完額度時，這個 request 會得到 429，前端也不會更新 access token 再重送。沒有改成在遇到未登入的 request 時用 IP 當 key，因為同一個 IP 後面的使用者（例如同一個公司網路裡的人）仍會共用 rate limit 的額度，而且 access token 過期的 request 會先用掉一次額度、得到 401，更新 access token 之後重送時再用一次。完整討論見 [0001](../plans/archive/0001-oauth-state-check.md)。

後端依使用者、endpoint 與 HTTP method 分開計算 rate limit 的額度，不依網址路徑裡的資料 ID 分開計算，否則使用者換一個 ID 就能得到新的額度。替網址路徑裡有資料 ID 的 endpoint 加上 `rate_limit` decorator 時，`capacity` 要設得夠大，讓使用者能連續操作好幾筆資料，不會得到 429。同一個 endpoint 有好幾個 rate limit 時，每個 rate limit 都有自己的額度。

### 使用者能存多少資料

新增存使用者資料的功能時，要遵守以下規則：

- 使用者能自由輸入的文字都有字數上限，前端、後端與資料庫的欄位都用同一個上限（例如 ACCT-R9、FEE-R8、STOCK-R14 與 ISSUE-R2）。如果計算字數時不算前後的空白，後端就要先去掉這些空白再儲存。連同空白一起儲存的話，總長度可能會超過資料庫欄位的上限，導致儲存失敗。
- 字數是文字裡 Unicode code point 的數量：中文字、英文字母、數字、標點、空白、換行與大部分的 emoji 都算 1 個字，由好幾個 code point 組成的 emoji 照組成的數量計算。前端不能用字串的 `length` 計算，因為 JavaScript 的 `length` 會把「😀」這類 emoji 算成 2 個字。
- 使用者能一直新增的資料都有新增速度的上限，不只限制每秒的次數，也限制長時間累積下來的筆數（例如 REC-R30、ISSUE-R8 與 BILL-R18）。

### 回傳大量資料的 Endpoint

一次可以查詢好幾檔股票的 endpoint，如果替每檔股票回傳很多資料，後端就限制一次能查幾檔，例如 `stock-memo/company-info`。

交易紀錄、現金股利紀錄、買賣計畫與手續費折讓的列表 endpoint 都會回傳使用者的全部資料。後端用 `StreamingHttpResponse` 邊從資料庫讀取邊回傳，不先把全部資料載入記憶體，所以不論使用者存了多少資料，讀取一次用到的記憶體都差不多。後端也只讀出需要的欄位，因為替每一筆資料建立 model instance 會多用很多 CPU 時間。新增會回傳使用者全部資料的 endpoint 時也要這樣做。

Reverse-proxy 要先把後端的回應收下來，再慢慢傳給使用者，這也是 nginx 的預設行為（`proxy_buffering on`）。如果改了 nginx 的設定，或在後端的回應加上 `X-Accel-Buffering: no`，因而關掉這個行為，使用者的網路很慢時，後端的 worker 就要等使用者收完整份列表，才能處理下一個 request。

後端開始回傳之後，就不能再改 status code，所以讀到一半失敗時，後端會中斷回應。這時前端收到的是不完整的 JSON，會當成讀取失敗處理（見 REC-R29）。

> 設計理由：回傳使用者全部資料的 endpoint 不分頁，因為前端要有全部的紀錄才能計算持股、績效與淨手續費，分頁之後前端還是得把每一頁都讀完。這些數字也沒有改由後端計算，因為後端自己計算時，同樣要先從資料庫讀出全部的紀錄，能省下的負擔不多。完整討論見 [0029](../plans/archive/0029-limit-single-source-load.md)。

## 前端

- 持股與投資績效由前端計算，後端不存這些結果。其中庫存、現金投入這類要逐筆累計的數字，在主執行緒從 Redux 裡的交易紀錄算出，交易紀錄改變時才重算，算出的結果不存進 Redux。

  > 設計理由：這些計算不放在 Web Worker 裡，因為計算量不大，用 Web Worker 省不了多少時間，前端卻要另外處理 Web Worker 出錯，以及結果回來的先後順序。在 Chrome 159 把 CPU 放慢到 1/10 來模擬低階手機，5,000 筆交易紀錄改變後重算一次，畫面停住的時間不到 50 ms，只有頁面剛開啟的第一次計算比較久，最多約 60 ms。之後如果在同樣的條件下，重算一次超過 50 ms，就要重新評估要不要改用 Web Worker。

- 前端依 HOLD-R2 處理交易紀錄的程式只有一份：`frontend/src/utils/ledger.ts` 算出每檔股票的庫存、每一股的成本、資本利得與每一天結束時的現金投入，持股、投入金額走勢圖、個股詳情頁的「庫存分佈」（STOCK-R7）與實現損益都讀它的結果。後端為了 BILL-R6 的持股檔數額度，在 `api-server/main/billing/services/entitlements.py` 直接加總成交股數判斷持股，前端在交易紀錄的編輯器（REC-R23）裡也直接加總成交股數，因為 HOLD-R2 只決定每一股的成本，多賣的股數也由之後的買進補上，所以庫存股數一定等於成交股數的加總（HOLD-R1）。
- 交易紀錄的交易日期、現金股利紀錄的入帳日期與手續費折讓的日期都是台灣的日曆日，「今天」也是台灣的今天。前端只用 `frontend/src/utils/date.ts` 的函式解析、比較與計算這些日期，不把日期字串轉成 `Date`，因為 `Date` 會依瀏覽器的時區換算，例如把 `2024-01-02` 當成 UTC 的午夜，也就是台灣時間 08:00；ESLint 擋下這個檔案以外的 `Date.parse` 與只傳一個參數的 `new Date(...)`，只有 test 與 `frontend/src/testing/` 不受限制，因為 test 要用只傳一個參數的 `new Date(...)` 設定時鐘。
- 前端把金額四捨五入到整數時，一律用 `frontend/src/utils/amount.ts` 的 `roundAmount`，不直接用 `Math.round`。成交單價有小數，相加減之後會有極小的誤差，例如 0.5 元變成 0.49999… 元，用 `Math.round` 就會少 1 元；`Math.round` 也會把 -1,110.5 變成 -1,110，但四捨五入應該是 -1,111。
- 前端把使用者可以修改的資料從後端讀進 Redux 時，一律用 `frontend/src/utils/latestRead.ts` 的 `readLatest`。讀取和儲存可能同時進行：後端先讀出資料，才存好使用者的修改，前端收到的就是修改之前的資料，直接採用的話，使用者剛存好的結果會從頁面上消失。所以在讀取期間，如果使用者存好了同一種資料，`readLatest` 就會再讀一次。
- 交易紀錄存在瀏覽器的 IndexedDB。後端用 `DataChangeLog` 記錄使用者每次新增、修改或刪除交易紀錄，前端記下最後同步到的 revision，之後只向後端要這個 revision 之後變動的紀錄。這套同步方式另有以下規則：
  - 前端只在同步時寫入 IndexedDB，所以使用者在這台裝置新增、修改或刪除的結果，要等下次同步時由後端回傳，才會寫入 IndexedDB。
  - 同步時，前端先讀出 IndexedDB 裡的交易紀錄，再套用後端回傳的變動，得到最新的交易紀錄。
  - 後端回傳的是全部的紀錄，而不是變動時，前端直接用它取代 IndexedDB 裡的紀錄。
  - 前端無法讀出 IndexedDB 裡的交易紀錄時，就向後端要全部的紀錄。
  - 前端無法寫入 IndexedDB 時（頁面怎麼顯示見 REC-R29），最後同步到的 revision 也不會更新，因為它跟交易紀錄一起存在 IndexedDB，所以下次同步時，前端會再向後端要同樣的變動。
- 大盤指數的歷史收盤指數也存在 IndexedDB，前端記下每個指數同步到的 revision，之後只向後端要這個 revision 之後寫入的收盤指數。這套同步方式另有以下規則：
  - 後端寫入 `MarketIndexHistory` 都要經過 `_store_market_index_closes`，由這個函式給每一批收盤指數新的 revision。
  - 後端不刪除收盤指數（MKT-R9），所以不用像交易紀錄那樣記錄刪除。之後如果要刪除收盤指數，要先改掉這套同步方式，否則前端的 cache 會一直留著被刪除的收盤指數。
- 歷史收盤指數使用交易所日期。IndexedDB 無法讀寫時，前端仍可使用後端回應。
- 大盤指數頁會並行查詢加權指數與櫃買指數的歷史收盤指數，並分別記錄查詢狀態。歷史查詢每秒補回 2 筆 rate limit 額度，單一帳號最多累積 4 筆，讓兩個分頁可以各查兩個市場。
- 盤中行情回應的 `dates` 欄位提供各指數的行情日期，只有指數沒有行情時才是 `null`。前端依 MKT-R14 與 MKT-R15 使用這些日期。
- 前端新增、修改或刪除資料時都要連上後端。前端用 IndexedDB 是為了只向後端讀取有變動的交易紀錄與歷史收盤指數（見上面的兩項），不是為了讓 Taigu 離線可用：沒有網路時，畫面依 ACCT-R18 顯示。Service worker 只 cache 靜態檔案（見「Service Worker 的更新」）。

  > 設計理由：Service worker 不 cache 任何後端 API 的回應，否則前端寫入資料之後，cache 裡仍是寫入之前的回應。完整討論見 [0026](../plans/archive/0026-remove-api-cache.md)。
- 窄版的 `Main`（編輯頁以外的頁面）與 `Settings` 用整頁捲動：前端在窄版替 `body` 加上 `main-page-document-scroll` 或 `settings-page-document-scroll`，可用畫面跨過窄版與寬版的分界時，前端也跟著加上或拿掉這兩個 class。寬版的捲動容器是 `Main` 的 `<main>`，不過可用寬度至少 960px 時，捲動容器改成側邊欄旁的內容區。頁面自己的捲動容器（標了 `data-page-scroll` 的元素，例如歷史紀錄頁的列表）什麼時候捲動由各頁的樣式決定，不捲動時樣式讓它的 `overflow-y` 維持 `visible`，`Main.tsx` 依這個值判斷要不要把它當成捲動容器。
- `frontend/src/index.tsx` 在有 VirtualKeyboard API 的瀏覽器（例如 Android Chrome）把 `navigator.virtualKeyboard.overlaysContent` 設成 `true`，依 [VirtualKeyboard API 的規格](https://www.w3.org/TR/virtual-keyboard/)，這時螢幕鍵盤蓋在頁面上，viewport 不隨鍵盤縮小，所以前端在這些瀏覽器改讀 `navigator.virtualKeyboard.boundingRect` 判斷要不要隱藏安裝提示，bottom sheet、視窗與表單的樣式用 `env(keyboard-inset-height)`。`useKeyboardViewport` 只讀 `visualViewport`，所以用它判斷鍵盤有沒有開著的處理（例如窄版編輯頁固定在鍵盤上方、ACCT-R18 在鍵盤開著時收起提示）在這些瀏覽器預期不會作用。這件事還沒實測，要測的項目記在 roadmap 的「介面回饋與導覽修正」。
- 欄位旁有以下任何一種東西時，要用一個外層把它和欄位包在一起，並在外層加上 `data-keyboard-field`：
  - 清除按鈕。
  - 欄位失去焦點時就會關閉的內容，例如 `StockPicker` 的建議清單與搜尋結果。

  以下兩個地方會讀這個標記：
  - `frontend/src/utils/useDismissKeyboardOnDrag.ts` 在使用者拖動畫面時收起鍵盤。使用者從清除按鈕或這類內容開始拖動時，前端不收起鍵盤，所以欄位不會失去焦點，這類內容也不會關閉。
  - `frontend/src/components/RecordEditor/RecordEditor.tsx` 在使用者按 Escape 鍵時，判斷要關閉這類內容，還是關閉編輯器（見 REC-R13）。欄位要有 `role="combobox"`，而且這類內容開著時 `aria-expanded` 是 `true`，前端才會只關閉這類內容。
- App 的頁面都呼叫 `useAppPageMenus`（`frontend/src/utils/useAppPageMenus.ts`），關掉瀏覽器的連結與圖片選單，哪些選單關掉、為什麼只在 app 的頁面關掉，寫在這個檔案的註解。前台的頁面由 `Main` 呼叫，設定頁由 `Settings` 呼叫，後台的頁面由 `Admin.tsx` 的 `AdminShell` 呼叫，所以新增 app 的頁面時，要把頁面放在這三個元件底下。
- 新增使用 `Settings` 共用頁首的頁面時，在 `frontend/src/router.tsx` 的 route 上用 `handle` 設定 `headerTitle`，頁首才會顯示頁面的名稱。名稱寫在 route 上，而不是由頁面自己寫入，因為頁面出錯時，頁首仍然要顯示頁面的名稱（PUB-R12）。
- 窄版的 `Main` 依以下規則替 `body` 加上 class，並設定 `body` 的背景：
  - `shouldUseWhiteMobileShell` 成立時加上 `main-page-white-shell-scroll`，背景是 `--color-bg-page`。
  - `shouldUseSurfaceMobileShell` 成立時加上 `main-page-surface-shell-scroll`，背景是 `--color-bg-surface`。
  - `shouldUseWhiteMobileShell` 與 `shouldUseSurfaceMobileShell` 都不成立時加上 `main-page-gradient-scroll`，背景色隨整頁的捲動進度，從窄版儀表板漸層頂端的顏色（`--color-bg-shell-narrow-top`）漸漸變成底端的顏色（`--color-bg-shell-narrow-bottom`）。

  背景是 `--color-bg-page` 的頁面都要讓 `shouldUseWhiteMobileShell` 成立，背景是 `--color-bg-surface` 的頁面（目前只有收益分析頁）都要讓 `shouldUseSurfaceMobileShell` 成立，狀態列才會和頁面同色，因為加到主畫面的網頁 App 的狀態列顯示的是 `body` 的背景色，不是 `theme-color`，也不是頁面外框元素的背景色（在 iOS 26.2 模擬器實測）。

### 安裝 Taigu

前端只在一處接收瀏覽器的 `beforeinstallprompt` 事件，安裝提示、設定頁與歡迎頁共用這個事件，並用這個事件的 `prompt()` 叫出安裝視窗。

`manifest.json` 的 `id` 是 `/`。

> 設計理由：`navigator.install()` 要求 manifest 有 `id`，所以先設好 `id`，之後改用 `navigator.install()` 時就不用再改 manifest；`/` 跟沒有 `id` 時瀏覽器用 `start_url` 算出來的值相同，所以已經安裝的 PWA 不受影響。

### 頁面的 Head

每個頁面用 `PageMeta`（`frontend/src/components/PageMeta/PageMeta.tsx`）render React 19 原生的 `<title>`、`<meta>`、`<link>`，React 把這些 tag 放進 head，換到其他頁面時移除舊頁面的 tag。Prerender 也用這些頁面產生 HTML 裡的 head tag，所以頁面的 metadata 只寫在頁面裡。

> 設計理由：Metadata 不抽成頁面與 prerender 共用的常數，因為以後新增公開頁面時，要記得同時把 metadata 登記到 prerender。也不用 `react-helmet-async`，因為要改寫全部用到 `PageMeta` 的頁面，以後升級 React 時也要等這個套件支援新版。完整討論見 [0010](../plans/archive/0010-frontend-vite-migration.md)。

#### 前端啟動時移除預設的 Head Tag

`index.html` 的 head 裡寫著歡迎頁版本的頁面標題、頁面說明、canonical 與分享預覽的 tag（PUB-R7）。前端在第一次 render 之前，移除 head 裡 `PageMeta` 會 render 的每一種 tag（`PageMeta.tsx` 的 `PAGE_META_TAGS`），所以每個頁面都要用 `PageMeta` 寫出頁面標題。Prerender 產生的 HTML 也一樣，前端先移除這幾種 tag，再由 React 插入頁面用 `PageMeta` 寫的 tag。

> 設計理由：`index.html` 要保留預設的 tag，因為不執行 JavaScript 的 client 抓取非公開頁面的網址時，要讀到歡迎頁的版本（PUB-R7）；前端要在第一次 render 之前移除這些 tag，因為 React 不會取代既有的同名 tag：以 React 19.3 實測，head 裡已經有 canonical 時，React 把自己的 canonical 加在 head 的最後面，head 裡就有兩個 canonical。在預設的 tag 加上標記、等 React 插入同名的 tag 之後再移除有標記的 tag 也可行，但第一次 render 之前就移除的話，head 裡只會有一組 tag，不用另外判斷 React 插入了哪些 tag。完整討論見 [0010](../plans/archive/0010-frontend-vite-migration.md)。

#### 封面圖的版本號

分享預覽的封面圖網址帶有版本號（PUB-R8）。換掉 `frontend/public/cover.jpg` 時，要同時把 `index.html` 裡 `og:image` 與 `twitter:image` 的版本號加一。

> 設計理由：圖片的網址沒變時，Facebook 會沿用之前抓過的圖，所以[官方文件](https://developers.facebook.com/docs/sharing/webmasters/images)要求換圖時也換網址。版本號放在 query string，不放在檔名裡，這樣 `https://taigu.tw/cover.jpg` 這個舊網址也會回傳新圖。

### 交易紀錄、現金股利紀錄、買賣計畫與手續費折讓的編輯器

交易紀錄、現金股利紀錄、買賣計畫與手續費折讓的編輯器（`frontend/src/components/TradeRecordEditor/`、`CashDividendRecordEditor/`、`TradePlanEditor/`、`HandlingFeeDiscountEditor/`）共用 `frontend/src/components/RecordEditor/` 的段落、日期欄位、金額摘要與完成畫面。交易紀錄、現金股利紀錄與買賣計畫的編輯器的「股票」欄位都是 `StockPicker`，MKT-R20 的處理寫在 `StockPicker` 裡面。

- REC-R22 到 REC-R24 用到的庫存股數、「持股」與「最近記過」列出的股票，以及累計現金股利，前端都從 Redux 裡已經載入的交易紀錄與現金股利紀錄算出，不另外向後端要。
- REC-R3 的證交稅率表寫在前端的程式碼裡，交易紀錄與買賣計畫的編輯器（PLAN-R7）共用同一個試算函式；前端從後端的股票資料拿到每檔股票的證券類型（MKT-R23）。

  > 設計理由：稅率表放在前端的程式碼，不放在資料庫，也不由後端計算。預設手續費是使用者在編輯器裡打字時同步算出來的試算值，後端不計算也不驗證手續費，放在後端就得每改一個欄位問一次後端，或把規則再傳給前端；稅率表只在修法時才改，改了要有測試、經過 review 再上線，放在資料庫反而要另做管理介面。完整討論見 [0015](../plans/archive/0015-securities-tax-rates.md)。

- 後端回額度不足時，前端先關掉最先開啟、而且沒有設定 `staysOpenOnQuotaExceeded` 的視窗，再顯示 `PlanUpsellModal`（見 BILL-R9）；交易紀錄、現金股利紀錄、買賣計畫與手續費折讓的編輯器視窗都設定了 `staysOpenOnQuotaExceeded`（REC-R7、PLAN-R5；手續費折讓不受額度限制，見 FEE-R13）。使用者在 `PlanUpsellModal` 點「查看 Standard 方案」時，前端關掉所有視窗再換頁，編輯器這時不顯示「捨棄變更？」。

### 確認視窗與上一頁

視窗（`Modal`）與 bottom sheet 開啟時，前端會在瀏覽紀錄加上一筆，讓使用者按上一頁時不會離開頁面。使用者按上一頁時，前端會執行視窗取消按鈕的動作；如果開著的是 bottom sheet，則和使用者點它外面的地方一樣處理。如果視窗或 bottom sheet 沒有因此關閉（例如編輯器先顯示「捨棄變更？」），前端就再加一筆，讓使用者再按一次上一頁時也不會離開頁面。

視窗的取消按鈕停用時，使用者按上一頁、按 Escape 鍵或點視窗外面，視窗都不會關閉。

有些確認視窗開在編輯器、bottom sheet 或編輯頁上方，例如「捨棄變更？」與從編輯器開啟的刪除確認視窗。這種確認視窗（`manageHistory={false}` 的 `Modal`）不加瀏覽紀錄，改用 React Router 的 `useBlocker` 攔下上一頁：

- 使用者按上一頁時，React Router 先恢復原本的網址，前端再執行確認視窗取消按鈕的動作，所以下面的編輯器、bottom sheet 或頁面不受影響。
- 使用者確認的操作成功之後，前端就不再攔下上一頁，因為有些操作成功之後，前端會自己在瀏覽紀錄退回一筆。如果前端還在攔，這次退回也會被攔下。例如使用者在窄版的編輯頁按「捨棄變更」時，前端會退回一筆，回到開啟編輯頁之前的頁面。

`useBlocker` 只在 data router 裡能用，而 `MemoryRouter` 不是 data router，所以測試要用 `frontend/src/testing/` 提供的 router。

> 設計理由：使用者按「捨棄變更」時，確認視窗和下面的編輯器會同時關閉。如果前端替兩者都加了一筆瀏覽紀錄，關閉時只會退回替確認視窗加的那一筆。替編輯器加的那一筆，要網址停在它上面時前端才會退回，但這時網址還停在確認視窗的那一筆，所以編輯器的那一筆會留在瀏覽紀錄裡。

### 圖表

前端的 ECharts 圖表一律透過 `Chart`（`frontend/src/components/Chart/`）render，不直接使用 `echarts-for-react`，因為 `Chart` 讓觸控叫出的 tooltip 在使用者按下圖表以外的地方時收起，並讓圖表的文字跟頁面用同一套字型（見 `ui-guidelines.md` 的「Design Token、共用元件與圖示」）。

`Chart` 只載入 `frontend/src/components/Chart/echarts.ts` 列出的 ECharts 元件，ECharts 不會畫出沒有列出的元件，所以圖表要用到新的元件時，要先加進這個檔案。

### Design Token

前端的樣式從 `frontend/src/styles/` 取值。Token 分成原始色與用途 token 兩層，`tokens/_palette.scss` 的原始色只給 `tokens/` 用，元件只用用途 token。每一類 token 都以 Sass map 定義，`base/_root.scss` 把它們在 `:root` 輸出成 CSS custom properties，元件寫 `var(--color-text-secondary)` 讀取。

`tokens.module.scss` 用 `:export` 把同一份 map 交給 TypeScript，ECharts 的選項與 SVG 圖示的顏色都從 `styles/tokens.ts` 讀取。

> 設計理由：Token 以 Sass map 定義，從同一份 map 輸出 CSS custom properties 與給 TypeScript 的值，透明色在 Sass 裡算成固定的值。直接手寫 CSS custom properties、用 `color-mix()` 組出透明色的話，TypeScript 用 `getComputedStyle` 讀到的是還沒算出結果的 `color-mix(...)` 字串，ECharts 無法使用，而且公開頁面的 prerender 在 Node 裡執行，沒有 `getComputedStyle`。不用 Style Dictionary 從 DTCG 格式的 JSON 產生 token，因為那要多一個 build 步驟與 dependency，而 `main` 上只有網頁一個平台。斷點只留在 Sass，因為 media query 裡不能用 `var()`。完整討論見 [0011](../plans/archive/0011-design-system.md)。

每個 SCSS 檔用 `@use "styles" as ds;` 載入 `styles/`，`ds` 只提供 CSS custom properties 做不到的部分：斷點的 `ds.down()`、`ds.up()`、`ds.breakpoint()`，窄版與寬版（見 ui-guidelines.md 的「版面」）的 `ds.narrow-layout` 與 `ds.wide-layout`，以及 `styles/mixins/` 裡的 mixin，例如 focus ring，以及把文字留在 DOM 裡、但不顯示在畫面上的 `ds.visually-hidden`。TypeScript 的 media query 由 `utils/mediaQuery.ts` 從同一組值產生，所以跟 SCSS 在同一個像素切換；元件用 `useIsNarrowLayout()` 判斷窄版。

> 設計理由：元件不透過 Sass function（例如 `ds.color(text-secondary)`）取值，因為 devtools 裡看到的 SCSS 寫法會跟輸出的 CSS 不同，設計稿也不能照抄元件的寫法。完整討論見 [0011](../plans/archive/0011-design-system.md)。

#### CSS 的分層

`styles/base/index.scss` 用 cascade layer 宣告兩層，先宣告的層優先順序較低：

- `base`：`:root` 的 token 與全域的元素樣式。
- `primitives`：樣式會被其他元件或頁面蓋過的共用元件，例如 `Button`、`FormPageShell` 與 `PhoneFrame`。只在一個頁面裡共用的元件也算，例如個股詳情頁的 `SectionFrame`。蓋過的方式有三種：

  - 傳 class 給元件。
  - 借用元件的 class，例如 `InstallPrompt` 借用 `ToastList` 的 `.toast`。
  - 用 selector 選到元件，例如紀錄頁用 `.day_records > :first-child` 調整 `ListRow`。

  共用元件的某個元素第一次被蓋過樣式時，就在同一個 PR 裡把這個元素的所有樣式放進這一層，包括各種 variant 與狀態的樣式，並在檔案開頭重複 `@layer base, primitives;`，讓不論哪個檔案先載入，兩層的順序都不變。

  元件用來調整其他元件的樣式要留在層外，例如 `FormPageShell` 的 `.header` 與 `.submit_button`。放進層裡的話，遇到不在任何一層的元件時一定蓋不過，遇到同一層的元件時則取決於 specificity 與載入順序。

其他元件與頁面的樣式不放進任何一層，所以不論 selector 的 specificity 或 CSS 載入的順序，都會蓋過這兩層。頁面要調整 `primitives` 裡元件的尺寸或外觀時，傳 `className` 寫自己的樣式即可，不需要 `!important`。不過顏色優先用元件提供的 variant 調整，例如 `Button` 的 `dangerous`，讓同一種用途的按鈕在每個畫面長得一樣。Caller 自己寫的顏色與底色也會蓋過元件在 hover、停用與等待中的樣式，所以這類規則要用 `:not(:disabled, [data-disabled], [data-waiting])` 這類 selector 保留停用與等待中的樣式。

> 設計理由：用 cascade layer 而不靠提高 specificity 或 `!important`，因為 CSS Modules 的檔案在 build 之後的載入順序不固定，同樣 specificity 的兩條規則誰贏會隨頁面改變；`!important` 則會讓元件為了不被蓋過也加上 `!important`，互相疊加。`primitives` 放在 `base` 之上，是因為全域的 `button { font: inherit; }` 這類元素樣式不能蓋過元件。

#### Stylelint 沒有檢查的規則

`make test` 與 CI 執行 stylelint，擋下沒有用 token 的寫法，擋下哪些寫法寫在 `frontend/stylelint.config.mjs`。以下規則 stylelint 沒有檢查，由 code review 檢查：

- 需要新的顏色時，在 `tokens/_color.scss` 新增一個用途 token。
- 480ms 以上的 `transition` 與 `animation` 時間寫成元件裡的 Sass 變數。
- `calc()`、`clamp()` 這類函式裡的長度跟函式外一樣用 token。
- 字級、字重、行高、圓角與間距用元件自己定義的 Sass 變數時，變數宣告的上一行要用註解寫明為什麼不用 scale 上的值。

## 付款與額度

- 綠界（ECPay）用 server 對 server 的通知，把第一次付款的結果送到 `ReturnURL`，把之後每期扣款的結果送到 `PeriodReturnURL`，後端回 `1|OK` 表示收到。後端對 `ReturnURL` 回 `0|ERROR` 時，綠界會在 5 到 15 分鐘後再送一次，當天共送 4 次（[綠界文件 2878](https://developers.ecpay.com.tw/2878/)）；`PeriodReturnURL` 每期只送一次通知（[綠界文件 5631](https://developers.ecpay.com.tw/5631/)），文件沒有寫到重送。
- 後端從三個地方得知第一次付款的結果（BILL-R14）：`ReturnURL` 的通知、綠界把瀏覽器導到 `OrderResultURL` 時 POST 的付款結果，以及每天的到期處理用 `QueryTradeInfo/V5` 查詢的結果（BILL-R29）。三個地方的程式先把付款結果轉成同一種格式，再交給 `api-server/main/billing/services/subscription.py` 裡同一段驗證（BILL-R16）與記下付款結果的程式，所以新增或修改驗證規則時，三個來源一起生效。
- 後端寫入資料之前，先用 `api-server/main/billing/services/entitlements.py` 檢查使用者的方案還有沒有額度，額度不足時回 402 與 `QUOTA_EXCEEDED`，前端收到這個回應時顯示 `PlanUpsellModal`（見 BILL-R9）。

### 綠界的定期扣款

後端依賴綠界定期扣款的這些行為：

- 每期的扣款日固定在第一次扣款的那一天，那個月沒有那一天時改在月底；扣款失敗時，沒有補授權的話，綠界要到下一期的扣款日才會再扣款（[綠界文件 2868](https://developers.ecpay.com.tw/2868/)）。BILL-R14 依此推算每期的結束時間，BILL-R22 依此在本期沒有扣款成功時結束訂閱。
- 授權時卡片已經到期，或連續 6 次扣款失敗時，綠界自動終止定期扣款（[綠界客服中心 16214](https://support.ecpay.com.tw/16214/)）。
- 終止的定期扣款不能重新啟用（[綠界文件 2900](https://developers.ecpay.com.tw/2900/)）。
- `QueryCreditCardPeriodInfo` 回傳的 `TotalSuccessTimes` 算進第一次扣款，所以剛付款的定期扣款，`TotalSuccessTimes` 是 1（在綠界的 stage 環境實測）。後端依這個行為產生定期扣款成功紀錄的 `provider_request_id`，讓通知與查詢對到同一筆紀錄（見「付款紀錄」一節）。

### 付款紀錄

後端用 `SubscriptionPayment` 記下每一筆付款與每期扣款，下面這些機制跨了好幾個檔案：

- `BillingProfile.initial_payment` 指向讓訂閱變成自動續訂中的那筆付款。這筆付款的 `provider_subscription_id`（綠界的 `MerchantTradeNo`）就是 BILL-R27 所說訂閱自己的定期扣款，`paid_at` 存綠界記錄的付款時間，是 BILL-R14 推算每期結束時間的起點。自動續訂中的訂閱一定有 `initial_payment`；沒有的話，後端不知道要向綠界查詢或終止哪一份定期扣款，所以停止自動續訂時回錯誤，每天的到期處理也不處理這份訂閱，只記下錯誤。
- 定期扣款成功的紀錄，`provider_request_id` 是「第一次付款的 `MerchantTradeNo`」加上 `P` 與 `TotalSuccessTimes`。後端從 `PeriodReturnURL` 的通知記下扣款，或照 BILL-R22 從查詢的結果記下扣款時，都用這個編號，所以只要兩邊的 `TotalSuccessTimes` 一樣算進第一次扣款，同一次扣款不論先從哪一邊記下，另一邊都會對到同一筆紀錄，本期只延後一次（BILL-R20）；通知這一邊還沒有實測，要測的項目記在 roadmap 的「訂閱流程少見情況的修正」。扣款失敗的紀錄改用 `F` 加上通知裡的 `Gwsr`（沒有 `Gwsr` 時用 `TradeNo`）。
- 訂閱已經是自動續訂中時，若另一筆付款成功（BILL-R27），後端會將這筆付款的 `provider_subscription_termination_pending` 欄位設為 true，直到綠界終止這筆付款的定期扣款。每天的到期處理依這個欄位再請綠界終止。
- 每天的到期處理逐份處理等待期內的訂閱，處理其中一份時綠界回傳錯誤的話，這份訂閱留到下一次再處理，不影響其他訂閱。

### 白名單

白名單存在 `standard_whitelist` table，一位使用者一列，另外記錄加入的原因（`note`）與加入的時間。

> 設計理由：白名單不存成 `BillingProfile` 的欄位，因為後端有些地方會讀出整筆 `BillingProfile` 再整筆存回去，白名單存在同一列的話，開發者修改白名單時，修改可能被同時進行的這些處理蓋掉。分開存的代價是每次判定方案都要多查一次 `standard_whitelist`，不過這次查詢只是用 user id 透過 index 找出一筆資料。完整討論見 [0002](../plans/archive/0002-standard-whitelist.md)。

開發者用 management command `standard_whitelist` 維護白名單。

> 設計理由：白名單不用 Django admin 或 Taigu 裡的管理頁面維護，因為後端沒有啟用 Django admin，`User` 也沒有 `is_staff` 欄位，要另外做 staff 的權限與登入方式；也不寫在設定檔或環境變數裡，因為那樣每次修改白名單都要重新部署，或改 prod 的 `.env` 再重新啟動後端。完整討論見 [0002](../plans/archive/0002-standard-whitelist.md)。

## 使用統計

使用紀錄（USAGE-R1）存在 `daily_activity` table，帳號刪除時一併刪除（USAGE-R2）。前端在 USAGE-R1 規定的時候呼叫 `open-session`，並用 `platform` 參數帶上使用者用的平台。Request 沒有帶這個參數，或帶的值不是 USAGE-R1 的其中一個平台時，後端回 400，不記下使用紀錄。

2026-10-25（含）以前，還有使用者開著不會帶 `platform` 參數的舊版前端。當時的後端仍會記下舊版前端送來的使用紀錄，`platform` 欄位存成 `null`。所以在這段期間，同一位使用者同一天除了 `platform` 有值的使用紀錄，可能還有一筆 `platform` 是 `null` 的使用紀錄。

`open-session` 的 request 沒通過 CSRF 檢查時，前端依 ACCT-R16 處理，提示則依 USAGE-R1。

## 後台

後端把後台的 endpoint 都放在 `/api/admin/` 底下，由 `api-server/main/admin_console/` 這個 app 處理，每支 endpoint 都用同一個權限檢查：先確認登入狀態，沒有登入時跟其他需要登入的 endpoint 一樣回 401（見 ACCT-R4），前端照常更新 access token 再重送；已經登入但不是 superuser 時回 404。會修改資料的 endpoint 先確認是不是 superuser，再檢查 CSRF token，所以不是 superuser 的 request 沒帶 CSRF token 時也回 404，不會因為 CSRF 檢查失敗而回 403。

使用者是不是 superuser，記在 `User` 從 Django 的 `AbstractUser` 繼承的 `is_superuser` 欄位，由開發者照 ADMIN-R2 設定。`me` 的回應帶有 `is_superuser`，前端用它決定要不要顯示後台的入口與頁面。

前端的後台頁面用 lazy load 載入，所以一般使用者開啟其他頁面時不會載入或執行後台的程式碼；不過 service worker 照常 precache 後台的 chunk。

> 設計理由：後台的 chunk 不排除在 precache 之外，因為 service worker 用 cache 裡的舊版 `index.html` 回應頁面載入，排除的話，前端每次上線新版之後，舊版頁面要求的舊版後台 chunk 已經不在 Cloudflare Pages 上，後台會載入失敗。完整討論見 [0004](../plans/archive/0004-admin-console.md)。

後端在每次讀取後台的統計時，依 ADMIN-R5 從 `daily_activity`、`User`、`BillingProfile`、`standard_whitelist` 與付款的 table 計算，不存每天的彙總數字。

各訂閱狀態的人數（ADMIN-R10）讀的是 `BillingProfile` 記下的 `subscription_status` 與 `cancel_at_period_end`；沒有 `BillingProfile` 的使用者，就是 ADMIN-R10 所說還沒記下訂閱狀態的使用者。

## 能力與網址對照

下表列出每項能力的網址與描述它的 spec。儀表板 `/` 沒有自己的 spec，畫面上的各區塊與新增交易紀錄的入口分屬「交易紀錄與現金股利」「持股」「投資績效」「費用與稅」「市場行情」這幾個能力，所以這幾列的網址都有 `/`。

| 能力 | 網址 | Spec |
| --- | --- | --- |
| 交易紀錄與現金股利 | `/`、`/records`、`/records/trade/new`、`/records/trade/:recordId/edit`、`/records/cash-dividend/new`、`/records/cash-dividend/:recordId/edit`、`/settings/data-controls` | [records.md](capabilities/records.md) |
| 持股 | `/`、`/market`、`/market/holding/:sid` | [holdings.md](capabilities/holdings.md) |
| 投資績效 | `/`、`/earning-analysis`、`/market`、`/market/:sid` | [performance.md](capabilities/performance.md) |
| 費用與稅 | `/`、`/handling-fee`、`/handling-fee/discounts/new`、`/handling-fee/discounts/:discountId/edit` | [handling-fees.md](capabilities/handling-fees.md) |
| 市場行情 | `/`、`/market-index`、`/search`、`/market`、`/market/:sid`，以及各編輯器的「股票」欄位 | [market-data.md](capabilities/market-data.md) |
| 個股詳情 | `/market/:sid`、`/market/holding/:sid`、`/market/favorites/:sid` | [stock-details.md](capabilities/stock-details.md) |
| 自選股 | `/market`、`/market/favorites/:sid` | [favorites.md](capabilities/favorites.md) |
| 買賣計畫 | `/plans`、`/plans/new`、`/plans/:planId/edit`、`/market` | [trade-plans.md](capabilities/trade-plans.md) |
| 前台導覽 | NAV-R2 列出的頁面 | [navigation.md](capabilities/navigation.md) |
| 帳號 | `/login`、`/settings`、`/settings/user-info`、`/settings/account-binding`，以及 ACCT-R18 適用的頁面 | [account.md](capabilities/account.md) |
| 方案與付款 | `/settings/current-plan` | [billing.md](capabilities/billing.md) |
| 問題回報 | `/settings`、`/settings/issue-report` | [issue-reports.md](capabilities/issue-reports.md) |
| 使用統計 | 要登入才能使用的頁面（見 ACCT-R3），後台 `/admin` 底下的頁面除外 | [usage-stats.md](capabilities/usage-stats.md) |
| 安裝 Taigu | NAV-R2 列出的頁面、`/settings`、`/welcome` | [app-install.md](capabilities/app-install.md) |
| 後台 | `/admin`、`/admin/usage`、`/admin/subscriptions`、`/admin/issue-reports`、`/settings` | [admin.md](capabilities/admin.md) |
| 公開頁面 | `/welcome`、`/privacy-policy`、`/terms-of-service`、其他找不到的網址，以及因為 PUB-R12 而無法顯示的任何頁面 | [public-pages.md](capabilities/public-pages.md) |

## Data Model

- 證券代號在 API 與前端叫做 `sid`，在 `security` table 裡是主鍵 `id`，在參照 `security` 的 table 裡是 `security_id`，型別都是字串，例如 `"2330"`、`"0050"`。用證券代號當主鍵的前提是一個代號不會先後代表兩檔不同的證券：《中華民國證券市場編碼原則》規定市場別或產業類別變更時代號不變，但沒有禁止把下市證券的代號編給其他股票，如果之後出現這種情況，要改用跟代號無關的主鍵。
- 參照 `User` 的 table 都設 `on_delete=CASCADE`，所以刪除帳號時，使用者的資料跟著刪除。新增存使用者資料的 table 也要這樣設。
- `TradeRecord` 與 `CashDividendRecord` 的 `deal_time` 是日期，沒有時間：交易紀錄存的是交易日期，現金股利紀錄存的是入帳日期。
- `TradeRecord` 沒有記錄買賣方向的欄位，`deal_quantity` 以股為單位，買進時是正數，賣出時是負數，前端依正負號判斷買賣。
- 金額欄位有 `TradeRecord` 的 `handling_fee`、`CashDividendRecord` 的 `cash_dividend`、`HandlingFeeDiscountRecord` 的 `amount` 與 `SubscriptionPayment` 的 `amount`，都存新台幣的整數元。`TradeRecord` 的 `handling_fee` 是券商手續費與證交稅的合計（REC-R3），沒有分開記錄證交稅的欄位。
- `Security` 只由 `update_securities` 這個 cron job 建立（MKT-R10），沒有程式會刪除 `Security`；`is_delisted` 由這個 cron job 依 MKT-R25 寫入。`update_securities` 更新證券名稱時，在同一個 transaction 裡替這檔證券的每一筆交易紀錄，向紀錄的擁有者記一筆 `operation` 是 `upsert` 的 `DataChangeLog`，讓前端下一次同步時重新下載這些紀錄，因為前端存在 IndexedDB 的交易紀錄帶著證券的名稱（MKT-R10）。
- `security_type` 是 `null` 時代表證券類型未分類（MKT-R23）。

  > 設計理由：後端只記下每檔股票的證券類型這個事實，不替每一檔股票記下稅率，因為證交稅率是法律依證券類型規定的，修法時也是整類一起改，而且停徵與減半都有起訖日期，修法後同一檔股票不同日期的交易可能適用不同稅率；每檔記一個稅率表達不出日期，修法時還要改上千筆資料。完整討論見 [0015](../plans/archive/0015-securities-tax-rates.md)。

- `Security` 的 `quote_date`、`quantity`、`price` 與 `fluct_price` 存這檔證券最近一個交易日的行情，盤中抓即時行情的 cron job（MKT-R1）更新這幾個欄位，`price` 是 MKT-R2 決定的目前價格，收盤後就是收盤價。證券還沒有行情時，這幾個欄位都是 `null`，API 回傳價格、漲跌與成交量時把 `null` 當成 0，行情日期則回傳 `null`；前端照 FAV-R10 把 0 元當成還沒有價格。
- `StockPricePerMinute` 與 `MarketIndexPerMinute` 存盤中的走勢，保留期間見 MKT-R7。`number` 欄位是這一列資料在盤中的時間：`MarketIndexPerMinute` 是從 09:00 起算的分鐘數，`StockPricePerMinute` 則是 5 分鐘一格，值是 0、5、10 到 270。
- `DataChangeLog` 目前只記交易紀錄的變動，前端怎麼用它同步見「前端」一節。這個 table 另有以下規則：
  - `revision` 在同一位使用者的同一種資料裡從 1 開始遞增。
  - 使用者刪除交易紀錄時，後端也記一筆 `operation` 是 `delete` 的紀錄；證券改名時，後端也替這檔證券的交易紀錄記 `upsert`（見上面 `Security` 的那一項）。
  - 每天的 cron job（`cleanup_data_change_logs`）刪掉超過 90 天的紀錄，但保留每位使用者最新的一筆。
  - 前端同步交易紀錄時，用 `since_revision` 送出最後同步到的那一筆變動的 `revision`。如果那一筆變動還在 `DataChangeLog` 裡，而且前端沒有落後太多筆，後端就只回傳之後的變動，否則回傳全部的交易紀錄。限制落後的筆數，是因為後端要把這些變動都載入記憶體，才能算出前端缺了哪些交易紀錄。
