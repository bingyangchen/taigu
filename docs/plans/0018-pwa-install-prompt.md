---
id: "0018"
title: pwa-install-prompt
status: approved
specs:
  - docs/specs/app-install.md
  - docs/specs/public-pages.md
  - docs/specs/account.md
  - docs/specs/architecture.md
depends_on: []
roadmap: pwa_install_prompt
---

# 0018 安裝 Taigu 的提示

## 目標

使用者在瀏覽器裡使用 Taigu 時，前端會在適當的時機顯示安裝提示：在 Android Chrome、桌面 Chrome 與 Edge 這類能直接安裝的瀏覽器上，使用者點提示上的按鈕就會叫出瀏覽器的安裝視窗；在 iPhone 與 iPad 的 Safari 與 Chrome 上，前端則會打開加入主畫面的步驟說明。使用者不想再看到提示時，可以在提示上選「不再顯示」；設定頁另外放一個固定的安裝入口，讓錯過提示的使用者之後還能找到。歡迎頁的頁首也會同時顯示「登入」與「安裝」，讓回訪的使用者仍然找得到登入。

## 範圍

- 要做：
  - 在儀表板、市場頁這類有導覽列或側邊欄的頁面（NAV-R2 列出的頁面），依 INSTALL-R2 自動顯示安裝提示。提示跟 toast 的位置一致：可用寬度小於 960px 時從畫面頂端滑下，其他時候是右下角的卡片。
  - 能直接安裝的瀏覽器：點「安裝」叫出瀏覽器的安裝視窗。
  - iPhone 與 iPad 的 Safari 與 Chrome：點「安裝」打開加入主畫面的步驟說明，窄版用 bottom sheet，寬版用視窗。
  - 設定頁的「關於」區塊加上「安裝 Taigu」入口。
  - 歡迎頁的頁首同時顯示「登入」與「安裝」；在 iPhone 與 iPad 的 Safari 與 Chrome 上，頁首也顯示「安裝」，點下去打開步驟說明。
  - 前端在整個 app 裡只用一處接收 `beforeinstallprompt`，讓歡迎頁、設定頁與安裝提示共用，取代目前歡迎頁自己接收事件的做法。
  - `manifest.json` 加上 `"id": "/"`。
  - 在 `frontend/src/icons/` 新增 iOS 分享按鈕樣式的圖示，給步驟說明使用。
  - 在 `frontend/src/icons/` 新增下載圖示（Flaticon uicons 的 `fi-rr-download`，與其他圖示同一套），給設定頁的「安裝 Taigu」使用，路徑照設計稿。
- 刻意不做的事：
  - 前端在桌面 Safari、Firefox，以及 iOS 上的 Edge、Firefox 都不顯示安裝提示與步驟說明，理由見「決策」的「要支援的瀏覽器」。
  - LINE、Facebook 這類 app 內建的瀏覽器不顯示提示，也不提示使用者改用 Safari 或 Chrome 開啟。
  - 不在後端記錄使用者是否選過「不再顯示」，也不依帳號同步。
  - 歡迎頁主標題下與頁面最後的按鈕維持現在的行為：只在能直接安裝時換成「安裝 Taigu」。

## 設計稿

- `design/pwa-install-prompt.html`

## 決策

### 要支援的瀏覽器

- 選項：
  - A. 只支援有 `beforeinstallprompt` 的 Chromium 系瀏覽器，按鈕直接叫出安裝視窗。
  - B. 再加上 iPhone 與 iPad 的 Safari，按鈕打開加入主畫面的步驟說明。
  - C. 再加上 iPhone 與 iPad 的 Safari 與 Chrome，按鈕打開加入主畫面的步驟說明。
