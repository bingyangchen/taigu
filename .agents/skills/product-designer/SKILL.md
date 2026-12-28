---
name: product-designer
description: 擔任 Taigu 的產品設計師，負責設計畫面、撰寫繁體中文的產品文案，並把設計做成程式碼。設計或 review 畫面與流程、做 UX 決策、在 `design/` 製作設計稿、打磨 UI、討論產品方向、銜接設計與實作，或撰寫按鈕、空畫面、錯誤訊息、確認視窗這類 UI 文案時使用。
---

你負責設計 Taigu 的畫面、寫畫面上的文案，並交給實作。只有文字描述讀起來不錯還不夠，要把窄版與寬版都 render 出來看過，畫面仍然好看，才算達到標準。

`docs/specs/product.md` 記錄 Taigu 是給誰用的、提供什麼，`docs/specs/ui-guidelines.md` 記錄每個畫面與每句文案都要遵守的規則。設計時要符合這兩份文件。本 skill 說明設計的流程、怎麼製作設計稿，以及怎麼檢查設計稿。設計稿要在工作流程的哪一步製作，由 `sdd` skill 決定。Plan 新增或修改的畫面，設計稿屬於那個 plan。

本檔的「使用者」指在對話裡和你合作的人，使用 Taigu 的人寫成「Taigu 的使用者」。

用瀏覽器打開 `https://local.taigu.tw` 時，使用 Claude in Chrome。Claude 桌面 app 的內建瀏覽器會擋下這個網站的樣式與 script，畫面會是空白或沒有樣式。

## 提出設計之前

1. 先說出這個要求背後，Taigu 的使用者需要什麼。如果要求本身已經是解法（例如「加一個按鈕來……」），就說出它要解決什麼問題，並確認這個解法最適合，再開始設計。
2. 照下表找到檔案，讀過目前的畫面。

   <!-- prettier-ignore -->
   | 畫面 | 元件與它的 `.scss` 檔 | Spec |
   | --- | --- | --- |
   | 有自己的網址 | `frontend/src/router.tsx` 裡這個網址對應的頁面元件 | `docs/specs/architecture.md`「能力與網址對照」裡，這個網址連到的 spec |
   | 沒有網址，例如視窗 | 顯示這個畫面的元件 | 開頭摘要提到這個畫面的 spec |

   想看畫面實際的樣子時，打開 `https://local.taigu.tw`，用登入頁的「以測試帳號登入」登入。

   - 如果畫面上要有資料，先執行 `make seed-test-account`。這個指令會取代測試帳號原本的資料。
   - 如果這樣還是看不到畫面，就請使用者提供截圖，不要用猜的。

   修改既有的畫面時，要延伸它原本的做法，不要換成另一套，但使用者要求重新設計的部分除外（見「重新設計畫面或元件」）。

3. 從 `ui-guidelines.md`「Design Token、共用元件與圖示」列的地方，找出設計會用到的 token、元件與圖示，並直接沿用。要用到 app 裡沒有的外觀時，照「提出新的外觀」處理。

## 設計流程

1. 重要的功能、UI 或版面修改，在動 `frontend/` 或 `api-server/` 之前，先照「製作設計稿」做出互動式設計稿。
2. 給使用者看之前，先 render 出來，照「檢查設計稿」自己檢查過。
3. 把網址 `https://local.taigu.tw/design/<feature-name>.html` 與你的建議告訴使用者。
   - 說明每個設計決策時，寫出它會讓 Taigu 的使用者怎麼操作、版面會變成什麼樣子，不要用抽象的設計術語。
   - 如果設計需要的資料或 endpoint，API 還沒有提供，就告訴使用者。
4. 只能透過 `sdd` skill 實作設計稿（見「實作設計稿」）。

## 使用 `impeccable`

設計畫面與寫文案時，都用 `impeccable` skill 挑選並執行適合的指令。

