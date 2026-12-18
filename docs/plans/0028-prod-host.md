---
id: "0028"
title: prod-host
status: draft
specs:
  - docs/specs/architecture.md
depends_on: []
---

# 0028 Prod 換到台北區的 `t4g.micro`，修正 Cron Job 的 OOM

## 目標

讓後端的 cron job 不再被 OOM killer 結束：`update_securities` 解析證券清單時不再一次佔用大量記憶體，主機也設定 swap，並把 prod 搬到 AWS 台北區、比原本便宜的 `t4g.micro`。另外，EC2 改成只接受經過 Cloudflare 的連線，讓 Cloudflare 的防護不會被繞過。

## 範圍

- 在 AWS 台北區（`ap-east-2`）開一台 `t4g.micro` 的 EC2，設定 1 GB 的 swap，照 README 架好部署環境，把資料庫從新加坡區的 EC2 搬過來，再把 Cloudflare 上 `api.taigu.tw` 的 DNS 紀錄改指向新的 EC2；確認新的 EC2 正常運作之後，停止並刪除舊的 EC2。
- 新的 EC2 的 security group 只讓 Cloudflare 公布的 IP 範圍連到 80 與 443 port。
- `scripts/build.sh` build prod 的 `api-server` 與 scheduler 的 image 時，platform 從 `linux/amd64` 改成 `linux/arm64`。
- 部署後端的 workflow 改在 GitHub Actions 的 ARM runner 上 build `api-server` 與 scheduler 的 image，並改成對台北區的新 EC2 部署。`aws/` 的 IAM policy，以及 README 裡套用 SSM document 的步驟與其他指令裡的 region、instance ID，也一起改成台北區的新 EC2。
- `update_securities` 解析證交所的證券清單時，改成邊讀邊解析，不先把整份 HTML 建成 DOM 樹。
- `gunicorn.conf.py` 的 worker 數固定為 3 個，不再依 `os.cpu_count()` 計算。

### 刻意不做的事

- 不改成讓瀏覽器直接連到 EC2（DNS only），見「決策」。
- 不減少開啟 Taigu 時依序送出的 request 批次，已經記在 roadmap 的「技術改善」。這件事要先讓後端的新 endpoint 上線，再讓前端改用它，得分成兩個 PR，而一份 plan 只對應一個 PR。
- 不做 cron job 失敗時的通知，已經記在 roadmap 的「技術改善」。
- 不關閉 EC2 的 SSH port。

## 決策

### 機型

- 選項：維持 `t2.micro` 只加 swap、`t4g.micro`、`t4g.small`。
- 取捨：
  - 原本的 `t2.micro`（1 vCPU、1 GB、沒有 swap）閒置時約有 235 到 250 MB 可用。2026 年 12 月 14、16、17 日 22:30 的 `update_securities` 都被 OOM killer 結束，被結束時各佔用約 220 到 240 MB。12 月 18 日 12:53 也有一個佔用 124 MB 的 python process 被結束，但 Ubuntu 的 `apt-daily`（每天自動下載系統更新的 job）在前一分鐘開始執行，所以這次比較可能是 `apt-daily` 造成的短暫尖峰，不是交易時段的流量。
  - 改成邊讀邊解析證券清單之後，`update_securities` 不再一次佔用大量記憶體；`apt-daily` 這類短暫的尖峰造成記憶體不夠時，kernel 可以先把資料換到 swap。所以 1 GB 記憶體加上 swap 應該就不會再發生 OOM，目前的證據不足以支持需要 2 GB 的 `t4g.small`。
  - CPU 不是瓶頸：開機 22 天的平均使用率 6.8%，steal time 0.1%。
  - `t2` 在台北區沒有提供，搬到台北區就要換機型。同樣 1 GB 記憶體，`t4g.micro` 比 `t2.micro` 便宜（台北區 `t4g.micro` 每小時 $0.0097，新加坡區 `t2.micro` $0.0146），而且有專用的 EBS 頻寬（基準 87 Mbps、最高 2,085 Mbps），`t2.micro` 則跟網路共用頻寬。Swap 放在 EBS 上，所以用到 swap 時，`t4g.micro` 應該比較不會拖慢其他 process，不過這一點沒有實測。
  - `t4g.micro` 有 2 vCPU，`gunicorn.conf.py` 依 `os.cpu_count()` 算的話會開 5 個 worker。每個 worker 約佔用 80 MB 記憶體，比原本的 3 個 worker 多佔用約 160 MB，而原本閒置時只有約 235 到 250 MB 可用，剩下的記憶體不夠 cron job 使用，所以 worker 數要固定為 3 個，跟原本在 `t2.micro` 上一樣。
  - `t4g` 是 ARM 架構，image 要在 ARM 上 build。CI 的 `lint-and-test` 本來就跑在 `ubuntu-24.04-arm`，開發者的 Mac 也是 ARM，所以後端的依賴在 arm64 上都能執行。
