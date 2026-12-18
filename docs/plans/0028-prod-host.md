---
id: "0028"
title: prod-host
status: draft
specs:
  - docs/specs/architecture.md
depends_on: []
---

# 0028 Prod 換到台北區的 `t4g.micro`

## 目標

把 prod 從新加坡區的 `t2.micro` 搬到 AWS 台北區、比較便宜的 `t4g.micro`，記憶體一樣是 1 GB，並設定 swap，讓後端的 cron job 不會因為短暫的記憶體尖峰被 OOM killer 結束。

## 範圍

- 在 AWS 台北區（`ap-east-2`）開一台 `t4g.micro` 的 EC2，設定 1 GB 的 swap，照 README 架好部署環境，把資料庫從新加坡區的 EC2 搬過來，再把 Cloudflare 上 `api.taigu.tw` 的 DNS 紀錄改指向新的 EC2；確認新的 EC2 正常運作之後，停止並刪除舊的 EC2。
- 新的 EC2 的 security group 跟舊的 EC2 一樣，只讓 Cloudflare 公布的 IP 範圍連到 80 與 443 port（見 architecture.md 的「只接受經過 Cloudflare 的連線」）。
- `scripts/build.sh` build prod 的 `api-server` 與 scheduler 的 image 時，platform 從 `linux/amd64` 改成 `linux/arm64`。
- 部署後端的 workflow 改在 GitHub Actions 的 ARM runner 上 build `api-server` 與 scheduler 的 image，並改成對台北區的新 EC2 部署。`aws/` 的 IAM policy，以及 README 裡套用 SSM document 的步驟與其他指令裡的 region、instance ID，也一起改成台北區的新 EC2。
- `gunicorn.conf.py` 的 worker 數固定為 3 個，不再依 `os.cpu_count()` 計算。

## 決策

### 機型

- 選項：維持 `t2.micro`、`t4g.micro`、`t4g.small`。
- 取捨：
  - 原本的 `t2.micro`（1 vCPU、1 GB）在 2026 年 12 月 18 日之前沒有設定 swap，閒置時約有 235 到 250 MB 可用。2026 年 12 月 14、16、17 日 22:30 的 `update_securities` 都被 OOM killer 結束，被結束時各佔用約 220 到 240 MB。12 月 18 日 12:53 也有一個佔用 124 MB 的 python process 被結束，但 Ubuntu 的 `apt-daily`（每天自動下載系統更新的 job）在前一分鐘開始執行，所以這次比較可能是 `apt-daily` 造成的短暫尖峰，不是交易時段的流量。
  - `update_securities` 改成邊讀邊解析證券清單之後（這份 plan 實作之前的另一個 PR），就不再一次佔用大量記憶體；`apt-daily` 這類短暫的尖峰造成記憶體不夠時，kernel 可以先把資料換到 swap。所以 1 GB 記憶體加上 swap 應該就不會再發生 OOM，目前的證據不足以支持需要 2 GB 的 `t4g.small`。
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

### 搬遷時機與 EC2 的購買方式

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
  - 開發者已經買了新加坡區 `t2` 的 1 年期 EC2 Instance Savings Plan，2027 年 3 月到期。這個 Savings Plan 綁定 `t2` 與新加坡區，搬走之後就用不到。
- 結論：等 `t2` 的 Savings Plan 快到期時才搬遷。搬遷之後先用 on-demand 跑 1 到 2 週，確認 1 GB 記憶體加上 swap 夠用，再由開發者購買 1 年期、全額預付的 EC2 Instance Savings Plan。不選 3 年，因為產品還在早期，機型可能再換。

## 做法要點

- 搬遷是有風險、難以復原的操作，照這個順序做：
  1. 確認 `update_securities` 已經在 `main` 上改成邊讀邊解析證券清單，舊的 EC2 的 security group 也已經只收 Cloudflare 的 IP。
  2. 在這個分支上改好 workflow、`scripts/build.sh`、`aws/`、README 與 `gunicorn.conf.py`。
  3. 注意：這一步會產生費用，先取得開發者同意。在台北區開一台 `t4g.micro` 的 EC2，並綁定 Elastic IP。
  4. 在新的 EC2 上設定 1 GB 的 swap。
  5. 在新的 EC2 上照 README 架好環境。
  6. 在新的 EC2 上用這個分支 build 的 arm64 image 啟動 container。
  7. 確認新的 EC2 的 `/api/health/` 回 200。
  8. 選一個交易時段外、而且 22:30 的 `update_securities` 與 03:20 到 03:40 的 cron job 都沒有在執行的時間，做第 9 到 13 步。
  9. 注意：從這一步到第 13 步確認 prod 正常為止，使用者無法使用 Taigu。停止舊的 EC2 上的 `api-server` 與 scheduler，讓資料庫不再寫入。
  10. 在舊的 EC2 上用 `pg_dump` 備份資料庫。
  11. 在新的 EC2 上還原備份。
  12. 注意：這一步會影響 prod，先取得開發者同意。把 Cloudflare 上 `api.taigu.tw` 的 DNS 紀錄改指向新的 EC2 的 Elastic IP。
  13. 確認 prod 正常。
  14. 確認 `api.taigu.tw` 已經指向新的 EC2，而且 proxy 是開著的之後，把新的 EC2 的 security group 改成只讓 Cloudflare 的 IP 連到 80 與 443 port。
  15. Merge PR。Merge 之後，workflow 只會對新的 EC2 部署，所以這一步要等前面的步驟都完成。
  16. 停止舊的 EC2。
  17. 確定不需要回到舊環境之後，取得開發者同意，刪除舊的 EC2。
- 實作這份計劃的工程師要用 AWS CLI 時，先請開發者執行 `aws sso login`（原本的 SSO token 已經過期）。
- 新的 EC2 用 Elastic IP，停止再啟動時 IP 不變，Cloudflare 的 DNS 紀錄就不用跟著改。
- Origin 繼續用 Cloudflare 的 origin certificate。
- 部署的 workflow 改在 ARM runner 上 build 之後，image 只有 arm64，所以 merge 之後就不能再部署到舊的 x86 EC2。
- 搬遷之後的 1 到 2 週，開發者在交易時段與 22:30 的 `update_securities` 執行時，用 `free` 與 `vmstat` 看可用的記憶體與 swap 的使用量。Swap 持續被讀寫的話，表示 1 GB 不夠，要回頭重新評估機型，而不是購買 Savings Plan。
- 實作這份計劃的工程師不購買 Savings Plan。
