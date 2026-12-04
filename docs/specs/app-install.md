---
prefix: INSTALL
---

# 安裝 Taigu

使用者在瀏覽器的分頁裡使用 Taigu 時，可以把 Taigu 安裝成 PWA，之後從裝置的主畫面、桌面或 Dock 直接開啟。本文件規定前端怎麼提供安裝的入口：安裝按鈕在各種瀏覽器上做什麼，NAV-R2 列出的頁面什麼時候自動出現安裝提示，以及設定頁的安裝入口。歡迎頁上的安裝按鈕見 PUB-R1。Taigu 是不是以 PWA 開啟，依 USAGE-R1 對平台的定義判斷。

## 需求

### INSTALL-R1 安裝按鈕的動作

前端依瀏覽器把安裝的方式分成三種，安裝提示（INSTALL-R2）、設定頁的安裝入口（INSTALL-R4）與歡迎頁的安裝按鈕（PUB-R1）都照這三種方式運作：

```mermaid
flowchart TD
  start["判斷安裝的方式"] --> pwa{"以 PWA 開啟？"}
  pwa -- 是 --> none["不提供安裝"]
  pwa -- 否 --> ios{"iPhone 或 iPad 的<br/>Safari 或 Chrome？"}
  ios -- 是 --> steps["照步驟安裝"]
  ios -- 否 --> dialog{"前端現在能叫出<br/>瀏覽器的安裝視窗？"}
  dialog -- 是 --> direct["能直接安裝"]
  dialog -- 否 --> none
```

圖裡沒有寫出各種方式在使用者點安裝按鈕時做什麼，見下面的清單。

- 能直接安裝：前端現在能叫出瀏覽器自己的安裝視窗，例如 Taigu 還沒安裝在 Android Chrome、桌面 Chrome 或 Edge 時。使用者點安裝按鈕時，畫面顯示這個安裝視窗。

  Taigu 已經安裝在這個瀏覽器，或前端暫時叫不出安裝視窗時，算不提供安裝。

- 照步驟安裝：Taigu 不是以 PWA 開啟，而且瀏覽器是 iPhone 或 iPad 的 Safari 或 Chrome。使用者點安裝按鈕時，畫面顯示加入主畫面的步驟說明。

  Safari 與 Chrome 把分享按鈕放在不同的位置，iPhone 與 iPad 的 Safari 也不一樣，所以步驟說明依使用者用的瀏覽器與裝置寫出各自的按鈕位置。

- 不提供安裝：Taigu 以 PWA 開啟，或瀏覽器是其他瀏覽器，例如 Firefox、桌面 Safari、iOS 上的 Edge 與 Firefox，以及 LINE 這類 App 內建的瀏覽器。前端不顯示任何安裝按鈕。

  其中有些瀏覽器也能把 Taigu 加入主畫面或 Dock，例如桌面 Safari，不過前端不提供這些瀏覽器的步驟說明。

使用者在這個瀏覽器點過任何一個安裝按鈕之後，前端記下這件事，依 INSTALL-R2 不再自動顯示安裝提示。

- INSTALL-R1.1 在 Android Chrome 點安裝按鈕
  - 前提：使用者在 Android Chrome 的分頁裡開啟 Taigu，Taigu 還沒安裝在這支手機上，設定頁顯示「安裝 Taigu」。
  - 動作：點「安裝 Taigu」，在瀏覽器的安裝視窗裡點「安裝」。
  - 結果：畫面先顯示 Chrome 的安裝視窗，安裝完成後，手機的主畫面多了 Taigu 的圖示，從圖示開啟的 Taigu 沒有瀏覽器的網址列。
- INSTALL-R1.2 在 iPhone 的 Safari 點安裝按鈕
  - 前提：使用者在 iPhone 的 Safari 開啟 Taigu 的設定頁。
  - 動作：點「安裝 Taigu」。
  - 結果：畫面顯示在 Safari 加入主畫面的步驟說明，第一步是點網址列旁的「⋯」。
- INSTALL-R1.3 在 iPad 的 Safari 點安裝按鈕
  - 前提：使用者在 iPad 的 Safari 開啟 Taigu 的設定頁。
  - 動作：點「安裝 Taigu」。
  - 結果：畫面顯示在 Safari 加入主畫面的步驟說明，第一步是點右上角的「分享」。
- INSTALL-R1.4 在 iPhone 的 Chrome 點安裝按鈕
  - 前提：使用者在 iPhone 的 Chrome 開啟 Taigu 的設定頁。
  - 動作：點「安裝 Taigu」。
  - 結果：畫面顯示在 Chrome 加入主畫面的步驟說明。
