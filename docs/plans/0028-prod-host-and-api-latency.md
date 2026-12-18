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

讓後端在記憶體足夠的主機上執行、cron job 不再被 OOM killer 結束，並縮短開啟 Taigu 時等待 API 的時間：prod 搬到 AWS 台北區的 `t4g.small`；`update_securities` 解析證券清單時不再一次佔用大量記憶體；使用者開啟 Taigu 時，前端不等交易紀錄同步完就開始抓持股的價格。另外，EC2 改成只接受經過 Cloudflare 的連線，讓 Cloudflare 的防護不會被繞過。

## 範圍

- 在 AWS 台北區（`ap-east-2`）開一台 `t4g.small` 的 EC2，設定 1 GB 的 swap，照 README 架好部署環境，把資料庫從新加坡區的 EC2 搬過來，再把 Cloudflare 上 `api.taigu.tw` 的 DNS 紀錄改指向新的 EC2；確認新的 EC2 正常運作之後，停止並刪除舊的 EC2。
- 新的 EC2 的 security group 只讓 Cloudflare 公布的 IP 範圍連到 80 與 443 port。
- 部署後端的 workflow 改在 GitHub Actions 的 ARM runner 上 build `api-server` 與 scheduler 的 image，並改成對台北區的新 EC2 部署；`aws/` 的 IAM policy、SSM document 的套用步驟與 README 裡的 region、instance ID 一起改。
- `update_securities` 解析證交所的證券清單時，改成邊讀邊解析，不先把整份 HTML 建成 DOM 樹。
- 使用者開啟 Taigu 時，前端照 HOLD-R5 依這個瀏覽器存下的交易紀錄先抓持股的價格，不等交易紀錄同步完。

### 刻意不做的事

- 不改成讓瀏覽器直接連到 EC2（DNS only），見「決策」。
- 不讓 `Main` 的 loading 畫面只等登入確認，這是 roadmap「介面回饋與導覽修正」裡的另一項。
- 不拿掉 `Main` 掛載時在背景重新讀取帳號資料的那一次 request，architecture.md 的「頁面使用 Loader 讀到的帳號資料」已經記下理由：這個 request 跟其他 request 同時送出，不會讓使用者多等。
- 不讓前端在登入確認的回應回來之前就讀取帳號的資料，見「決策」。
- 不做 cron job 失敗時的通知，已經記在 roadmap 的「技術改善」。
- 不關閉 EC2 的 SSH port。

## 決策

### 機型

- 選項：維持 `t2.micro` 只加 swap、`t3.small`、`t3a.small`、`t4g.small`、`t4g.medium`。
- 取捨：
  - 原本的 `t2.micro`（1 vCPU、1 GB、沒有 swap）閒置時只剩約 250 MB 可用。2026 年 12 月 14、16、17 日 22:30 的 `update_securities` 都被 OOM killer 結束，被結束時各佔用約 220 到 240 MB；12 月 18 日交易時段也有一個佔用 124 MB 的 python process 被結束。只加 swap 的話，記憶體不夠時 kernel 會把資料換到 swap，cron job 與 API 都會變慢，而且沒有空間給 PostgreSQL 的 cache。
  - CPU 不是瓶頸：開機 22 天的平均使用率 6.8%，steal time 0.1%。
  - 同樣 2 GB 的 `t3.small`、`t3a.small` 比 `t4g.small` 貴；`t4g.medium`（4 GB）價格是 `t4g.small` 的兩倍，但資料庫只有 147 MB，流量也低。
  - `t4g` 是 ARM 架構，image 要在 ARM 上 build。CI 的 `lint-and-test` 本來就跑在 `ubuntu-24.04-arm`，開發者的 Mac 也是 ARM，所以後端的依賴在 arm64 上都能執行。
- 結論：`t4g.small`（Graviton2，2 vCPU、2 GB），另外設定 1 GB 的 swap，讓 kernel 在記憶體不夠時先把資料換到 swap，而不是由 OOM killer 直接結束 process。

### Region

- 選項：維持新加坡區（`ap-southeast-1`）、搬到台北區（`ap-east-2`）。
- 取捨：
  - 從 `t2.micro`（x86）換到 `t4g`（ARM）本來就要開新的 EC2、搬資料庫，instance ID 也會變，README、`aws/` 的 IAM policy 與部署的 workflow 都要改，所以換 region 只是多改一個值。
  - 從中華電信的網路連到 AWS 台北區，一次網路來回約 7 ms，連到新加坡區約 60 ms。
  - `t4g.small` 的 on-demand 價格：台北區每小時 $0.0194，新加坡區 $0.0212（資料來源：instances.vantage.sh，彙整 AWS 的價格表）。
- 結論：台北區。

### API 是否經過 Cloudflare Proxy

- 選項：
  - 維持 Cloudflare proxy，並把 EC2 的 security group 限制成只收 Cloudflare 的 IP。
  - 改成 DNS only，讓瀏覽器直接連到 EC2，origin 改用 Let's Encrypt 的憑證。
