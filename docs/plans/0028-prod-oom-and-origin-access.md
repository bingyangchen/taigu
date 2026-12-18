---
id: "0028"
title: prod-oom-and-origin-access
status: approved
specs:
  - docs/specs/architecture.md
depends_on: []
---

# 0028 修正 Cron Job 的 OOM，Prod 只接受經過 Cloudflare 的連線

## 目標

讓後端的 cron job 不再被 OOM killer 結束：`update_securities` 解析證券清單時不再一次佔用大量記憶體，prod 的 EC2 也設定了 swap。另外，EC2 改成只接受經過 Cloudflare 的連線，讓 Cloudflare 的防護不會被繞過。

## 範圍

- `update_securities` 解析證交所的證券清單時，改成邊讀邊解析，不先把整份 HTML 建成 DOM 樹。
- Prod 的 EC2 的 security group 只讓 Cloudflare 公布的 IPv4 與 IPv6 範圍連到 80 與 443 port。
- README 的 EC2 初始設定加上兩件事：設定 1 GB 的 swap 並把 `vm.swappiness` 設成 10，以及照上一項設定 security group。

### 刻意不做的事

- 不改成讓瀏覽器直接連到 EC2（DNS only），見「決策」。
- 這次不換機型，也不搬 region，見「決策」。
- 不做 cron job 失敗時的通知、不減少開啟 Taigu 時依序送出的 request 批次，兩件事都記在 roadmap 的「技術改善」。
- 不關閉 EC2 的 SSH port。

## 決策

### 機型與 Region

- 選項：
  1. 維持新加坡區的 `t2.micro`，並加上 swap。
  2. 現在就搬到台北區的 `t4g.micro`。
  3. 現在就搬到台北區的 `t4g.small`。
- 取捨：
  - 2026 年 12 月 14、16、17 日 22:30 的 `update_securities` 都被 OOM killer 結束，被結束時各佔用約 220 到 240 MB；Prod 的 EC2 是只有 1 GB 記憶體的 `t2.micro`，那時還沒設定 swap，閒置時約有 235 到 250 MB 可用。
  - 12 月 18 日 12:53 也有一個佔用 124 MB 的 Python process 被結束，但 Ubuntu 的 `apt-daily`（每天自動下載系統更新的 job）在前一分鐘開始執行，所以這次 OOM 比較可能是 `apt-daily` 造成的短暫尖峰，不是交易時段的流量。
  - `update_securities` 改成邊讀邊解析之後，就不再一次佔用大量記憶體；短暫的尖峰造成記憶體不夠時，kernel 可以先把資料換到 swap。所以 1 GB 記憶體加上 swap 應該就不會再發生 OOM，目前的證據不足以支持換成有 2 GB 記憶體的 `t4g.small`。
  - 開發者已經買了新加坡區 `t2` 的 1 年期 EC2 Instance Savings Plan，2027 年 3 月到期，現在搬到台北區的話，這份 Savings Plan 剩下的期間就用不到。
- 結論：先維持 `t2.micro`，加上 swap。換主機記在 roadmap 的「技術改善」，等 Savings Plan 快到期時，再重新比較當時的機型與價格。

### API 是否經過 Cloudflare Proxy

- 選項：
  1. 維持 Cloudflare proxy，並把 EC2 的 security group 改成只讓 Cloudflare 公布的 IP 範圍連到 80 與 443 port。
  2. 改成 DNS only，讓瀏覽器直接連到 EC2，origin 改用 Let's Encrypt 的憑證。
- 取捨：
  - 2026 年 12 月 18 日的實測：從中華電信固網連 `api.taigu.tw`，Cloudflare 回應的 `cf-ray` header 結尾是 `SJC`（聖荷西），光是建立到 Cloudflare 節點的 TCP 連線就要 133 ms，每個 API request 從送出到收到回應約 330 到 490 ms，後端處理每個 request 只用 2 到 6 ms。開發者的手機改用行動網路時，`cf-ray` header 結尾是 `TPE`（台北）。
  - DNS only 可以讓中華電信固網使用者的每個 API request 從約 330 到 490 ms 降到一兩次網路來回的時間（從中華電信的網路連到 AWS 新加坡區，一次網路來回約 60 ms），但 API 就沒有 Cloudflare 的 WAF，Cloudflare 也不再替 API 擋應用層的 DDoS 攻擊；AWS Shield Standard 只自動防護網路層與傳輸層的攻擊。
  - EC2 的 443 port 目前對所有 IP 開放，所以任何人只要知道 EC2 的 IP，就能繞過 Cloudflare 直接連到 reverse-proxy。維持 proxy 時要一起補上這個缺口，Cloudflare 的防護才有效。
- 結論：維持 Cloudflare proxy，security group 只讓 Cloudflare 公布的 IP 範圍連到 80 與 443 port。中華電信固網只是一部分使用者，為了這些使用者的速度，讓 API 對所有使用者都失去應用層的防護，不划算。

### `update_securities` 的記憶體

- 選項：
  1. 只靠 swap。
  2. 改成邊讀邊解析證券清單。