- INSTALL-R1.5 在不提供安裝的瀏覽器
  - 前提：使用者在 iPhone 的 Firefox 開啟 Taigu 的設定頁。
  - 動作：查看「關於」區塊。
  - 結果：「關於」區塊沒有「安裝 Taigu」。
- INSTALL-R1.6 已經安裝之後在瀏覽器分頁開啟
  - 前提：使用者已經在 Android Chrome 把 Taigu 安裝成 PWA。
  - 動作：在 Chrome 的分頁裡開啟 Taigu 的設定頁 `/settings`，再開啟歡迎頁 `/welcome`。
  - 結果：設定頁的「關於」區塊沒有「安裝 Taigu」；歡迎頁的頁首只有「登入」，主標題下的按鈕是「開始免費使用」。

> 設計理由：iOS 上的瀏覽器沒辦法讓網頁叫出安裝視窗，所以 iPhone 與 iPad 的 Safari 與 Chrome 改用步驟說明。只支援這兩種瀏覽器，因為它們是 iPhone 使用者最常用的瀏覽器，而每多支援一種瀏覽器，就要多寫一套步驟說明，並在那種瀏覽器改版時重新實測；桌面 Safari 的「加入 Dock」也是同樣的原因。代價是 iOS 或 Chrome 改版移動按鈕時（例如 iOS 26 把 iPhone Safari 的「分享」收進「⋯」選單），步驟說明就要跟著改，而且 iOS 模擬器裝不了 Chrome，Chrome 的步驟只能用真的 iPhone 或 iPad 實測。完整討論見 [0018](../plans/archive/0018-pwa-install-prompt.md)。

### INSTALL-R2 自動出現的安裝提示

前端在瀏覽器的分頁裡畫出 NAV-R2 列出的頁面時，依下圖決定要不要顯示安裝提示。使用者切回（USAGE-R1）分頁，或瀏覽器從 bfcache 還原頁面時，前端不依下圖判斷。

提示寫著「安裝 Taigu」，上面有「安裝」按鈕（動作見 INSTALL-R1）、「不再顯示」按鈕與關閉按鈕。

```mermaid
flowchart TD
  open["畫出 NAV-R2 列出的頁面"] --> pwa{"以 PWA 開啟？"}
  pwa -- 是 --> no["不顯示"]
  pwa -- 否 --> can{"能直接安裝或照步驟安裝？"}
  can -- 否 --> no
  can -- 是 --> storage{"瀏覽器能存取儲存空間？"}
  storage -- 否 --> no
  storage -- 是 --> stop{"在這個瀏覽器點過安裝按鈕，<br/>或選過「不再顯示」？"}
  stop -- 是 --> no
  stop -- 否 --> shown{"這次開啟 Taigu 之後，<br/>提示出現過？"}
  shown -- 是 --> no
  shown -- 否 --> busy{"畫面上有視窗、bottom sheet、<br/>沒有網路的提示（ACCT-R18）或螢幕鍵盤？"}
  busy -- 否 --> show["顯示提示"]
  busy -- 是 --> wait["等這些都關閉"]
  wait --> still{"還停在 NAV-R2 列出的頁面？"}
  still -- 是 --> show
  still -- 否 --> no
```

圖裡的「開啟 Taigu」指瀏覽器載入 Taigu 的頁面，例如使用者從書籤或網址列開啟 Taigu、重新整理頁面，或瀏覽器重新載入先前從記憶體移除的分頁。使用者在 Taigu 裡換頁、切回分頁，以及瀏覽器從 bfcache 還原頁面，都不算開啟 Taigu。

是否點過安裝按鈕與是否選過「不再顯示」，都是前端在這個瀏覽器記下的值，跟登入哪個帳號無關，前端依 ACCT-R17 清除帳號資料時也不清除。

前端在頁面畫出來之後才變成能直接安裝時，如果使用者還停在 NAV-R2 列出的頁面，前端就在這時依上圖決定要不要顯示安裝提示。

- INSTALL-R2.1 第一次開啟 Taigu 就出現
  - 前提：使用者第一次用 Android Chrome 開啟 Taigu 並登入，Taigu 還沒安裝在這支手機上。
  - 動作：開啟儀表板 `/`，前端能直接安裝。
  - 結果：畫面出現安裝提示。
- INSTALL-R2.2 在 iPhone 的 Safari 出現
  - 前提：使用者在 iPhone 的 Safari 登入 Taigu，從來沒有點過安裝按鈕或選過「不再顯示」。
  - 動作：開啟儀表板 `/`。
  - 結果：畫面出現安裝提示。
