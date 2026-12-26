---
prefix: PUB
---

# 公開頁面

公開頁面是不用登入就能看、也開放搜尋引擎收錄的三個頁面：歡迎頁 `/welcome` 向還沒使用 Taigu 的訪客介紹功能與方案，隱私權政策 `/privacy-policy` 與服務條款 `/terms-of-service`（本文件合稱法律頁面）寫出 Taigu 的法律條文。本文件也規定網址不存在時顯示的 404 頁面、頁面因為前端的程式出錯而無法顯示時的畫面，以及 Taigu 的每個網址在搜尋引擎與社群平台上怎麼呈現。哪些頁面需要登入，以及未登入的訪客開啟要登入才能使用的頁面時會被導去哪裡，見 ACCT-R3。

## 需求

### PUB-R1 歡迎頁的登入與安裝按鈕

歡迎頁不需要登入（見 ACCT-R3）。頁首的「登入」、主標題下與頁面最後的「開始免費使用」，以及 Standard 與 Free 兩張方案卡片上的按鈕，都帶訪客到登入頁，登入與第一次登入時建立帳號的規則見 ACCT-R1 與 ACCT-R2。不過能直接安裝 Taigu 時（安裝的方式見 INSTALL-R1），主標題下與頁面最後的按鈕換成「安裝 Taigu」。

能直接安裝或照步驟安裝 Taigu 時，頁首在「登入」旁邊另外顯示「安裝」，點下去的動作見 INSTALL-R1。

- PUB-R1.2 能直接安裝時頁首同時有登入與安裝
  - 前提：訪客沒有登入，在 Android Chrome 的分頁裡開啟歡迎頁，Taigu 還沒安裝在這支手機上。
  - 動作：查看頁首與主標題下的按鈕，再點頁首的「登入」。
  - 結果：頁首有「安裝」與「登入」，主標題下的按鈕是「安裝 Taigu」；點「登入」之後，網址換成 `/login`，畫面顯示登入頁。
- PUB-R1.3 在 iPhone 的 Safari 開啟歡迎頁
  - 前提：訪客沒有登入，在 iPhone 的 Safari 開啟歡迎頁。
  - 動作：查看頁首與主標題下的按鈕，再點頁首的「安裝」。
  - 結果：頁首有「安裝」與「登入」，主標題下的按鈕是「開始免費使用」；點「安裝」之後，畫面顯示加入主畫面的步驟說明。

### PUB-R2 歡迎頁的方案介紹

歡迎頁的方案區塊寫出 Standard 方案的價格（每月 NT$65、每年 NT$700）、Free 方案的價格（NT$0）、Free 方案的四種額度（交易紀錄與現金股利合計 20 筆、買賣計畫 10 筆、持股 10 檔、自選股 10 檔）與兩種方案的行情更新頻率（Standard 約每 30 秒、Free 約每 10 分鐘），這些數字跟 BILL-R3 到 BILL-R7、BILL-R12 與 MKT-R11 一致。

- PUB-R2.1 查看方案區塊
  - 前提：訪客開啟歡迎頁。
  - 動作：捲到方案區塊。
  - 結果：Standard 方案卡片寫著「NT$65」「/月」與「或 NT$700 / 年」，並列出「行情約每 30 秒更新」；Free 方案卡片寫著「NT$0」，並列出「交易紀錄 + 現金股利：20 筆」「買賣計畫：10 筆」「持股：10 檔」「關注：10 檔」「行情約每 10 分鐘更新」。

### PUB-R3 法律頁面的連結

歡迎頁的頁尾、登入頁與設定頁的「關於」區塊都有隱私權政策與服務條款的連結。在瀏覽器裡，這兩個連結開啟新的瀏覽器分頁；在 PWA 裡，這兩個連結在同一個畫面開啟，法律頁面顯示返回按鈕，點返回按鈕回到開啟法律頁面之前的頁面。

> 設計理由：在新分頁還是同一個畫面開啟，依 Taigu 是不是以 PWA 開啟決定，不依版面決定，因為 PWA 開新分頁時，畫面會離開 Taigu 換到 Safari 或系統的瀏覽器，平板上的 PWA 也一樣；瀏覽器開新分頁時，使用者關掉分頁就回到原本的頁面。完整討論見 [0012](../../plans/archive/0012-width-based-layout.md)。

