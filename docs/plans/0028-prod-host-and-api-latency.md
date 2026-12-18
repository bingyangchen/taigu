---
id: "0028"
title: prod-host-and-api-latency
status: draft
specs:
  - docs/specs/architecture.md
  - docs/specs/holdings.md
  - docs/specs/market-data.md
depends_on: []
---

# 0028 Prod 主機與 API 延遲

## 目標

讓後端在記憶體足夠的主機上執行，cron job 不再被 OOM killer 結束，並縮短開啟 Taigu 時等待 API 的時間：prod 搬到 AWS 台北區的 `t4g.small`，`update_securities` 解析證券清單時不再一次佔用大量記憶體，EC2 只接受經過 Cloudflare 的連線，前端開啟 Taigu 時也不必等交易紀錄同步完，就開始抓持股的價格。

## 範圍

- 在 AWS 台北區（`ap-east-2`）開一台 `t4g.small` 的 EC2，設定 1 GB 的 swap，照 README 架好部署環境，把資料庫從新加坡區的 EC2 搬過來，再把 Cloudflare 上 `api.taigu.tw` 的 DNS 紀錄改指向新的 EC2；確認新的 EC2 正常運作之後，停用並刪除舊的 EC2。
- 新的 EC2 的 security group 只讓 Cloudflare 公布的 IP 範圍連到 80 與 443 port。
- 部署後端的 workflow 改在 GitHub Actions 的 ARM runner 上 build `api-server` 與 scheduler 的 image，並改成對台北區的新 EC2 部署；`aws/` 的 IAM policy、SSM document 的套用步驟與 README 裡的 region、instance ID 一起改。
- `update_securities` 解析證交所的證券清單時，改成邊讀邊解析，不先把整份 HTML 建成 DOM 樹。
- 前端照 HOLD-R5 在開啟 Taigu 時抓持股的價格。

### 刻意不做的事

- 不改成讓瀏覽器直接連到 EC2（DNS only），見「決策」。
- 不讓 `Main` 的 loading 畫面只等登入確認，這是 roadmap「介面回饋與導覽修正」裡的另一項。
- 不拿掉 `Main` 掛載時在背景重新讀取帳號資料的那一次 request，architecture.md 的「頁面使用 Loader 讀到的帳號資料」已經記下理由：它跟其他 request 同時送出，不會讓使用者多等。
- 不讓前端在登入確認的回應回來之前就讀取帳號的資料，見「決策」。
- 不做 cron job 失敗時的通知，已經記在 roadmap 的「技術改善」。
- 不關閉 EC2 的 SSH port。

## 決策

### 機型

- 選項：維持 `t2.micro` 只加 swap、`t3.small`、`t3a.small`、`t4g.small`、`t4g.medium`。
- 取捨：
  - 原本的 `t2.micro`（1 vCPU、1 GB、沒有 swap）閒置時只剩約 250 MB 可用。2026 年 12 月 14、16、17 日 22:30 的 `update_securities` 都被 OOM killer 結束（約 220～240 MB），12 月 18 日交易時段也有一個 124 MB 的 python process 被結束。只加 swap 的話，記憶體不夠時改成換頁，cron job 與 API 都會變慢，而且沒有空間給 PostgreSQL 的快取。
  - CPU 不是瓶頸：開機 22 天的平均使用率 6.8%，steal time 0.1%。
  - 同樣 2 GB 的 `t3.small`、`t3a.small` 比 `t4g.small` 貴；`t4g.medium`（4 GB）價格是 `t4g.small` 的兩倍，但資料庫只有 147 MB，流量也低。
  - `t4g` 是 ARM 架構，image 要在 ARM 上 build。CI 的 `lint-and-test` 本來就跑在 `ubuntu-24.04-arm`，開發者的 Mac 也是 ARM，所以後端的依賴在 arm64 上都能執行。
- 結論：`t4g.small`（Graviton2，2 vCPU、2 GB），另外設定 1 GB 的 swap，只在記憶體真的不夠時接手，避免 OOM killer 直接結束 process。

### Region

- 選項：維持新加坡區（`ap-southeast-1`）、搬到台北區（`ap-east-2`）。
- 取捨：
  - 從 `t2.micro`（x86）換到 `t4g`（ARM）本來就要開新的 EC2、搬資料庫，instance ID 也會變，README、`aws/` 的 IAM policy 與部署的 workflow 都要改，所以換 region 只是多改一個值。
  - 從中華電信的網路連到 AWS 台北區的網路來回約 7 ms，連到新加坡區約 60 ms。
  - `t4g.small` 的 on-demand 價格：台北區每小時 $0.0194，新加坡區 $0.0212（資料來源：instances.vantage.sh，彙整 AWS 的價格表）。
