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
    backup("backup<br/>備份資料庫") --> db
  end
  backup --> b2[("Backblaze B2<br/>資料庫備份")]
  monitor("Cloudflare Worker<br/>檢查有沒有新的備份") --> b2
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

Dev 環境的每個服務都是本機的 container，前端與後端都在 `local.taigu.tw` 這個網域，所以前端的 request 不像 prod 那樣跨網域（cookie 的設定見 [login.md](architecture/login.md) 的「登入 Cookie」）。

## 各主題的技術文件

服務圖以外的技術架構依主題寫在 `architecture/` 底下：

| 文件 | 內容 |
| --- | --- |
| [deployment.md](architecture/deployment.md) | Prod 的主機、前端與後端的部署、不相容的 API 修改、merge 前的檢查、升級 Python 套件與 image、cron job 與回補資料 |
| [backup.md](architecture/backup.md) | 資料庫備份的流程、使用的資源、存放的地方、加密、保留期間與還原，以及沒有新的備份時怎麼通知開發者 |
| [dev-environment.md](architecture/dev-environment.md) | 從其他裝置連到 dev 環境、dev 的 OAuth client、測試帳號登入 |
| [login.md](architecture/login.md) | 登入 cookie、access token 與 CSRF token、確認登入狀態、清除帳號資料、Google 授權、後台的權限檢查 |
| [usage-limits.md](architecture/usage-limits.md) | Rate limit、使用者能存多少資料、回傳大量資料的 endpoint |
| [payments.md](architecture/payments.md) | 方案的額度檢查、綠界付款、付款紀錄、白名單 |
| [logging.md](architecture/logging.md) | 後端記 log 的規則，以及 ERROR log 怎麼通知開發者 |
| [data-model.md](architecture/data-model.md) | 從 Django model 看不出來的欄位意思，以及誰寫入或刪除各個 table 的資料 |
| [frontend-data.md](architecture/frontend-data.md) | 持股與投資績效的計算、日期與金額的處理、證交稅率表、把資料從後端讀進 Redux、IndexedDB 的同步 |
| [frontend-ui.md](architecture/frontend-ui.md) | 頁面的外框與捲動、螢幕鍵盤、視窗與上一頁、換版時頁面要配合的事、圖表、design token 與 CSS 的分層 |
| [frontend-build.md](architecture/frontend-build.md) | 前端的 build、service worker 的安裝與更新、公開頁面的 prerender、頁面的 head |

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
| 版本更新 | 所有頁面 | [app-updates.md](capabilities/app-updates.md) |
| 後台 | `/admin`、`/admin/usage`、`/admin/subscriptions`、`/admin/issue-reports`、`/settings` | [admin.md](capabilities/admin.md) |
| 公開頁面 | `/welcome`、`/privacy-policy`、`/terms-of-service`、其他找不到的網址，以及因為 PUB-R12 而無法顯示的任何頁面 | [public-pages.md](capabilities/public-pages.md) |