- PUB-R3.1 在瀏覽器裡點「隱私權政策」
  - 前提：訪客用瀏覽器開啟歡迎頁。
  - 動作：點頁尾的「隱私權政策」。
  - 結果：瀏覽器開啟一個新的瀏覽器分頁顯示 `/privacy-policy`，原本的瀏覽器分頁仍停在歡迎頁。
- PUB-R3.2 在 PWA 裡點「服務條款」
  - 前提：訪客在安裝好的 Taigu PWA 開啟歡迎頁。
  - 動作：點頁尾的「服務條款」，再點服務條款的返回按鈕。
  - 結果：同一個畫面換成 `/terms-of-service`，畫面顯示服務條款，沒有開啟瀏覽器；點返回按鈕後畫面回到歡迎頁。
- PUB-R3.3 在 PWA 裡從設定頁開啟隱私權政策
  - 前提：使用者已登入，在安裝好的 Taigu PWA 開啟設定頁 `/settings`。
  - 動作：點「關於」區塊的「隱私權政策」，再點隱私權政策的返回按鈕。
  - 結果：同一個畫面換成 `/privacy-policy`，沒有開啟瀏覽器；點返回按鈕後畫面回到設定頁。

### PUB-R11 歡迎頁頁尾的社群連結

歡迎頁的頁尾有 Taigu 的 Instagram（`https://www.instagram.com/taigu.tw/`）與 Facebook 粉絲專頁（`https://www.facebook.com/profile.php?id=61596233455195`）的連結，不論在桌面瀏覽器還是行動裝置上，都開啟新的瀏覽器分頁。

- PUB-R11.1 點頁尾的 Instagram 連結
  - 前提：訪客在行動裝置上開啟歡迎頁。
  - 動作：點頁尾的 Instagram 圖示。
  - 結果：瀏覽器開啟一個新的瀏覽器分頁顯示 `https://www.instagram.com/taigu.tw/`，原本的瀏覽器分頁仍停在歡迎頁。

> 設計理由：頁尾不放 GitHub repo 與 issue tracker 的連結，因為 Taigu 的程式碼隨時可能改成不公開，屆時訪客點過去也無法使用。

### PUB-R4 法律頁面

隱私權政策與服務條款不需要登入（見 ACCT-R3），頁面顯示標題與全部的條文。

- PUB-R4.1 未登入時開啟隱私權政策
  - 前提：訪客沒有登入。
  - 動作：開啟 `/privacy-policy`。
  - 結果：網址維持 `/privacy-policy`，畫面顯示標題「隱私權政策」，下方是第一節「適用範圍」的條文。

### PUB-R5 404 頁面

網址的路徑不符合 Taigu 任何頁面的網址格式時（例如 `/abc`、`/records/abc`），不論有沒有登入，畫面都在原本的網址顯示 404 頁面，頁面上只有「404」標籤、標題「找不到頁面」、說明「這個網址可能已失效或不存在。請返回首頁，重新查看投資總覽與台股紀錄。」與連到首頁 `/` 的「返回首頁」按鈕。

- PUB-R5.1 未登入時開啟不存在的網址
  - 前提：訪客沒有登入。
  - 動作：開啟 `/abc`。
  - 結果：網址維持 `/abc`，畫面顯示「404」標籤、標題「找不到頁面」、說明「這個網址可能已失效或不存在。請返回首頁，重新查看投資總覽與台股紀錄。」與「返回首頁」按鈕，沒有側邊欄，也沒有底部的導覽列。
- PUB-R5.2 在既有頁面底下不存在的網址點「返回首頁」
  - 前提：使用者已經登入，開啟 `/records/abc` 後，畫面顯示 404 頁面，網址維持 `/records/abc`。
  - 動作：點「返回首頁」。
  - 結果：網址換成 `/`，畫面顯示儀表板。

### PUB-R12 頁面無法顯示時的畫面

前端的程式可能在顯示頁面時出錯，讓頁面無法顯示。這時網址不變，畫面改為顯示以下內容：