- 結論：台北區。

### API 是否經過 Cloudflare proxy

- 選項：
  - 維持 Cloudflare proxy，並把 EC2 的 security group 限制成只收 Cloudflare 的 IP。
  - 改成 DNS only，讓瀏覽器直接連到 EC2，origin 改用 Let's Encrypt 的憑證。
- 取捨：
  - 2026 年 12 月 18 日的實測：從中華電信固網連 `api.taigu.tw`，Cloudflare 回的 `cf-ray` 是 `SJC`（聖荷西），連到 Cloudflare 節點的 TCP 連線就要 133 ms，每個 API request 約 330～490 ms，後端處理每個 request 只用 2～6 ms；同一支手機改用行動網路時，Cloudflare 的節點是 `TPE`（台北）。
  - DNS only 可以讓中華電信固網使用者的每次網路來回從約 350 ms 降到約 10～20 ms（從連到 AWS 台北區的網路來回推估），但 API 會失去 Cloudflare 對應用層 DDoS 攻擊的防護與 WAF；AWS Shield Standard 只自動防護網路層與傳輸層的攻擊。
  - 原本的 EC2 的 443 port 對所有 IP 開放，所以繞過 Cloudflare 就能直接連到 reverse-proxy，維持 proxy 時要一起補上這個缺口，Cloudflare 的防護才有效。
- 結論：維持 Cloudflare proxy，security group 只收 Cloudflare 的 IP。只有中華電信固網被導到美國，行動網路會連到台北節點，為了一部分使用者的速度，讓所有使用者失去應用層的防護，不划算。中華電信固網使用者的等待時間，改靠減少開啟 Taigu 時依序送出的 request 批次來縮短。

### 開啟 Taigu 時減少依序送出的 Request

- 選項：
  - 前端依這個瀏覽器存下的交易紀錄先抓持股的價格，不等交易紀錄同步完（HOLD-R5）。
  - 後端多一個 endpoint，從資料庫算出持股並回傳持股的價格。
  - 前端在登入確認的回應回來之前，就依 localStorage 記下的帳號讀取帳號的資料。
- 取捨：
  - 開啟儀表板時，request 分成三批依序送出：登入確認的 `/api/account/me`；交易紀錄、現金股利紀錄、買賣計畫、手續費折讓、自選股、大盤指數與 `open-session`；交易紀錄同步完之後的持股價格。每一批在中華電信固網上都要約 350 ms，整體約 1.2～1.4 秒（5 次實測）。
  - 前端在 IndexedDB 存著上次同步的交易紀錄，開啟時就算得出持股，所以第三批可以跟第二批同時送出。同步多出前端還沒抓價格的持股時再抓一次，只在其他裝置新增了新股票的紀錄時才會發生。
  - 後端判斷持股並回傳價格的話，連剛登入、這個瀏覽器還沒存下任何交易紀錄時，也只要兩批 request。但前端在 Cloudflare Pages build 完就上線，比後端早，後端部署之前新的 endpoint 會回 404，而前端目前收到 404 就會換到 404 頁面（roadmap「介面回饋與導覽修正」），前端得另外寫退回舊做法的程式。依這個瀏覽器存下的交易紀錄先抓，已經涵蓋最常見的情況：同一個瀏覽器再次開啟 Taigu，而且持股沒有在其他裝置增加。剛登入時（ACCT-R17 在登出時清掉 IndexedDB 的交易紀錄）與其他裝置新增了新股票時，仍是三批，跟現在一樣。
  - 在登入確認之前讀取帳號的資料，可能用到 localStorage 裡上一個帳號的 id，把另一個帳號的資料存進這個帳號在 IndexedDB 的資料；要避免就得在登入確認之後比對帳號、丟掉不符的資料，複雜度高，只省一批 request。
- 結論：只做第一個選項，開啟儀表板從三批 request 減為兩批。

### `update_securities` 的記憶體

- 選項：只換大記憶體的主機、改成邊讀邊解析證券清單。
- 取捨：在 dev 實測，證交所上市證券清單的 HTML 約 10 MB，`update_securities` 用 PyQuery 把它整份建成 DOM 樹時，process 的記憶體從 97 MB 漲到 258 MB，最後只留下 1,407 筆證券。只換主機的話，這個 job 每晚仍會短暫佔用約 260 MB，跟交易時段的即時行情、API 搶記憶體的情況只是變少，沒有消失。
- 結論：改成邊讀邊解析，解析完的資料只留下需要的欄位。