- 取捨：
  - 2026 年 12 月 18 日的實測：從中華電信固網連 `api.taigu.tw`，Cloudflare 回的 `cf-ray` 是 `SJC`（聖荷西），連到 Cloudflare 節點的 TCP 連線就要 133 ms，每個 API request 約 330 到 490 ms，後端處理每個 request 只用 2 到 6 ms。開發者的手機改用行動網路時，Cloudflare 的節點是 `TPE`（台北）。
  - DNS only 可以讓中華電信固網使用者的每個 API request 從約 350 ms 降到約 10 到 20 ms（從連到 AWS 台北區的網路來回時間推估），但 API 就沒有 Cloudflare 的 WAF，Cloudflare 也不再替 API 擋應用層的 DDoS 攻擊；AWS Shield Standard 只自動防護網路層與傳輸層的攻擊。
  - 原本的 EC2 的 443 port 對所有 IP 開放，所以任何人只要知道 EC2 的 IP，就能繞過 Cloudflare 直接連到 reverse-proxy。維持 proxy 時要一起補上這個缺口，Cloudflare 的防護才有效。
- 結論：維持 Cloudflare proxy，security group 只收 Cloudflare 的 IP。實測中被導到美國的是中華電信固網，行動網路連到台北節點，為了一部分使用者的速度，讓所有使用者失去應用層的防護，不划算。中華電信固網使用者的等待時間，改靠減少開啟 Taigu 時依序送出的 request 批次來縮短。

### 開啟 Taigu 時減少依序送出的 Request

- 選項：
  - 前端依這個瀏覽器存下的交易紀錄先抓持股的價格，不等交易紀錄同步完（HOLD-R5）。
  - 後端多一個 endpoint，從資料庫算出持股並回傳持股的價格。
  - 前端在登入確認的回應回來之前，就依 localStorage 記下的帳號讀取帳號的資料。
- 取捨：
  - 開啟儀表板時，request 分成三批依序送出，每一批在中華電信固網上都要約 350 ms，整體約 1.2 到 1.4 秒（5 次實測）：

    ```mermaid
    sequenceDiagram
      participant FE as 前端
      participant API as 後端（經過 Cloudflare）
      FE->>API: 第一批：登入確認（/api/account/me）
      API-->>FE: 帳號資料
      FE->>API: 第二批：交易紀錄、現金股利紀錄、買賣計畫、手續費折讓、自選股、大盤指數、open-session
      API-->>FE: 交易紀錄同步完
      FE->>API: 第三批：持股的價格
      API-->>FE: 價格
    ```

  - 前端在 IndexedDB 存著上次同步的交易紀錄，開啟時就算得出持股，所以第三批可以跟第二批同時送出。同步完的交易紀錄多出剛才沒抓價格的持股時，前端再抓一次，所以剛登入（ACCT-R17 在登出時清掉 IndexedDB 的交易紀錄）與在其他裝置新增了持股時，仍要三批，跟現在一樣：

    ```mermaid
    sequenceDiagram
      participant FE as 前端
      participant IDB as IndexedDB
      participant API as 後端（經過 Cloudflare）
      FE->>API: 第一批：登入確認（/api/account/me）
      API-->>FE: 帳號資料
      FE->>IDB: 讀上次同步存下的交易紀錄
      FE->>API: 第二批：原本的 request，加上依存下的交易紀錄算出的持股的價格
      API-->>FE: 交易紀錄同步完、價格
      opt 同步完的持股多出剛才沒抓價格的股票
        FE->>API: 再抓一次所有持股的價格
      end
    ```

  - 後端判斷持股並回傳價格的話，連剛登入、這個瀏覽器還沒存下任何交易紀錄時，也只要兩批 request。但前端在 Cloudflare Pages build 完就上線，比後端早，後端部署之前新的 endpoint 會回 404，而前端目前收到 404 就會換到 404 頁面（roadmap「介面回饋與導覽修正」），前端得另外寫退回舊做法的程式。不過依這個瀏覽器存下的交易紀錄先抓，已經涵蓋最常見的情況：同一個瀏覽器再次開啟 Taigu，而且持股沒有在其他裝置增加。
  - 在登入確認之前讀取帳號的資料，可能用到 localStorage 裡上一個帳號的 id，把另一個帳號的資料存進這個帳號在 IndexedDB 的資料；要避免就得在登入確認之後比對帳號、丟掉不符的資料，複雜度高，只省一批 request。
- 結論：只做第一個選項，開啟儀表板從三批 request 減為兩批。

### `update_securities` 的記憶體

- 選項：只換大記憶體的主機、改成邊讀邊解析證券清單。
- 取捨：在 dev 實測，證交所上市證券清單的 HTML 約 10 MB，`update_securities` 用 PyQuery 把它整份建成 DOM 樹時，process 的記憶體從 97 MB 漲到 258 MB，最後只留下 1,407 筆證券。只換主機的話，這個 job 每晚仍會短暫佔用約 260 MB，即時行情與 API 可用的記憶體不夠的情況只是變少，沒有消失。
- 結論：改成邊讀邊解析，解析完的資料只留下需要的欄位。