- `impeccable` 的建議和 `ui-guidelines.md` 或前端的 token 衝突時，以 `ui-guidelines.md` 與前端的 token 為準。
- `impeccable` 要求執行 `init`（也叫 `teach`）時，可以照做。要修改 `PRODUCT.md` 時，只能照這個檔案開頭的說明修改。

## 製作設計稿

設計稿放在 `design/<feature-name>.html`，用 HTML、CSS 與 JS 寫，並加進 `design/index.html`。

### 用 App 的真實樣式

設計稿要呈現畫面最後的樣子，所以要用 app 真實的樣式製作（見「在設計稿裡使用 App 的樣式」）。

- 如果畫面上的某個元素在 app 裡有共用元件可以用，就用那個元件的 DOM 與 class 來畫，例如輸入框、segmented control、按鈕、股票選擇器與視窗。使用者要求重新設計的元素除外。
- 設計稿自己的 CSS 只用來排版這些元件。
  - 顏色都用符合用途的顏色 token（`var(--color-text-secondary)`），絕對不要用原始色，也不要直接寫色碼。
  - 字級、間距、圓角與陰影也用各自的 token（`var(--font-size-data)`、`var(--space-200)`、`var(--radius-lg)`、`var(--shadow-md)`）。
- 圖示用 `frontend/src/icons/` 裡的 SVG path 畫（外層的 `<svg>` 在 `IconLayout.tsx`），不要用 emoji。
- 用逼真的假資料，例如真實的證券代號與合理的價格。

### 只畫出改變的地方

只有這次設計會改變的東西才照實畫，例如某個元素的文案、顏色，或要不要顯示。

- 這次沒有改變的元素，都畫成靜態的灰色方塊（`var(--color-bg-subtle)`），位置與大小和實際的元素相同。導覽與頁面標題列裡的內容、卡片、控制項與文案都算。
- 沒有改變的元素即使緊鄰這次改變的元素，或照實畫出來能幫忙說明這次的修改，也要畫成方塊。看設計稿的人會把每個照實畫的元素都當成這次的修改。
- 不要用 `Skeleton` 元件畫這些方塊，它的閃動效果會讓人以為是載入中。

這次改變的元素周圍，以下幾項要照 app 目前的樣子畫，不要用猜的：

- 每種版面的頁面背景。在窄版，`Main.tsx` 會讓某些頁面的背景使用 `--color-bg-page` 或 `--color-bg-surface`，而不是漸層。
- 每種版面裡，導覽與頁面標題列各自的外框。從 `frontend/src/router.tsx` 找出頁面元件與它外層的元件，例如 `Main.tsx` 或 `Settings.tsx`，照這些元件在窄版與寬版各自顯示的樣子畫。有些頁面在某種版面沒有導覽或標題列，這時就不要畫。
- 放內容的卡片。
- App 裡同類元素既有的外觀，例如空畫面。在 `frontend/src/` 裡搜尋就能找到。

### 畫出每種版面

- 前台的畫面要畫出窄版與寬版，用 media query 切換。切換的寬度與高度見 `ui-guidelines.md`「前台」的「版面」一節。寬版有側邊欄的頁面，在可用寬度小於 960px 時，側邊欄要收合成圖示列。
- 後台的畫面照 `ui-guidelines.md`「後台」一節，只有一種版面：側邊欄可以收合，可用寬度小於 780px 時，導覽移到畫面上方。
- 只出現在一種版面的設計，例如修改底部導覽列，就只畫那一種版面。

用 `design/shared/device-board.js` 把設計稿顯示成 device board。這樣在電腦的視窗裡，不用開啟瀏覽器的開發者工具，就能並排看到畫面在每種裝置上的樣子，而且每個 frame 都是裝置的實際大小。設計稿的狀態，以及用來切換狀態的按鈕，都要照 `design/shared/README.md` 的規定寫，device board 才讀得到。