- INSTALL-R2.3 提示出現過之後在 Taigu 裡換頁不再出現
  - 前提：使用者在 Android Chrome 開啟儀表板，畫面出現安裝提示。
  - 動作：不操作提示，換到市場頁 `/market`，再換回儀表板。
  - 結果：市場頁與儀表板都沒有安裝提示。
- INSTALL-R2.4 關閉提示之後重新整理會再出現
  - 前提：使用者在 Android Chrome 開啟儀表板，畫面出現安裝提示。
  - 動作：關閉提示，重新整理頁面。
  - 結果：重新整理之後，畫面再出現安裝提示。
- INSTALL-R2.5 選過「不再顯示」之後不再出現
  - 前提：使用者在 Android Chrome 的安裝提示上點過「不再顯示」。
  - 動作：重新整理儀表板，隔天再開啟儀表板。
  - 結果：兩次都沒有安裝提示。
- INSTALL-R2.6 點過安裝按鈕之後不再出現
  - 前提：使用者點了提示上的「安裝」，在 Chrome 的安裝視窗裡點「取消」。
  - 動作：重新整理儀表板。
  - 結果：畫面沒有安裝提示。
- INSTALL-R2.7 以 PWA 開啟時不出現
  - 前提：使用者已經把 Taigu 安裝成 PWA。
  - 動作：從主畫面開啟 Taigu，畫面顯示儀表板。
  - 結果：畫面沒有安裝提示。
- INSTALL-R2.8 不提供安裝的瀏覽器不出現
  - 前提：使用者在 Firefox 登入 Taigu。
  - 動作：開啟儀表板。
  - 結果：畫面沒有安裝提示。
- INSTALL-R2.9 瀏覽器無法存取儲存空間時不出現
  - 前提：使用者用 Android Chrome 開啟 Taigu，瀏覽器無法存取 Taigu 的儲存空間。
  - 動作：開啟儀表板。
  - 結果：畫面沒有安裝提示。
- INSTALL-R2.10 只在 NAV-R2 列出的頁面出現
  - 前提：使用者在 Android Chrome 登入 Taigu，從來沒有點過安裝按鈕或選過「不再顯示」；使用者開啟設定頁 `/settings`，前端能直接安裝。
  - 動作：在 Taigu 裡換到儀表板。
  - 結果：設定頁沒有安裝提示；換到儀表板之後，畫面出現安裝提示。
- INSTALL-R2.11 前端在頁面畫出來之後才變成能直接安裝
  - 前提：使用者在 Android Chrome 登入 Taigu，從來沒有點過安裝按鈕或選過「不再顯示」。
  - 動作：開啟儀表板，前端在頁面畫出來 3 秒後才變成能直接安裝。
  - 結果：前端變成能直接安裝時，畫面出現安裝提示。
- INSTALL-R2.12 畫面上有 bottom sheet 時等它關閉才出現
  - 前提：使用者在 Android Chrome 登入 Taigu，從來沒有點過安裝按鈕或選過「不再顯示」。
  - 動作：開啟儀表板，在前端變成能直接安裝之前打開一個 bottom sheet，過一陣子再關閉它。
  - 結果：bottom sheet 打開的期間沒有安裝提示；bottom sheet 關閉之後，畫面出現安裝提示。
- INSTALL-R2.13 等待期間換到其他頁面
  - 前提：使用者在 Android Chrome 登入 Taigu，從來沒有點過安裝按鈕或選過「不再顯示」。
  - 動作：開啟儀表板，在前端變成能直接安裝之前打開一個 bottom sheet；bottom sheet 打開的期間前端變成能直接安裝，之後使用者換到設定頁 `/settings`，再換回儀表板。
  - 結果：設定頁沒有安裝提示；換回儀表板之後，畫面出現安裝提示。
- INSTALL-R2.14 切回關閉過提示的分頁
  - 前提：使用者在 iPhone 的 Safari 開啟儀表板，關閉了安裝提示，之後沒有關閉這個分頁。
  - 動作：切到其他 app，再切回這個分頁，Safari 沒有重新載入頁面。
  - 結果：畫面沒有安裝提示。

#### 為什麼每次開啟 Taigu 都可能出現

> 設計理由：提示在每次開啟 Taigu 時都可能出現，使用者不想再看到時選「不再顯示」，不用「第一天不出現、每次隔 14 天、最多 3 次」這類由 Taigu 猜測時機的規則，因為使用者自己決定比較直接，規則也簡單得多。代價是使用者第一次開啟 Taigu 就會看到提示，而且 iPhone 的 Safari 可能重新載入放在背景的分頁，這時沒有選「不再顯示」的使用者回到 Taigu 也會再看到提示；不過 NAV-R2 列出的頁面都要登入才能使用，看到提示的人都已經註冊了 Taigu，所以第一次開啟就看到提示的影響比一般網站小。完整討論見 [0018](../plans/archive/0018-pwa-install-prompt.md)。