### EC2 的購買方式

- 選項：on-demand、Compute Savings Plan、EC2 Instance Savings Plan（1 年或 3 年，不預付或全額預付）、Spot。
- 取捨：

  <!-- prettier-ignore -->
  | 購買方式（台北區 `t4g.small`） | 期間 | 預付 | 每年約多少 |
  | --- | --- | --- | --- |
  | On-demand | 無 | 無 | $170 |
  | Compute Savings Plan | 1 年 | 不預付 | $134 |
  | EC2 Instance Savings Plan | 1 年 | 不預付 | $107 |
  | EC2 Instance Savings Plan | 1 年 | 全額預付 | $100 |
  | EC2 Instance Savings Plan | 3 年 | 全額預付 | $64 |

  - EC2 Instance Savings Plan 綁定 `t4g` 與台北區。
  - Spot 的中斷率是 10 到 15%，這台 EC2 上有資料庫，被中斷時資料庫也會停止。
  - Savings Plan 不包含 EBS、公用 IPv4 與流量的費用。
- 結論：搬遷之後先用 on-demand 跑 1 到 2 週，確認規格夠用，再由開發者購買 1 年期、全額預付的 EC2 Instance Savings Plan。不選 3 年，因為產品還在早期，機型可能再換。

## 做法要點

- 搬遷是有風險、難以復原的操作，照這個順序做：
  1. 在這個分支上改好 workflow、`aws/`、README 與 `update_securities`。PR merge 之後，workflow 就改成對新的 EC2 部署，所以要等新的 EC2 準備好才能 merge。
  2. 在新的 EC2 上照 README 架好環境。
  3. 在新的 EC2 上用這個分支 build 的 arm64 image 啟動 container。
  4. 確認新的 EC2 的 `/api/health/` 回 200。
  5. 注意：從這一步到第 9 步確認 prod 正常為止，使用者無法使用 Taigu。選一個交易時段外、而且 22:30 的 `update_securities` 與 03:20 到 03:40 的 cron job 都沒有在執行的時間。
  6. 停止舊的 EC2 上的 `api-server` 與 scheduler，讓資料庫不再寫入。
  7. 在舊的 EC2 上用 `pg_dump` 備份資料庫。
  8. 在新的 EC2 上還原備份。
  9. 把 Cloudflare 上 `api.taigu.tw` 的 DNS 紀錄改指向新的 EC2 的 Elastic IP，確認 prod 正常。
  10. Merge PR，之後的部署都對新的 EC2 執行。
  11. 停止舊的 EC2，保留到確定不需要回到舊環境，再刪除。
- 開 EC2、改 Cloudflare 的 DNS、刪除舊的 EC2 都會產生費用或影響 prod，每一步都先取得開發者同意。實作要用 AWS CLI 時，開發者要先執行 `aws sso login`（原本的 SSO token 已經過期）。
- 新的 EC2 用 Elastic IP，停止再啟動時 IP 不變，Cloudflare 的 DNS 紀錄就不用跟著改。
- Origin 繼續用 Cloudflare 的 origin certificate。
- Security group 改成只收 Cloudflare 的 IP 之前，先確認 `api.taigu.tw` 已經指向新的 EC2，而且 proxy 是開著的。
- 部署的 workflow 改在 ARM runner 上 build 之後，image 只有 arm64，所以 merge 之後就不能再部署到舊的 x86 EC2。
- 換成 2 vCPU 之後，`gunicorn.conf.py` 的 worker 數依 `os.cpu_count()` 從 3 個變成 5 個，每個 worker 約佔用 80 MB 記憶體。實作要在新的 EC2 上，確認交易時段與 22:30 的 `update_securities` 執行時，可用的記憶體仍有餘裕。
- `Main` 的 loading 畫面目前會等到持股價格抓完才消失（`LoadStatusSlice` 的 `fetchAccountData` 在交易紀錄讀取完之後 `await` 持股價格）。前端改成依這個瀏覽器存下的交易紀錄先抓持股的價格之後，loading 畫面照 HOLD-R5，等到開啟 Taigu 時的價格抓取全部結束才消失。
- 這個瀏覽器沒有存下任何持股時，前端不送依存下的交易紀錄抓價格的那一次 request。
- 這次的 request 時間是用測試帳號在 https://taigu.tw/ 量的：用瀏覽器的 Performance API 量每個 `/api/` request，在 `api-server` 的 container 裡用 Django 的 `RequestFactory` 直接呼叫 view，量後端處理的時間。實作完成後用同樣的方式量一次開啟儀表板的時間。
- 實作不購買 Savings Plan，由開發者在搬遷 1 到 2 週之後購買（見「EC2 的購買方式」）。