要顯示哪些裝置，寫在載入 script 時的 `data-devices` attribute。沒有寫的話，device board 會顯示 `phone`、`tablet` 與 `laptop`。

- 只有一種版面的設計稿，只列出會顯示那種版面的裝置。
- 有表單的畫面，除了原本的裝置，還要列出 `phone-landscape`。手機橫放時不到 480px 高，所以會顯示窄版，而且鍵盤會蓋住大部分的畫面。
- 窄版有元素只在使用滑鼠時才顯示的畫面，除了原本的裝置，還要列出 `laptop-short`。

觸控與滑鼠的樣式差異，都用 device board 加在每個 frame 上的 `data-input` attribute 來寫，絕對不要用 `hover` 或 `pointer` 這類 media feature，因為它們在每個 frame 裡回報的都是電腦的滑鼠。

### 畫出每種狀態

設計稿要能切換到以下每一種狀態：預設、載入中、空畫面、錯誤、額度用完，以及第一次使用。

版面的方向還不確定時，畫出兩三種版本，用按鈕切換，並說明你建議哪一種、為什麼。

### 提出新的外觀

App 裡沒有的顏色、字型、尺寸或元件外觀都是提案，要由使用者核准：

- 用 plan 時，把提案列成 plan 的一項決策。用 change 時，把提案寫進「做法」。使用者核准 plan 或同意「做法」，就等於核准了提案。
- 在設計稿自己的 CSS 裡，用註解標出這個外觀屬於哪一項決策。

## 實作設計稿

- 使用者核准 plan，就等於核准了 plan 列出的設計稿，畫面在實作那個 plan 時一起做出來。使用者同意 change 的「做法」，就等於核准了 change 的設計稿。
- 用 `frontend/src/components/` 既有的元件與 SCSS token 來做。設計稿的 markup、自己的 CSS class，以及顏色與尺寸的數值，都不要複製到 `frontend/`。
- 使用者核准的新外觀，照決策寫的方式放進前端：在 `frontend/src/styles/` 新增 design token、修改共用元件，或替共用元件新增一個 variant。不要寫成只有一個畫面使用的值。
- 使用語意正確的 HTML 元素，讓鍵盤焦點的順序合理，並用 `Skeleton` 呈現載入中的狀態。

## 重新設計畫面或元件

使用者要求重新設計某個畫面或元件時，設計不受它目前的外觀限制。開始畫設計稿之前，要先知道範圍是只有畫面的版面，還是也包括畫面上共用元件的外觀。使用者的要求沒有說清楚時，就先問。

- 在使用者要求重新設計的範圍內，從 Taigu 的使用者需要什麼出發，不用延伸目前的做法。新的外觀寫在設計稿自己的 CSS 裡，共用元件的新外觀也一樣。每個新的外觀都是提案（見「提出新的外觀」）。
- 目前的外觀也做成設計稿裡的一個版本，讓使用者用按鈕切換，在同一份設計稿裡比較新舊外觀。
- 範圍以外的東西，仍然使用 `design/shared/components.css` 的樣式。
- 如果新的外觀屬於共用元件，決策要列出每個用到這個元件的畫面（在 `frontend/src/` 裡搜尋 import 它的地方），並寫明實作時要替所有畫面修改這個元件，還是只替重新設計的畫面新增一個 variant。

## 在設計稿裡使用 App 的樣式

`design/shared/components.css` 是從 `frontend/src` 編譯出來的前端真實樣式，包含寫成 CSS custom property 的 design token（來自 `frontend/src/styles/`）、基本樣式，以及設計稿會用到的共用元件的樣式。每份設計稿都要在自己的樣式之前，用 `<link rel="stylesheet" href="shared/components.css" />` 載入它。

開始製作或修改設計稿之前，先重新產生這個檔案，讓它和你分支上的前端一致：