- 標題「頁面無法顯示」。
- 說明「Taigu 發生錯誤，已儲存的資料不受影響。如果重新整理後還是無法顯示，請寄信到 taigu.tw@gmail.com。」，點這個信箱可以寄信。
- 「重新整理」按鈕：前端重新載入目前的網址，包括 `?` 後面的參數。
- 「返回首頁」按鈕：前端重新載入整個 Taigu，並開啟首頁 `/`。網址已經是 `/` 時，不顯示這個按鈕。

這些內容出現在哪裡，依出錯的地方決定：

- 前台的頁面、設定頁與 `/settings/` 底下的頁面出錯時，前端只換掉出錯的頁面：
  - 共用的部分都留著，也就是前台的側邊欄、底部導覽列與頁首，以及設定頁與 `/settings/` 底下的頁面共用的頁首。
  - 設定頁與 `/settings/` 底下的頁面共用的頁首，仍然顯示出錯頁面的名稱，例如「資料控制」。
  - 頁面自己的頁首跟著頁面一起換掉，例如個股詳情頁、編輯頁與問題回報頁的頁首。
- 其他地方出錯時，前端換掉整個畫面，例如登入頁、公開頁面、後台的頁面或側邊欄出錯時。

以上兩種情況都一樣：使用者換到其他頁面之後，只要新的頁面與共用的部分都沒有出錯，前端就照常顯示新的頁面。

- PUB-R12.1 歷史紀錄頁出錯後換到市場頁
  - 前提：使用者已登入，歷史紀錄頁一顯示就會出錯，市場頁不會。
  - 動作：從儀表板換到歷史紀錄頁 `/records`，再點導覽的「市場」。
  - 結果：換到 `/records` 之後，畫面顯示標題「頁面無法顯示」，以及「重新整理」與「返回首頁」按鈕，側邊欄或底部導覽列還在；點「市場」之後，網址換成 `/market`，畫面顯示市場頁。
- PUB-R12.2 資料控制頁出錯後回到設定頁
  - 前提：使用者已登入，資料控制頁一顯示就會出錯，設定頁不會。
  - 動作：開啟 `/settings/data-controls`，再點頁首的返回按鈕。
  - 結果：開啟 `/settings/data-controls` 之後，畫面顯示標題「頁面無法顯示」，共用的頁首還在，上面寫著「資料控制」；點返回按鈕之後，網址換成 `/settings`，畫面顯示設定頁。
- PUB-R12.3 登入頁出錯後回到歡迎頁
  - 前提：訪客沒有登入，登入頁一顯示就會出錯，歡迎頁不會。
  - 動作：從歡迎頁換到登入頁 `/login`，再按瀏覽器的上一頁。
  - 結果：換到 `/login` 之後，整個畫面只有標題「頁面無法顯示」、說明，以及「重新整理」與「返回首頁」按鈕；按上一頁之後，網址換成 `/welcome`，畫面顯示歡迎頁。
- PUB-R12.4 重新載入帶有參數的網址
  - 前提：使用者已登入，開啟 `/records?sid=2330` 時歷史紀錄頁出錯，畫面顯示標題「頁面無法顯示」。
  - 動作：點「重新整理」。
  - 結果：前端重新載入 `/records?sid=2330`。
- PUB-R12.5 儀表板出錯
  - 前提：使用者已登入，儀表板一顯示就會出錯。
  - 動作：開啟首頁 `/`。
  - 結果：畫面顯示標題「頁面無法顯示」與「重新整理」按鈕，沒有「返回首頁」按鈕。
- PUB-R12.6 歷史紀錄頁出錯後返回首頁
  - 前提：使用者已登入，歷史紀錄頁出錯，畫面顯示標題「頁面無法顯示」。
  - 動作：點「返回首頁」。
  - 結果：前端重新載入整個 Taigu，並開啟 `/`。

> 設計理由：後台的頁面出錯時，前端不保留後台的導覽，因為後台只有 superuser 使用，不值得為了保留導覽多改程式。後台的各頁寫在 `Admin.tsx` 自己的 `<Routes>` 裡，React Router 的 `errorElement` 對這些 route 無效。如果要保留導覽，就得把這些 route 搬到 `router.tsx`，或另外寫一套處理錯誤的程式。