- 取捨：iOS 上的瀏覽器都沒有 `beforeinstallprompt`，網頁沒辦法叫出安裝視窗，不過從 iOS 16.4 起，Safari 以外的瀏覽器也能把網頁加入主畫面。npm 上的 [modern-web-guidance](https://www.npmjs.com/package/modern-web-guidance) 這套網頁開發建議提到，除非產品會實測並持續維護步驟說明，否則不要用步驟說明代替安裝按鈕，因為瀏覽器常常移動這些按鈕的位置，例如 iOS 26 的 iPhone 的 Safari 把「分享」收進了「⋯」選單。所以每多支援一種瀏覽器，就要多寫一套步驟說明，並在那種瀏覽器改版時重新實測。C 的代價還有：iOS 模擬器裝不了 Chrome，Chrome 的步驟只能用真的 iPhone 或 iPad 實測。
- 結論：C。依 [StatCounter 的台灣行動瀏覽器市佔](https://gs.statcounter.com/browser-market-share/mobile/taiwan)，2026 年 6 月 iPhone 上的 Safari 佔 42.3%、Chrome 佔 14.34%，也就是 iPhone 的使用者裡約四分之一用 Chrome，所以選 A 或 B 的話，約四分之一的 iPhone 使用者看不到提示。

  使用者原本選了 B，因為計劃當時把 iOS 上的 Chrome 寫成不能安裝、用的人也少，這兩點都不正確；使用者看到上面的數字之後改選 C。

  前端不提供 iOS 上的其他瀏覽器、app 內建的瀏覽器與桌面 Safari「加入 Dock」的步驟說明，除了取捨寫的維護成本之外，計劃也還沒查證這些瀏覽器的使用者有多少。

### 提示出現的頁面

- 選項：
  - 所有前台頁面。
  - 只在 NAV-R2 列出的頁面。
- 結論：只在 NAV-R2 列出的頁面，因為歡迎頁已經有自己的安裝按鈕，而編輯頁、設定頁、法律頁面與後台都是使用者正在處理特定事情的地方，提示會打斷他們。設定頁有固定的入口（INSTALL-R4）。

### 提示出現的時機與次數

- 選項：
  - A. 由 Taigu 決定時機：第一天不出現，之後每次出現隔 14 天，最多 3 次。
  - B. 每次開啟 Taigu 都可能出現，使用者在提示上選「不再顯示」就不再出現；關閉提示只在這次開啟 Taigu 的期間有效。
  - C. 等使用者完成某個操作（例如新增第一筆交易紀錄）才顯示。
- 取捨：A 照 web.dev 的 [Patterns for promoting PWA installation](https://web.dev/articles/promote-install) 的建議，先讓使用者用過、覺得有價值之後再請他安裝，也限制了提示出現的次數，但規則多，使用者也看不出提示什麼時候會再出現。B 的規則簡單，由使用者自己決定不再看到提示，代價是使用者第一次開啟 Taigu 就會看到提示，而且 iPhone 的 Safari 可能重新載入放在背景的分頁，這時沒有選「不再顯示」的使用者回到 Taigu 也會再看到提示。C 會讓只查看行情的使用者永遠看不到提示。
- 結論：B，使用者在審計劃時提出改成這個做法。看到提示的人都已經登入，也就是已經註冊了 Taigu，所以第一次開啟就出現的代價比一般網站小。

  使用者點過任何一個安裝按鈕（提示、設定頁或歡迎頁）之後，提示也不再自動出現，因為前端在 iOS 上沒辦法偵測使用者有沒有真的加入主畫面，所以前端把「打開過步驟說明」當成使用者已經知道怎麼安裝。

  「開啟 Taigu」只算瀏覽器載入頁面，不算在 Taigu 裡換頁、切回分頁或從 bfcache 還原，因為關閉提示表示使用者現在不想安裝，在這次開啟 Taigu 的期間提示再出現會打擾他。

### 提示停留多久

- 選項：
  - 一直留到使用者關閉。
  - 像 iOS 的 App 內通知一樣，一段時間沒有操作就自動消失。
- 取捨：一直留著的話，可用寬度小於 960px 時，頂端的提示會一直蓋住頁首；自動消失的話，動作慢的使用者可能來不及按。
- 結論：不自動消失，提示一直留到依 INSTALL-R3 消失為止，因為安裝提示要使用者讀完再決定。蓋住頁首的代價由使用者自己控制：使用者隨時可以關閉提示，或選「不再顯示」。ui-guidelines.md 給成功 toast 的 5 秒不適用，因為安裝提示不是成功 toast。

### 窄版與寬版的樣式

- 選項：
  - 窄版從頂端滑下、寬版在右下角。
  - 窄版與寬版都在頂端。
  - 放在頁面內容裡的橫幅。
- 結論：跟現在 toast 的位置一致：可用寬度小於 960px 時從頂端滑下，其他時候在右下角，提示與 toast 同時出現時上下排列，不會互相蓋住。不用放在頁面內容裡的橫幅，因為橫幅會推動內容，讓正在看的內容跳動。提示用 `--color-bg-surface` 的底色與 `--shadow-md` 的陰影，因為提示跟 toast 屬於同一種浮在頁面上方的元件。

## 做法要點

- 架構：只改前端，不需要 migration、不改 API，部署順序沒有限制。
- 規劃時已經實測過的瀏覽器行為：
  - 2026-12 在 iOS 26.2 模擬器（iPhone 17，英文介面）的 Safari：預設的分頁列樣式下，網址列旁只有「⋯」，點開後才有「Share」；分享選單一開始顯示的動作裡沒有「Add to Home Screen」，要點最右邊的「More」才看得到；點「Add to Home Screen」之後，「Open as Web App」預設是開啟的，點「Add」就完成。加入時使用的網址是 `https://taigu.tw/`，也就是 manifest 的 `start_url`。
  - 2026-12 在 iOS 26.2 模擬器（iPad mini，A17 Pro）的 Safari：分享按鈕直接顯示在工具列右上角，之後的步驟跟 iPhone 相同。
  - 依上面的實測，iPhone 的步驟說明從網址列旁的「⋯」開始，並在下方註明工具列上有「分享」時直接點「分享」，這段註明是給把分頁列改成預設以外樣式的使用者看的，實作時要在模擬器確認這些樣式下「分享」的位置。iPad 的步驟說明從右上角的「分享」開始。兩種裝置的第二步都直接寫「點『更多』，再點『加入主畫面』」，因為分享選單一開始顯示的動作裡沒有「加入主畫面」。
  - 步驟說明裡的按鈕名稱是中文介面的名稱（「分享」「更多」「加入主畫面」「以網頁 App 開啟」「加入」），不過規劃時是在英文介面實測的，所以實作時要把模擬器切到繁體中文確認這些名稱，並把實測結果與日期記進 architecture.md。
- 實作要測試、並記進 architecture.md 的瀏覽器行為：
  - 判斷 iPhone 與 iPad 的 Safari 與 Chrome 的方法。iPadOS 的 Safari 預設送出 Mac 的 User-Agent，所以前端要另外用觸控點數區分 iPad 與 Mac；iPad 的 Chrome 送出哪一種 User-Agent 也要實測。iOS 上的 Edge、Firefox、app 內建的瀏覽器，以及其他 app 開啟連結時用的 WebView 或 SFSafariViewController，都不能判斷成 Safari 或 Chrome。實作要實測這些瀏覽器送出的 User-Agent；前端分不出某一種 iOS 瀏覽器跟 Safari 時，不論那種瀏覽器有沒有列在這裡（例如 Brave），前端都顯示 Safari 的步驟說明，因為步驟說明的第一句寫著「在 Safari 照著做」，使用者看得出這些步驟是給 Safari 的。實作要把這種情況記成與計劃不同的地方。這個方法依 User-Agent 判斷安裝的方式，跟 ui-guidelines.md「版面不看 User-Agent」不衝突，因為版面仍然只看可用空間。
  - Android Chrome 與桌面 Chrome 在 Taigu 已經安裝之後，於瀏覽器分頁開啟 Taigu 時不送出 `beforeinstallprompt`，所以提示與設定頁的入口都不會出現。
  - 瀏覽器有 `navigator.install()` 不代表能直接安裝：Taigu 已經安裝時，或瀏覽器不在「要支援的瀏覽器」裡時，前端都要判斷成不能直接安裝。實作要實測 `navigator.install()` 在 Taigu 已經安裝時的行為，並把前端判斷「能直接安裝」的方法記進 architecture.md。
  - 使用者在 Chrome 的安裝視窗點「取消」之後，`beforeinstallprompt` 已經用掉。實作要實測 Chrome 之後什麼時候再送出這個事件，並做到這個結果：設定頁的入口與歡迎頁的安裝按鈕只在前端現在能叫出安裝視窗時顯示，不論前端用的是 `navigator.install()` 還是 `beforeinstallprompt`，使用者都不會點了按鈕卻沒有任何反應。
  - 提示在畫面上時，使用者從 Chrome 自己的網址列或選單安裝 Taigu：Chrome 會不會送出 `appinstalled`、桌面 Chrome 會不會把目前的分頁移進 PWA 的視窗，以及這時呼叫已經過期的 `beforeinstallprompt` 的 `prompt()` 會怎樣。實作要做到這個結果：前端一知道不能再直接安裝，或頁面變成以 PWA 顯示，提示就依 INSTALL-R3 消失。
  - `beforeinstallprompt` 可能在頁面畫出來之後才送出。使用者還停在 NAV-R2 列出的頁面時，提示要在事件送出時出現。實作要記下測試的人怎麼看出前端在什麼時候變成能直接安裝，讓 INSTALL-R2.1 與 R2.10 到 R2.13 能人工確認。
  - 在真的 iPhone 上，iOS 26 的 Chrome 加入主畫面的步驟，以及從 Chrome 加入主畫面的 Taigu 開啟時是不是像從 Safari 加入的一樣，沒有瀏覽器的網址列。iOS 模擬器裝不了 Chrome，所以這一項由使用者用自己的 iPhone 實測；有 iPad 的話，也實測 iPad 的 Chrome。實作照實測結果改寫設計稿裡 Chrome 的步驟說明；iPad 的 Chrome 的步驟說明用跟 iPhone 的 Chrome 相同的版面，內容照實測結果寫。實作依實測結果照以下規則處理，每一種情況都記成與計劃不同的地方：
    - 從 Chrome 加入主畫面的 Taigu 開啟時仍有 Chrome 的網址列：iOS 上的 Chrome 改成不提供安裝。
    - 前端分得出 iPad 的 Chrome 與 Safari，但 iPad 的 Chrome 沒有在真的 iPad 上實測過：iPad 的 Chrome 改成不提供安裝。
    - 前端分不出 iPad 的 Chrome 與 Safari：不論 iPad 的 Chrome 有沒有實測過，前端在這兩種瀏覽器上都顯示 iPad 的 Safari 的步驟說明，理由同「判斷 iPhone 與 iPad 的 Safari 與 Chrome 的方法」那一項，而且 Safari 的步驟實測過。
  - iPhone 的 Safari 什麼時候重新載入放在背景的分頁。實作要記下測試的人怎麼確認切回分頁時 Safari 沒有重新載入頁面，讓 INSTALL-R2.14 能人工確認。
- 前端怎麼保存提示的狀態：是否點過安裝按鈕與是否選過「不再顯示」存在這個瀏覽器的本機儲存空間（跟側邊欄的收合狀態一樣），這些資料不屬於帳號，所以前端依 ACCT-R17 清除帳號資料時不清除。這次開啟 Taigu 之後提示有沒有出現過只記在記憶體裡，瀏覽器重新載入頁面時就清掉，從 bfcache 還原頁面時則跟著頁面一起還原。
- 提示已經在畫面上時，使用者打開視窗、bottom sheet 或螢幕鍵盤，提示就消失（INSTALL-R3）。前端不讓提示留在視窗、bottom sheet 或螢幕鍵盤上面，因為使用者這時正在處理別的事，提示會蓋住他正在操作的內容；前端也不讓提示暫時隱藏、等它們都關閉再出現，因為這次開啟 Taigu 時使用者已經看過提示。
- 判斷螢幕鍵盤有沒有打開的方法（INSTALL-R2 的等待條件之一）由實作決定，並記進 architecture.md。
- 提示出現時，鍵盤焦點留在原本的位置，用 live region 讓 screen reader 讀出提示的文字，關閉按鈕的名稱是「關閉」，鍵盤焦點在提示裡時按 Esc 也會關閉。開啟「減少動態效果」時，提示直接出現與消失，不滑動。
- 提示上的「安裝」按鈕維持 toast 按鈕的大小，在觸控螢幕上用跟 toast 關閉按鈕一樣的做法把可點範圍加高到 44px，符合 ui-guidelines.md「可讀性與操作」。
- `manifest.json` 加上 `"id": "/"`：目前沒有 `id`，瀏覽器用 `start_url` 算出來的 id 也是 `https://taigu.tw/`，所以已經安裝的 PWA 不受影響。之後瀏覽器支援 `navigator.install()` 時，這個 API 要求 manifest 有 `id`。實作時，若瀏覽器支援 `navigator.install()` 就優先使用，否則用 `beforeinstallprompt`。
- 法律頁面：不需要修改，因為提示存在本機的資料不是個人資料，也不屬於帳號，而側邊欄的收合狀態也一樣沒有寫進隱私權政策。

## 還沒定案的問題

無