- 取捨：
  - 在 dev 實測，證交所上市證券清單的 HTML 約 10 MB，`update_securities` 用 PyQuery 把它整份建成 DOM 樹時，process 最多用了約 258 MB 的記憶體，但解析完只用到其中 1,407 筆證券的資料。
  - 只靠 swap 的話，這個 job 每晚仍會短暫佔用約 260 MB 並用到 swap，同一台 EC2 上的 API 與資料庫也會跟著變慢。
  - `update_securities_history` 下載的資料小得多，在 dev 實測它抓上市與上櫃的每日收盤行情時，process 最多只用了約 83 MB 的記憶體。所以 architecture.md 規定的是作業系統、所有 container 與同時執行的 cron job 加起來要放得進實體記憶體，而不是要求每個 cron job 都邊讀邊處理。
- 結論：改成邊讀邊解析，解析完的資料只留下需要的欄位。

## 做法要點

- Prod 的 EC2 已經在 2026 年 12 月 18 日手動設定了 1 GB 的 swap，`vm.swappiness` 也設成 10，並寫進 `/etc/fstab` 與 `/etc/sysctl.d/99-swappiness.conf`，所以實作只要把同樣的步驟寫進 README。
- 這台 EC2 有公開的 IPv6 位址，所以 security group 的 IPv4 與 IPv6 規則都要限制成 Cloudflare 公布的範圍（`https://www.cloudflare.com/ips-v4` 與 `https://www.cloudflare.com/ips-v6`）。
- 改 security group 會影響 prod：規則設錯的話，所有使用者都連不到 API。實作的人照下面的順序修改 security group：
  1. 如果要用 AWS CLI，先請開發者執行 `aws sso login`（原本的 SSO token 已經過期）。
  2. 確認 `api.taigu.tw` 的 DNS 紀錄開著 Cloudflare 的 proxy。
  3. 不經過 Cloudflare，直接連 EC2 的 IPv4 位址，確認 80 與 443 port 現在都連得上。實作的機器如果有全域的 IPv6 位址，也對 EC2 的 IPv6 位址做同樣的確認（開發者的 Mac 目前只有 `fd07:` 開頭的 ULA 位址，連不到 EC2 的 IPv6 位址）。
     - 443 port：`curl --insecure --resolve api.taigu.tw:443:<EC2 的位址> https://api.taigu.tw/api/health/` 要回 `200`。EC2 上的 reverse-proxy 用的是只有 Cloudflare 信任的 origin certificate，不加 `--insecure` 的話，curl 會在驗證憑證時失敗，跟被 security group 擋下分不出來。
     - 80 port：`curl --resolve api.taigu.tw:80:<EC2 的位址> http://api.taigu.tw/` 要回 reverse-proxy 的 `301`。

     如果某個位址或 port 在這一步就連不上，改完 security group 之後它連不上，也證明不了是被 security group 擋下的。
  4. 取得開發者同意。
  5. 把 security group 的 80 與 443 port 改成只讓 Cloudflare 公布的 IP 範圍連入。
  6. 從瀏覽器開啟 https://taigu.tw/，確認 API 正常。
  7. 再執行一次第 3 步的指令，確認每個都在建立 TCP 連線時就逾時。
  8. 用 `aws ec2 describe-security-groups` 確認 80 與 443 port 的 IPv4 與 IPv6 規則都只有 Cloudflare 公布的範圍，沒有 `0.0.0.0/0` 或 `::/0`。第 7 步只確認了實作的機器連得到的位址，這一步確認其餘的規則。
- 實作完成後，在 dev 量 `update_securities` 的 process 從啟動到結束的記憶體峰值，跟改之前的 258 MB 比較。
- `scheduler/jobs.py` 裡除了 `update_securities` 與 `update_securities_history` 之外的 cron job，記憶體都還沒量過。實作的人照下面的方式，判斷每一組可能同時執行的 cron job 是否符合 architecture.md「Prod 的主機」一節的記憶體規定，不符合的 cron job 在這個 PR 一起改成邊讀邊處理：
  - 基準：在 prod 的 EC2 上，所有 container 都在執行、沒有任何 cron job 在執行，而且 `free` 的 swap used 是 0 時，`free` 顯示的可用記憶體（available）。12 月 18 日 17:29 swap 剛設定好時，量到約 221 MB。
  - 在 dev 逐一量每個 cron job 的 process 從啟動到結束的記憶體峰值。每個 cron job 都是另外啟動的 process，所以要量整個 process 的記憶體，包括 Python 與 Django 啟動時就佔用的部分。`fetch_and_store_realtime_quotes` 從開盤執行到 14:00，留在記憶體裡的資料會一直增加，所以要量到它結束為止。
  - 同時執行的 cron job 的記憶體峰值加起來要小於基準，例如交易時段的整點，`fetch_and_store_realtime_quotes` 與 `update_material_facts` 會同時執行。
- 部署之後，在 prod 的 EC2 上確認當晚 22:30 的 `update_securities` 有跑完。
- 從 22:30 到 `update_securities` 結束，用 `vmstat` 看 swap 的 `si` 與 `so` 是不是都是 0。不看 `free` 的 swap used，因為之前換到 swap 的資料會一直算在裡面。