### EC2 的購買方式

- 選項：on-demand、Compute Savings Plan、EC2 Instance Savings Plan（1 年或 3 年，不預付或全額預付）、Spot。
- 取捨（台北區 `t4g.small`，每年）：on-demand 約 $170；Compute Savings Plan 1 年不預付約 $134；EC2 Instance Savings Plan 1 年不預付約 $107、全額預付約 $100，3 年全額預付約 $64／年。EC2 Instance Savings Plan 綁定 `t4g` 與台北區。Spot 的中斷率是 10～15%，但這台 EC2 上有資料庫。Savings Plan 不包含 EBS、公用 IPv4 與流量的費用。
- 結論：搬遷之後先用 on-demand 跑 1～2 週，確認規格夠用，再由使用者購買 1 年期、全額預付的 EC2 Instance Savings Plan。不選 3 年，因為產品還在早期，機型可能再換。

## 做法要點

- 搬遷是有風險、難以復原的操作，照這個順序做：
  1. 實作在這個分支上改好 workflow、`aws/`、README 與 `update_securities`，但 PR merge 之前，部署的 workflow 仍對舊的 EC2 部署，所以 workflow 改成對新的 EC2 部署的那一段，要等新的 EC2 準備好才能 merge。
  2. 在新的 EC2 上照 README 架好環境，用這個分支 build 的 arm64 image 啟動，確認 `/api/health/` 回 200。
  3. 選交易時段外、而且 22:30 的 `update_securities` 與 03:20～03:40 的 cron job 都沒有在執行的時間停止舊的 EC2 上的 `api-server` 與 scheduler，讓資料庫不再寫入，再用 `pg_dump` 備份、在新的 EC2 上還原。這段期間使用者無法使用 Taigu。
  4. 把 Cloudflare 上 `api.taigu.tw` 的 DNS 紀錄改指向新的 EC2 的 Elastic IP，確認 prod 正常之後再 merge PR，之後的部署都對新的 EC2 執行。
  5. 舊的 EC2 先停止、保留到確定不需要回到舊環境，再刪除。
- 開 EC2、改 Cloudflare 的 DNS、刪除舊的 EC2 都會產生費用或影響 prod，每一步都先取得使用者同意。實作要用 AWS CLI 時，使用者要先執行 `aws sso login`（原本的 SSO token 已經過期）。
- 新的 EC2 用 Elastic IP，停止再啟動時 IP 不變，Cloudflare 的 DNS 紀錄就不用跟著改。
- Origin 繼續用 Cloudflare 的 origin certificate；security group 改成只收 Cloudflare 的 IP 之前，先確認 `api.taigu.tw` 已經指向新的 EC2，而且 proxy 是開著的。
- 部署的 workflow 改在 ARM runner 上 build 之後，image 只有 arm64，所以 merge 之後就不能再部署到舊的 x86 EC2。
- 換成 2 vCPU 之後，`gunicorn.conf.py` 的 worker 數依 `os.cpu_count()` 從 3 個變成 5 個，每個約 80 MB。實作要在新的 EC2 上，確認交易時段與 22:30 的 `update_securities` 執行時，可用的記憶體仍有餘裕。
- 開啟 Taigu 時，`Main` 的 loading 畫面目前會等到持股價格抓完才消失（`LoadStatusSlice` 的 `fetchAccountData` 在交易紀錄讀取完之後 `await` 持股價格）。改了之後，loading 畫面仍要等到涵蓋同步後所有持股的那一次抓取結束：同步後持股沒有多出剛才沒抓價格的股票時，等第一次；有的話，等 HOLD-R5 多抓的那一次。這樣儀表板不會先顯示「--」或少算一檔的市值，再換成正確的數字。這個瀏覽器沒有存下任何持股時，前端不送第一次抓取。
- 這次的 request 時間是用測試帳號在 https://taigu.tw/ 量的：瀏覽器的 Performance API 量每個 `/api/` request，`api-server` 的 container 裡用 Django 的 `RequestFactory` 直接呼叫 view 量後端處理的時間。實作完成後用同樣的方式量一次開啟儀表板的時間。
- EC2 的購買方式由使用者在搬遷 1～2 週之後自己購買，實作不購買。