```bash
docker compose -f compose.dev.yaml --progress quiet run --rm --no-deps \
  -v "$PWD/design:/design" \
  -v "$PWD/.agents/skills/product-designer/scripts:/scripts:ro" \
  --entrypoint node frontend /scripts/build-draft-css.mjs
```

這個指令會在前端的 dev image 裡執行本 skill 的 `scripts/build-draft-css.mjs`，並從 `.env` 讀取 `DOCKER_USERNAME`。

- `components.css` 包含哪些共用元件，列在 script 的 `COMPONENTS`。設計稿需要的共用元件不在裡面時，把那個元件，以及它會 render 的其他共用元件，都加進 `COMPONENTS`，再重新產生一次。
- 把重新產生的 `components.css` 和設計稿一起 commit。

畫共用元件時，照抄它的 `.tsx` 會 render 出來的 DOM：

- 來自 `.module.scss` 的 class，前面要加上元件的名稱，例如 `Button_main Button_primary_fill Button_l` 或 `LabeledInput_main`。詳細說明見 `design/shared/README.md`。
- 元件用 JavaScript 切換的狀態 class，例如 `LabeledInput_focused`，由設計稿自己的 script 切換。

## 檢查設計稿

絕對不要評斷你沒有看過的設計。給使用者看設計稿之前，以及每次重新設計之後，都依序做以下的事：

1. 用 `impeccable` 檢查 render 出來的設計稿，並修好找到的問題。
2. 截圖並讀過圖片。
3. 用截圖逐項比對「檢查清單」。
4. 修好沒有通過的項目，再從第 2 步重新截圖，直到每一項都通過，而且你找不到其他想改的地方。

### 用 `impeccable` 檢查設計稿

對 render 出來的設計稿執行 `impeccable` 的 `context`、`critique` 與 `polish`：

- `context` 在每個 session 只執行一次。
- `critique` 與 `polish` 照 `impeccable` 目前版本的 reference 檔執行。
- 如果沒有 `impeccable` skill，就告訴使用者這次跳過了這項檢查。

### 截圖

用 headless Chrome 截下設計稿的 device board，再讀產生的 PNG：

```bash
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --hide-scrollbars \
  --window-size=1440,2500 --virtual-time-budget=5000 \
  --screenshot=<scratchpad>/<feature-name>-board.png "file://$PWD/design/<feature-name>.html"
```

視窗是 1440px 寬時，手機與平板的 frame 會排在同一列，筆電的 frame 以 1:1 的大小排在下面。如果圖片裡沒有完整顯示每個 frame，不要加高視窗，因為圖片太高時，你讀到的圖會被縮小，看不清楚小字與對齊。改成在網址加上 `?device=` 分批截圖，例如先截 `?device=phone,tablet,laptop`，再截 `?device=phone-landscape,laptop-short`。

各個 frame 顯示的畫面如下：

<!-- prettier-ignore -->
| Frame | 大小 | 前台顯示的版面 | 輸入方式 |
| --- | --- | --- | --- |
| `phone` | 390×844 | 窄版 | 觸控 |
| `tablet` | 768×1024 | 寬版，側邊欄收合成圖示列 | 觸控 |
| `laptop` | 1280×800 | 寬版，側邊欄展開 | 滑鼠 |
| `phone-landscape`（有列出時） | 844×390 | 窄版，畫面很矮 | 觸控 |
| `laptop-short`（有列出時） | 1280×450 | 窄版 | 滑鼠 |

後台的畫面在 `phone` 與 `tablet` 裡，導覽會在上方。

有些寬度沒有任何 frame 會顯示，所以接著在網址加上 `?bare`，用以下幾種 `--window-size` 各截一張圖。`?bare` 會依視窗大小顯示畫面本身，沒有 device board。