- 結論：`t4g.micro`（Graviton2，2 vCPU、1 GB），另外設定 1 GB 的 swap，gunicorn 固定開 3 個 worker。

### Region

- 選項：維持新加坡區（`ap-southeast-1`）、搬到台北區（`ap-east-2`）。
- 取捨：
  - 換成 `t4g` 本來就要開新的 EC2、搬資料庫，instance ID 也會變，README、`aws/` 的 IAM policy 與部署的 workflow 都要改，所以換 region 只是多改一個值。
  - 從中華電信的網路連到 AWS 台北區，一次網路來回約 7 ms，連到新加坡區約 60 ms。Request 會先經過 Cloudflare 的節點，所以被導到台北節點的使用者（例如用手機行動網路的使用者），每個 request 大約可以少 40 到 50 ms；這是推估，沒有實測。
  - `t4g.micro` 的 on-demand 價格：台北區每小時 $0.0097，新加坡區 $0.0106（資料來源：instances.vantage.sh，彙整 AWS 的價格表）。
- 結論：台北區。

### API 是否經過 Cloudflare Proxy

- 選項：
  - 維持 Cloudflare proxy，並把 EC2 的 security group 限制成只收 Cloudflare 的 IP。
  - 改成 DNS only，讓瀏覽器直接連到 EC2，origin 改用 Let's Encrypt 的憑證。
- 取捨：
  - 2026 年 12 月 18 日的實測：從中華電信固網連 `api.taigu.tw`，Cloudflare 回的 `cf-ray` 是 `SJC`（聖荷西），光是建立到 Cloudflare 節點的 TCP 連線就要 133 ms，每個 API request 約 330 到 490 ms，後端處理每個 request 只用 2 到 6 ms。開發者的手機改用行動網路時，Cloudflare 的節點是 `TPE`（台北）。
  - DNS only 可以讓中華電信固網使用者的每個 API request 從約 350 ms 降到約 10 到 20 ms（從連到 AWS 台北區的網路來回時間推估），但 API 就沒有 Cloudflare 的 WAF，Cloudflare 也不再替 API 擋應用層的 DDoS 攻擊；AWS Shield Standard 只自動防護網路層與傳輸層的攻擊。
  - 原本的 EC2 的 443 port 對所有 IP 開放，所以任何人只要知道 EC2 的 IP，就能繞過 Cloudflare 直接連到 reverse-proxy。維持 proxy 時要一起補上這個缺口，Cloudflare 的防護才有效。
- 結論：維持 Cloudflare proxy，security group 只收 Cloudflare 的 IP。實測中被導到美國的是中華電信固網，行動網路連到台北節點，為了一部分使用者的速度，讓所有使用者失去應用層的防護，不划算。

### `update_securities` 的記憶體

- 選項：只靠 swap、改成邊讀邊解析證券清單。
- 取捨：在 dev 實測，證交所上市證券清單的 HTML 約 10 MB，`update_securities` 用 PyQuery 把它整份建成 DOM 樹時，process 的記憶體從 97 MB 漲到 258 MB，最後只留下 1,407 筆證券。只靠 swap 的話，這個 job 每晚仍會短暫佔用約 260 MB，在 1 GB 的主機上每晚都要用到 swap。
- 結論：改成邊讀邊解析，解析完的資料只留下需要的欄位。

