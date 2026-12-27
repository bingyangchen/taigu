# 登入

## 登入 Cookie

後端把 JWT 放在 HTTP-only cookie，前端的 JavaScript 讀不到；會修改資料的 request，前端從 CSRF cookie 讀出 CSRF token，放進 header。

Prod 的前端在 `taigu.tw`、後端在 `api.taigu.tw`，dev 環境的兩者都在 `local.taigu.tw`，所以 prod 的 CSRF cookie 設在 `.taigu.tw`，前端才讀得到，放 JWT 的 cookie 則只屬於後端的網域。

## 跨分頁更新 Access Token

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

## CSRF 失敗與重試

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

## 更換綁定的 Google 帳號時替換 Refresh Token Family

更換綁定的 Google 帳號時，後端在同一個資料庫 transaction 內更新帳號資料、撤銷目前 refresh token 的舊 family，並建立新的 family。其他瀏覽器的 family 不變，access token 的驗證方式也不變。

> 設計理由：後端在更換綁定的 Google 帳號時建立新的 family，所以舊 family 的 refresh token 之後再被使用時，後端只撤銷已作廢的舊 family，不會連帶撤銷新 family 的 refresh token。完整討論見 [0005](../../plans/archive/0005-login-account-fixes.md)。

## 開啟要登入才能使用的頁面時確認登入狀態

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

### 換頁時不重新確認登入狀態

使用者在要登入才能使用的頁面之間切換時，前端不會重新執行 layout route 的 loader。

> 設計理由：使用者已經在要登入才能使用的頁面裡時，頁面送出的 request 收到 401，前端就會依 ACCT-R5 處理登入失效，所以換頁時再執行 loader 只會讓每次換頁多等一次 request。

### 頁面使用 Loader 讀到的帳號資料

前台（`Main`）或後台掛載時，store 裡已經有帳號資料的話，前端直接使用這份資料，例如前台用它讀取交易紀錄，後台用它判斷使用者是不是 superuser。接著前端在背景重新讀取一次帳號資料，不過在後台，只有使用者是 superuser 時才重新讀取。

> 設計理由：前端沒有在 loader 剛讀過帳號資料時讓頁面跳過重新讀取，因為前端得另外記錄帳號資料是不是剛由 loader 讀到的，而背景多讀的這一次不會讓使用者多等。

### 換到歡迎頁時不重新載入整頁

前端在 loader 確認未登入時，用 React Router 換到歡迎頁，不重新載入整頁。不過前端在頁面畫出來之後才確認登入已失效時（ACCT-R5），會重新載入整頁，換到歡迎頁。

> 設計理由：前端在 loader 確認未登入時不必重新載入整頁，因為這時頁面還沒讀取任何帳號資料，而且前端清除帳號資料時，Redux store 也會回到初始狀態。

## 跨分頁清除帳號資料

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

## Service Worker 與帳號資料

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

> 設計理由：前端送出 request 之前，不確認控制頁面的 service worker 是不是會 cache API 回應的舊版。新版前端在舊版 service worker 底下執行的情況，只會發生在使用者從 `frontend/src/publicPages.ts` 列的公開頁面開啟 Taigu 時，因為其他網址都由舊版 service worker 用它 precache 的舊版前端回應；而且只持續到這次開啟頁面時新版 service worker 安裝完成為止，因為新版 service worker 安裝完就立刻啟用，並接管已經開著的頁面。要在這段時間內，使用者剛好登出、換另一個帳號登入，後端又回應得慢，舊版 service worker 才可能拿前一個帳號的回應來回覆；為了這種情況，前端得一直留著只為舊版 service worker 存在的程式。完整討論見 [0026](../../plans/archive/0026-remove-api-cache.md)。

## 分頁儲存與跨分頁協調