#### 為什麼關閉提示只在這次開啟 Taigu 的期間有效

> 設計理由：使用者關閉提示之後，提示在這次開啟 Taigu 的期間不再出現，因為關閉提示表示使用者現在不想安裝，在 Taigu 裡換頁時提示又出現會打擾他。完整討論見 [0018](../plans/archive/0018-pwa-install-prompt.md)。

#### 為什麼點過安裝按鈕就不再出現

> 設計理由：使用者點過安裝按鈕之後，提示就不再出現，因為前端在 iOS 上沒辦法偵測使用者有沒有真的加入主畫面，所以前端把打開過步驟說明當成使用者已經知道怎麼安裝。完整討論見 [0018](../plans/archive/0018-pwa-install-prompt.md)。

### INSTALL-R3 安裝提示的消失

安裝提示在下面這些時候消失：

- 使用者點「安裝」。
- 使用者點「不再顯示」。
- 使用者關閉提示。
- 使用者換到其他頁面。
- 畫面打開視窗、bottom sheet 或螢幕鍵盤。
- 這個瀏覽器變成不提供安裝（INSTALL-R1），或 Taigu 變成以 PWA 開啟，例如使用者從瀏覽器自己的選單安裝了 Taigu。

提示不會因為時間過去而自動消失。

- INSTALL-R3.1 提示不會自動消失
  - 前提：使用者在 Android Chrome 的儀表板看到安裝提示。
  - 動作：不操作提示，等 1 分鐘。
  - 結果：提示還在畫面上。
- INSTALL-R3.2 關閉提示
  - 前提：畫面出現安裝提示。
  - 動作：點提示上的關閉按鈕。
  - 結果：提示消失，畫面留在原本的頁面。
- INSTALL-R3.3 選「不再顯示」
  - 前提：畫面出現安裝提示。
  - 動作：點提示上的「不再顯示」。
  - 結果：提示消失，畫面留在原本的頁面。
- INSTALL-R3.4 打開 bottom sheet 時消失
  - 前提：使用者在 iPhone 的 Safari 看到安裝提示。
  - 動作：打開一個 bottom sheet，再關閉它。
  - 結果：bottom sheet 打開時安裝提示消失；關閉 bottom sheet 之後，提示也沒有再出現。

#### 為什麼打開視窗時提示消失

> 設計理由：畫面打開視窗、bottom sheet 或螢幕鍵盤時提示消失，因為使用者這時正在處理別的事，而提示留著會蓋住他正在操作的內容，例如可用寬度小於 960px 時提示在畫面頂端，會蓋住 bottom sheet 上方的按鈕。前端也不讓提示暫時隱藏、等視窗、bottom sheet 或螢幕鍵盤關閉再出現，因為這次開啟 Taigu 時使用者已經看過提示。完整討論見 [0018](../plans/archive/0018-pwa-install-prompt.md)。

#### 為什麼提示不自動消失

> 設計理由：提示一直留到使用者處理它，不像成功 toast 一樣過幾秒就自動消失，因為使用者要讀完提示才決定要不要安裝。代價是可用寬度小於 960px 時，提示在畫面頂端會一直蓋住頁首，直到提示依 INSTALL-R3 消失；不過使用者隨時可以關閉提示或選「不再顯示」。完整討論見 [0018](../plans/archive/0018-pwa-install-prompt.md)。

### INSTALL-R4 設定頁的安裝入口

設定頁的「關於」區塊在能直接安裝或照步驟安裝時顯示「安裝 Taigu」，點下去的動作見 INSTALL-R1。使用者選過「不再顯示」或點過安裝按鈕之後，這個入口仍然顯示。

- INSTALL-R4.1 選過「不再顯示」之後仍可從設定頁安裝
  - 前提：使用者在 Android Chrome 的分頁裡開啟 Taigu，在安裝提示上點過「不再顯示」，Taigu 還沒安裝在這支手機上。
  - 動作：開啟設定頁 `/settings`，點「安裝 Taigu」。
  - 結果：畫面顯示 Chrome 的安裝視窗。
- INSTALL-R4.2 以 PWA 開啟時沒有入口
  - 前提：使用者從主畫面開啟安裝成 PWA 的 Taigu。
  - 動作：開啟設定頁 `/settings`。
  - 結果：「關於」區塊沒有「安裝 Taigu」。