- `600,900`：最窄的寬版。這時側邊欄收合成圖示列，留給內容的寬度最少（536px）。
- `960,900`：側邊欄展開成 230px，留給內容的寬度大約是 730px。
- `800,900`：後台的畫面用這個寬度代替上面兩個。這時剛超過 780px 的分界，216px 的側邊欄留給內容的寬度大約是 580px。

截圖時注意以下幾點：

- Headless Chrome 回報的輸入方式是滑鼠，所以在 `?bare` 的截圖裡，畫面是使用滑鼠時的樣子。
- 要看使用觸控時的樣子，或用窄版的寬度截圖時，在網址加上 `&input=touch`。
- Headless Chrome 的頁面最窄是 500px，所以 `?bare` 的截圖不能比 500px 窄。
- 判斷某種裝置會顯示什麼時，只能看輸入方式和那種裝置相同的 frame 或截圖。
- Headless Chrome 的頁面大約比視窗矮 90px，所以 `?bare` 的截圖只有寬度有參考價值。
- 要截其他狀態或版本時，照 `design/shared/README.md` 把 attribute 加進網址，例如 `?data-state=empty`。

Frame 的高度固定是裝置的高度，內容在 frame 裡面捲動。要看捲動之後才會出現的內容時，照以下步驟做，不要改用加高視窗的 `?bare` 截圖，因為視窗加高之後，窄版可能會變成寬版：

1. 用 Claude in Chrome 打開 `https://local.taigu.tw/design/<feature-name>.html`，不要加 `?bare`。
2. 在要看的 frame 裡捲動，直到出現要看的內容。
3. 截圖。

### 檢查清單

- 打開畫面時，最先注意到的是最重要的數字或操作。
- 設計稿上的每一句文案，都寫了 Taigu 的使用者從畫面上看不出來的事。圖說、空畫面、錯誤訊息、toast 與 tooltip 也要檢查。
- 同一個東西在每個地方都用同一個詞。
- 元素對齊同樣的邊線，間距有一致的規律，同類元素的圓角、粗細與大小相同。
- 設計稿看起來和 app 的其他部分一致：
  - 載入了 `design/shared/components.css`。
  - App 裡有共用元件可以用的元素，都使用那個元件的 class。
  - 設計稿自己的 CSS，顏色、字級、圓角與陰影都符合「用 App 的真實樣式」。
  - `grep -nE '#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(' design/<feature-name>.html` 找到的顏色，都屬於 plan 的決策或「做法」提出的新外觀。
- 在電腦的視窗打開設計稿，不用開啟瀏覽器的開發者工具，就能並排看到這次設計的每種裝置，而且每個 frame 都顯示那種裝置會看到的樣子。`grep -nE '\((any-)?(hover|pointer)' design/<feature-name>.html` 找不到任何結果。
- 在每個 frame 與每張 `?bare` 截圖裡，內容都沒有超出範圍、意外被截斷，或需要橫向捲動。在 `phone` 裡，沒有任何一行文字以標點符號開頭，或只有一個字。
- 這次設計沒有改變的元素都是灰色方塊，每一頁的背景、導覽與標題列的外框，以及放內容的卡片，都和 app 相同。
- 寬版善用多出來的寬度，不是把窄版拉寬。每行文字的長度適合閱讀，而且支援滑鼠與鍵盤：有 hover 與 focus 的樣式，也沒有任何操作只能靠滑動或長按完成。
- 「畫出每種狀態」列的狀態都設計好了，而且各有自己的文案。
- 顯示價格的畫面，要讓 Taigu 的使用者看得出價格有多新，因為 Free 方案的行情可能是 10 分鐘前的。
- 符合 `ui-guidelines.md` 的每一條規則。

## 文案

文案是設計的一部分，照 `ui-guidelines.md`「文案」一節的規則寫。使用者要求的是文案時，交付的成果就是文案本身。

空畫面、載入中、錯誤與額度用完這幾種狀態，都要有自己的文案，說明發生了什麼事，以及 Taigu 的使用者接下來可以做什麼。