前端將返回網址存在 sessionStorage，保留 path、query string 與最初記住網址的時間。[瀏覽器文件](https://developer.mozilla.org/en-US/docs/Web/API/Window/sessionStorage) 說明頁面還原可能保留 sessionStorage，有 opener 的新分頁也可能取得一份副本。因此前端接受瀏覽器還原或複製分頁時帶回的紀錄，仍依 ACCT-R3 的原期限判定；一般另開分頁不共用紀錄。在 Chromium 156 實測，一般新分頁不共用返回紀錄，有 opener 的新分頁則取得相同的網址與原始時間。

同一個瀏覽器的 Taigu 分頁共用 Web Locks API 的鎖，讓各個分頁依序更新 access token、登入、登出、更換綁定的 Google 帳號與清除帳號資料。瀏覽器沒有提供 Web Locks API 時，前端不執行這些操作，因為好幾個分頁同時更新 access token 會觸發 ACCT-R6。

## Google 授權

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

> 設計理由：`state` 與 code verifier 存在後端簽章的 cookie，而不是 Django session 或前端的 sessionStorage。不用 Django session，是因為後端用 JWT cookie 維持登入，沒有用 Django session，存進 Django session 的話，每次開始授權都要在資料庫寫一筆 session，還要另外清掉過期的 session；存在前端的 sessionStorage、由前端比對 `state` 的話，後端仍然會拿任何送來的 `code` 去換 token，而且 code verifier 會變成 JavaScript 讀得到的值。放在 SameSite 為 `Strict` 的 cookie 可行，是因為在桌面 Chrome（版本沒有記錄）與 Playwright 1.64 的 Chromium 實測時，頁面從 Google 被帶回之後，前端送給後端的 request 仍帶著這個 cookie，而 prod 的前端與後端分別在 `taigu.tw` 與 `api.taigu.tw`，屬於同一個 site，所以 SameSite 的規則跟 dev 環境一樣。完整討論見 [0001](../../plans/archive/0001-oauth-state-check.md)。

授權沒有完成時，後端把 ACCT-R13 的錯誤提示放在回應的 `message`，前端把 `message` 顯示成錯誤提示。回應的 status code 依原因而不同：

- 沒通過 `state` 的檢查、Google 不接受授權結果，或無法確認 ID token 真的來自 Google 時，後端回 400。
- 連不上 Google 或 Google 回 5xx 時，後端回 502。
- Google 的 token endpoint 回 `invalid_grant` 以外的錯誤（例如 client secret 錯誤時的 `invalid_client`）時，後端不處理這些錯誤，request 會得到 500，因為這些錯誤代表後端的設定有問題，不是這次授權的問題。

上面這些授權失敗都不能回 401 或 403，因為前端收到 401 時會先更新 access token，403 則保留給 CSRF 檢查失敗，由 ACCT-R16 處理。

Google 帶回的 `error` 只由前端處理，不會送到後端。使用者在 Google 的畫面取消授權時，Google 帶回 Taigu 的網址有 `error=access_denied` 與 `state`，沒有 `code`（用真實的 Google 帳號實測）；依 [Google 的文件](https://developers.google.com/identity/protocols/oauth2/web-server)，`redirect_uri_mismatch`、`admin_policy_enforced` 這類錯誤顯示在 Google 自己的錯誤頁，不會帶回 Taigu。

## 後台的權限檢查

後端把後台的 endpoint 都放在 `/api/admin/` 底下，由 `api-server/main/admin_console/` 這個 app 處理，每支 endpoint 都用同一個權限檢查：先確認登入狀態，沒有登入時跟其他需要登入的 endpoint 一樣回 401（見 ACCT-R4），前端照常更新 access token 再重送；已經登入但不是 superuser 時回 404。會修改資料的 endpoint 先確認是不是 superuser，再檢查 CSRF token，所以不是 superuser 的 request 沒帶 CSRF token 時也回 404，不會因為 CSRF 檢查失敗而回 403。

使用者是不是 superuser，記在 `User` 從 Django 的 `AbstractUser` 繼承的 `is_superuser` 欄位，由開發者照 ADMIN-R2 設定。`me` 的回應帶有 `is_superuser`，前端用它決定要不要顯示後台的入口與頁面。