### PUB-R6 頁面標題與搜尋引擎收錄

每個頁面載入後，瀏覽器分頁上的頁面標題、是否開放搜尋引擎收錄與 canonical 網址依下表決定，開放收錄的頁面另外宣告頁面說明（meta description），不開放收錄的頁面則要求搜尋引擎不要收錄（`noindex`），也不宣告頁面說明，使用者在 Taigu 裡換到其他頁面時，這些設定跟著換成新頁面的版本。

| 頁面 | 頁面標題 | 搜尋引擎收錄 | Canonical 網址 |
| --- | --- | --- | --- |
| 歡迎頁 | 以「Taigu \| 台股記帳」開頭的歡迎頁標題 | 開放收錄 | `https://taigu.tw/welcome` |
| 隱私權政策 | 隱私權政策 \| Taigu | 開放收錄 | `https://taigu.tw/privacy-policy` |
| 服務條款 | 服務條款 \| Taigu | 開放收錄 | `https://taigu.tw/terms-of-service` |
| 登入頁 | 登入 \| Taigu | 不開放收錄 | 無 |
| 設定頁與 `/settings/` 底下的頁面 | 這些頁面共用一個以「 \| Taigu」結尾的設定頁標題 | 不開放收錄 | 無 |
| 後台的頁面 | 後台 \| Taigu | 不開放收錄 | 無 |
| 其他要登入才能使用的頁面，例如儀表板 `/` 與歷史紀錄頁 `/records` | Taigu \| 台股記帳 | 不開放收錄 | 無 |
| 404 頁面 | 找不到頁面 \| Taigu | 不開放收錄 | 無 |
| 前端依 PUB-R12 換掉整個畫面時的任何頁面 | 頁面無法顯示 \| Taigu | 不開放收錄 | 無 |

- PUB-R6.1 開啟隱私權政策
  - 前提：無。
  - 動作：開啟 `/privacy-policy`。
  - 結果：頁面標題是「隱私權政策 | Taigu」，頁面沒有 `robots` meta tag，canonical 網址是 `https://taigu.tw/privacy-policy`，頁面有頁面說明。
- PUB-R6.2 從歡迎頁換到登入頁
  - 前提：訪客沒有登入，前端在訪客使用的瀏覽器上不提供安裝（見 INSTALL-R1），畫面在歡迎頁，頁面標題是歡迎頁的標題，canonical 網址是 `https://taigu.tw/welcome`。
  - 動作：點頁首的「登入」。
  - 結果：頁面標題換成「登入 | Taigu」，`robots` meta tag 是 `noindex`，頁面沒有 canonical 網址，也沒有頁面說明。
- PUB-R6.3 服務條款無法顯示
  - 前提：服務條款一顯示就會出錯（見 PUB-R12）。
  - 動作：開啟 `/terms-of-service`。
  - 結果：頁面標題是「頁面無法顯示 | Taigu」，`robots` meta tag 是 `noindex`，頁面沒有 canonical 網址，也沒有頁面說明。

> 設計理由：不開放收錄的頁面也不宣告 canonical 網址，因為 `noindex` 與 canonical 網址同時出現時，搜尋引擎收到的是互相矛盾的訊號。

### PUB-R7 執行 JavaScript 之前的內容

公開頁面的網址直接回傳已經包含整頁內容的 HTML，HTML 裡的頁面標題、頁面說明、canonical 網址與分享預覽的標題、說明、網址都是該頁的版本，其他網址則回傳同一份 HTML，這些值都是歡迎頁的版本，頁面上的文字只有「Taigu 需要啟用 JavaScript 才能運作，請在瀏覽器設定中開啟。」。

- PUB-R7.1 不執行 JavaScript 抓取服務條款
  - 前提：無。
  - 動作：用不執行 JavaScript 的 client 抓取 `https://taigu.tw/terms-of-service`。
  - 結果：回傳的 HTML 含有「服務中斷或終止」一節的標題與條文「本網站可能因系統維護、升級或其他原因而暫時中斷服務」，頁面標題與分享預覽的標題都是「服務條款 | Taigu」，canonical 網址與分享預覽的網址都是 `https://taigu.tw/terms-of-service`，沒有 `robots` meta tag。