### EC2 的購買方式

- 選項：on-demand、Compute Savings Plan、EC2 Instance Savings Plan（1 年或 3 年，不預付或全額預付）、Spot。
- 取捨：

  <!-- prettier-ignore -->
  | 購買方式（台北區 `t4g.micro`） | 期間 | 預付 | 每年約多少 |
  | --- | --- | --- | --- |
  | On-demand | 無 | 無 | $85 |
  | Compute Savings Plan | 1 年 | 不預付 | $67 |
  | EC2 Instance Savings Plan | 1 年 | 不預付 | $53 |
  | EC2 Instance Savings Plan | 1 年 | 全額預付 | $50 |
  | EC2 Instance Savings Plan | 3 年 | 全額預付 | $32 |

  - EC2 Instance Savings Plan 綁定 `t4g` 與台北區。
  - Spot 的中斷率是 10 到 15%，這台 EC2 上有資料庫，被中斷時資料庫也會停止。
  - Savings Plan 不包含 EBS、公用 IPv4 與流量的費用。
- 結論：搬遷之後先用 on-demand 跑 1 到 2 週，確認 1 GB 記憶體加上 swap 夠用，再由開發者購買 1 年期、全額預付的 EC2 Instance Savings Plan。不選 3 年，因為產品還在早期，機型可能再換。

## 做法要點

- 搬遷是有風險、難以復原的操作，照這個順序做：
  1. 在這個分支上改好 workflow、`scripts/build.sh`、`aws/`、README、`gunicorn.conf.py` 與 `update_securities`。
  2. 注意：這一步會產生費用，先取得開發者同意。在台北區開一台 `t4g.micro` 的 EC2，並綁定 Elastic IP。
  3. 在新的 EC2 上設定 1 GB 的 swap。
  4. 在新的 EC2 上照 README 架好環境。
  5. 在新的 EC2 上用這個分支 build 的 arm64 image 啟動 container。
  6. 確認新的 EC2 的 `/api/health/` 回 200。
  7. 選一個交易時段外、而且 22:30 的 `update_securities` 與 03:20 到 03:40 的 cron job 都沒有在執行的時間，做第 8 到 12 步。
  8. 注意：從這一步到第 12 步確認 prod 正常為止，使用者無法使用 Taigu。停止舊的 EC2 上的 `api-server` 與 scheduler，讓資料庫不再寫入。
  9. 在舊的 EC2 上用 `pg_dump` 備份資料庫。
  10. 在新的 EC2 上還原備份。
  11. 注意：這一步會影響 prod，先取得開發者同意。把 Cloudflare 上 `api.taigu.tw` 的 DNS 紀錄改指向新的 EC2 的 Elastic IP。
  12. 確認 prod 正常。
  13. 確認 `api.taigu.tw` 已經指向新的 EC2，而且 proxy 是開著的之後，把新的 EC2 的 security group 改成只讓 Cloudflare 的 IP 連到 80 與 443 port。
  14. Merge PR。Merge 之後，workflow 只會對新的 EC2 部署，所以這一步要等前面的步驟都完成。
  15. 停止舊的 EC2。
  16. 確定不需要回到舊環境之後，取得開發者同意，刪除舊的 EC2。
- 實作這份計劃的工程師要用 AWS CLI 時，先請開發者執行 `aws sso login`（原本的 SSO token 已經過期）。
- 新的 EC2 用 Elastic IP，停止再啟動時 IP 不變，Cloudflare 的 DNS 紀錄就不用跟著改。
- Origin 繼續用 Cloudflare 的 origin certificate。
- 部署的 workflow 改在 ARM runner 上 build 之後，image 只有 arm64，所以 merge 之後就不能再部署到舊的 x86 EC2。
- 搬遷之後的 1 到 2 週，開發者在交易時段與 22:30 的 `update_securities` 執行時，用 `free` 與 `vmstat` 看可用的記憶體與 swap 的使用量。Swap 持續被讀寫的話，表示 1 GB 不夠，要回頭重新評估機型，而不是購買 Savings Plan。
- 實作這份計劃的工程師不購買 Savings Plan。