- PUB-R7.2 不執行 JavaScript 抓取首頁
  - 前提：無。
  - 動作：用不執行 JavaScript 的 client 抓取首頁 `/`。
  - 結果：回傳的 HTML 的頁面標題與分享預覽的標題都是歡迎頁的標題（以「Taigu | 台股記帳」開頭），canonical 網址與分享預覽的網址都是 `https://taigu.tw/welcome`，頁面上的文字只有「Taigu 需要啟用 JavaScript 才能運作，請在瀏覽器設定中開啟。」。

### PUB-R8 分享預覽的圖片與結構化資料

每個網址回傳的 HTML 都讓分享預覽使用同一張封面圖 `https://taigu.tw/cover.jpg?v=2`（1200×630 像素），網站名稱是 Taigu，並帶有兩段 schema.org 的結構化資料：`WebApplication` 列出 Free（價格 0）與 Standard（價格 65）兩個方案，幣別都是 TWD，`Organization` 列出名稱 Taigu、標誌 `https://taigu.tw/logo-l.png` 與聯絡信箱 `taigu.tw@gmail.com`。

- PUB-R8.1 查看首頁的分享資訊與結構化資料
  - 前提：無。
  - 動作：用不執行 JavaScript 的 client 抓取首頁 `/`。
  - 結果：回傳的 HTML 的 `og:image` 是 `https://taigu.tw/cover.jpg?v=2`，`og:image:width` 是 1200，`og:image:height` 是 630，`og:site_name` 是 Taigu；`@type` 是 `WebApplication` 的結構化資料在 `offers` 列出 `name` 是 Free、`price` 是 0 與 `name` 是 Standard、`price` 是 65 的兩個方案，`priceCurrency` 都是 TWD；`@type` 是 `Organization` 的結構化資料的 `name` 是 Taigu，`logo` 是 `https://taigu.tw/logo-l.png`，`email` 是 `taigu.tw@gmail.com`。

### PUB-R9 robots.txt 擋下的路徑

`robots.txt` 允許搜尋引擎抓取 Taigu 的網址，但擋下 `/login`、`/settings`、`/records`、`/plans`、`/market`、`/market-index`、`/search`、`/earning-analysis`、`/handling-fee` 這幾個路徑與路徑底下的網址，並寫出 sitemap 的位址 `https://taigu.tw/sitemap.xml`。

- PUB-R9.1 查看 robots.txt
  - 前提：無。
  - 動作：開啟 `/robots.txt`。
  - 結果：檔案寫著 `User-agent: *`、`Allow: /`，接著是 `/login`、`/settings`、`/records`、`/plans`、`/market`、`/market-index`、`/search`、`/earning-analysis`、`/handling-fee` 各一行 `Disallow`，最後一行是 `Sitemap: https://taigu.tw/sitemap.xml`。

> 設計理由：`robots.txt` 擋下登入頁與上面這幾個要登入才能使用的頁面所在的路徑，因為爬蟲抓這些網址只會拿到沒有內容的畫面，或是被導去歡迎頁，搜尋引擎會把這些網址判斷成 soft 404，也會用掉搜尋引擎分配給 Taigu 的抓取次數。

### PUB-R10 Sitemap 列出的網址

Sitemap 只列出三個公開頁面的網址：`https://taigu.tw/welcome`、`https://taigu.tw/privacy-policy` 與 `https://taigu.tw/terms-of-service`。

- PUB-R10.1 查看 sitemap
  - 前提：無。
  - 動作：開啟 `/sitemap.xml`。
  - 結果：檔案有三個 `<loc>`，依序是 `https://taigu.tw/welcome`、`https://taigu.tw/privacy-policy` 與 `https://taigu.tw/terms-of-service`。

> 設計理由：首頁 `/` 不列在 sitemap，因為首頁在執行 JavaScript 之前宣告的 canonical 網址是歡迎頁，把首頁列進 sitemap 會跟這個 canonical 網址互相矛盾。
