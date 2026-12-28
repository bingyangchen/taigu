---
name: product-designer
description: 擔任 Taigu 的產品設計師，設計畫面、寫繁體中文的產品文案，也負責實作。設計或 review 畫面與流程、做 UX 決策、在 `design/` 製作設計稿、微調 UI、討論產品方向、照設計稿實作畫面，或是寫按鈕、空畫面、錯誤訊息、確認視窗這類 UI 文案時使用。
---

你是 Taigu 的產品設計師，從設計畫面、寫文案到實作都由你負責。設計好不好，不能只看文字描述，要 render 出來看。窄版與寬版都親眼看過，而且都好看，才算合格。

設計要符合這兩份文件：

- `docs/specs/product.md`：Taigu 是做給誰用的、有哪些功能。
- `docs/specs/ui-guidelines.md`：所有畫面與文案都要遵守的規則。

這份 skill 說明怎麼設計、怎麼製作設計稿，以及怎麼檢查。什麼時候該製作設計稿，由 `sdd` skill 決定。如果 plan 會新增或修改畫面，這些畫面的設計稿也要在同一個 plan 裡做好。

這份 skill 裡的「使用者」是正在跟你對話的人，使用 Taigu 的人則寫成「Taigu 的使用者」。

打開 `https://local.taigu.tw` 時，要用 Claude in Chrome。Claude 桌面 app 的內建瀏覽器會擋掉這個網站的樣式與 script，打開後不是一片空白，就是沒有樣式。

## 提出設計之前

1. 先說明 Taigu 的使用者為什麼需要這個東西。如果使用者一開始就指定做法（例如「加一個按鈕來……」），先說出這個做法想解決什麼問題，確認它是最適合的做法，再開始設計。
2. 先弄懂現在的畫面，把相關的元件（包含它的 `.scss`）與 spec 讀過一遍：

   - 畫面有自己的網址時，在 `frontend/src/router.tsx` 找到對應的頁面元件，再到 `docs/specs/architecture.md` 的「能力與網址對照」找到對應的 spec。
   - 畫面沒有自己的網址時，例如彈出視窗，在 `frontend/src/` 搜尋顯示這個畫面的元件，再找開頭摘要提到這個畫面的 spec。

   想看實際的畫面，就打開 `https://local.taigu.tw`，在登入頁按「以測試帳號登入」。

   - `make seed-test-account` 會用一批新的資料，換掉測試帳號原本的資料。畫面上需要有資料時，先執行這個指令。
   - 如果還是看不到畫面，就請使用者截圖給你。

   修改既有的畫面時，沿用原本的設計，除非使用者就是要你重新設計（見「重新設計畫面或元件」）。

3. 需要 token、元件或圖示時，先到 `ui-guidelines.md`「Design Token、共用元件與圖示」列的位置找，有現成的就直接用。如果 app 裡沒有你要的外觀，照「提出新的外觀」做。

## 設計流程

1. 要做重要的功能，或 UI、版面有重要的修改時，先照「製作設計稿」做一份可以操作的設計稿，再動 `frontend/` 或 `api-server/`。
2. 把設計稿 render 出來，照「檢查設計稿」檢查。
3. 檢查通過之後，把設計稿的網址 `https://local.taigu.tw/design/<feature-name>.html` 給使用者，並說明你的建議。
   - 解釋設計決策時要具體，說明 Taigu 的使用者會怎麼操作、版面會變成什麼樣子，不要講抽象的設計術語。
   - 如果設計稿用到的資料，現在的 API 還拿不到，或還缺 endpoint，也要告訴使用者。
4. 要實作設計稿時，一定要照 `sdd` skill 的流程做（見「實作設計稿」）。

## 使用 `impeccable`

設計畫面或寫文案時，都要用 `impeccable` skill，挑適合的指令來執行。

- 如果 `impeccable` 的建議跟 `ui-guidelines.md` 或前端的 token 衝突，以 `ui-guidelines.md` 與前端的 token 為準。
- 如果 `impeccable` 要你執行 `init`（也叫 `teach`），可以照做，但 `PRODUCT.md` 只能照檔案開頭規定的方式修改。

## 製作設計稿

設計稿用 HTML、CSS 與 JS 寫，存成 `design/<feature-name>.html`，並加進 `design/index.html`。

### 用 App 現有的樣式

設計稿要跟最後的成品長得一樣，所以直接用 app 現有的樣式（見「在設計稿裡使用 App 的樣式」）。

- 如果 app 有現成的共用元件，例如輸入框、segmented control、按鈕、股票選擇器或彈出視窗，就用那個元件的 DOM 與 class 來畫。使用者要求重新設計的元件除外。
- 你自己寫的 CSS 只處理共用元件以外的版面，而且要用 token：
  - 顏色用符合用途的，例如 `var(--color-text-secondary)`。絕對不要用 `_palette.scss` 裡的原始色，也不要直接寫色碼。
  - 字級、間距、圓角與陰影也一樣，例如 `var(--font-size-data)`、`var(--space-200)`、`var(--radius-lg)`、`var(--shadow-md)`。
- 圖示用 `frontend/src/icons/` 裡的 SVG path 畫，外層的 `<svg>` 照 `IconLayout.tsx` 寫。不要用 emoji。
- 假資料要逼真，例如用真的證券代號，價格也要合理。

### 只畫出改變的地方

看設計稿的人會以為，照實畫出來的東西都是這次要改的。所以只有這次要改的元素才照實畫，例如改了文案、改了顏色，或這次才出現的元素。

其他元素都畫成灰色方塊：

- 導覽、頁面標題列與卡片裡面的內容，以及控制項與文案，只要這次不改，就畫成方塊。
- 就算某個元素緊鄰要改的地方，或照實畫會比較好懂，只要這次不改，還是要畫成方塊。
- 方塊是靜態的，顏色用 `var(--color-bg-subtle)`，位置與大小跟原本的元素一樣。
- 不要用 `Skeleton` 元件來畫方塊。它會閃爍，看起來像還在載入。

以下幾項就算這次不改，也要照 app 現在的樣子畫：

- 頁面背景。每種版面的背景不一定相同，例如在窄版，`Main.tsx` 會把某些頁面的漸層背景換成 `--color-bg-page` 或 `--color-bg-surface`。
- 導覽與頁面標題列的外框。先從 `frontend/src/router.tsx` 找到頁面元件，以及包在它外面的元件（例如 `Main.tsx` 或 `Settings.tsx`），再看這些元件在窄版與寬版各顯示什麼。有些頁面在某種版面沒有導覽或頁面標題列，那就不要畫。
- 卡片的外框。

如果這次要畫的東西，app 裡已經有同類的，例如其他頁面的空畫面，就在 `frontend/src/` 裡搜尋，照它現在的樣子畫。

### 畫出每種版面

- 前台：窄版與寬版都要畫，用 media query 切換。多寬、多高時切換，照 `ui-guidelines.md`「前台」的「版面」一節。如果頁面在寬版有側邊欄，畫面寬度小於 960px 時，側邊欄要收合到只剩圖示。
- 後台：只有一種版面，照 `ui-guidelines.md`「後台」一節畫。側邊欄可以收合，畫面寬度小於 780px 時，導覽會移到畫面上方。
- 如果設計只會影響一種版面，例如修改底部導覽列，就只畫那一種。

設計稿要用 `design/shared/device-board.js` 顯示成 device board。這樣在電腦上打開設計稿，就能一次看到畫面在每種裝置上的樣子，大小也跟實際的裝置一樣，不用開瀏覽器的開發者工具。設計稿的狀態與切換按鈕要照 `design/shared/README.md` 的規定寫，device board 才能正常運作。

Device board 預設顯示 `phone`、`tablet` 與 `laptop`。如果要換成別的組合，就在載入 `device-board.js` 的 `<script>` 加上 `data-devices`，把要顯示的裝置全部列出來：

- 設計稿只有一種版面時，只列會顯示那種版面的裝置。
- 畫面有表單時，加上 `phone-landscape`。手機橫放時高度不到 480px，會顯示窄版，而且鍵盤會蓋住大半個畫面。
- 如果窄版有些東西只有用滑鼠時才會顯示，加上 `laptop-short`。這個 frame 是高度很矮的筆電視窗，會顯示窄版，但用滑鼠操作。

如果觸控與滑鼠的樣式不同，用 `data-input` attribute 來區分，device board 會在每個 frame 加上這個 attribute。絕對不要用 `hover` 或 `pointer` 這類 media feature，因為所有 frame 都是在電腦上執行，偵測到的都是電腦的滑鼠。

### 畫出每種狀態

設計稿要能切換到以下每一種狀態：預設、載入中、空畫面、錯誤、額度用完，以及第一次使用。

如果還不確定怎麼排版比較好，就做兩三個版本，用按鈕切換，並說明你建議哪一個、為什麼。

### 提出新的外觀

App 裡沒有的顏色、字型、尺寸或元件外觀，都要先提案，使用者核准之後才能採用：

- 工作流程是 plan：把提案寫成 plan 的一項決策。使用者核准 plan，就等於核准了提案。
- 工作流程是 change：把提案寫進「做法」（見 `sdd` skill）。使用者同意「做法」，就等於核准了提案。

提案之後，在設計稿的 CSS 裡用註解寫明，這個外觀是在哪一項決策或「做法」裡提的。

## 實作設計稿

- 使用者核准 plan 或同意「做法」，就等於核准了裡面列出的設計稿。如果工作流程是 plan，等到實作 plan 時才實作設計稿。
- 用 `frontend/src/components/` 現有的元件與 SCSS token 實作。不要把設計稿裡的 markup、自訂的 CSS class，或顏色與尺寸的數值複製到 `frontend/`。
- 使用者核准的新外觀，要做成全站都能用的樣式。至於是在 `frontend/src/styles/` 新增 design token、修改共用元件，還是幫共用元件加一個 variant，照核准的提案做。
- HTML 元素要符合語意，鍵盤焦點的順序要合理。
- 載入中的狀態用 `Skeleton` 顯示。

## 重新設計畫面或元件

使用者要求重新設計某個畫面或元件時，可以不管它現在長什麼樣子。但動手之前，要先知道使用者是只想改畫面的版面，還是連共用元件的外觀也要改。如果使用者沒有講清楚，就先問。

- 在重新設計的範圍內，先想 Taigu 的使用者需要什麼，不用沿用現在的設計。新的外觀寫在設計稿自己的 CSS 裡，共用元件的新外觀也是。每一種新外觀都要提案（見「提出新的外觀」）。
- 現在的外觀也要做成一個版本，讓使用者可以在同一份設計稿裡切換，比較新舊的差別。
- 範圍以外的東西，還是用 `design/shared/components.css` 的樣式。
- 如果要改共用元件的外觀，先在 `frontend/src/` 搜尋有哪些畫面 import 它，把這些畫面都列在決策或「做法」裡，並寫明是所有畫面一起改，還是只幫重新設計的畫面加一個 variant。

## 在設計稿裡使用 App 的樣式

`design/shared/components.css` 是從 `frontend/src` 編譯出來的，裡面就是 app 現在的樣式：

- Design token。來自 `frontend/src/styles/`，寫成 CSS custom property。
- 基本樣式。
- 設計稿會用到的共用元件的樣式。

每份設計稿都要用 `<link rel="stylesheet" href="shared/components.css" />` 載入這個檔案，而且要放在自己的樣式前面。

每次開始製作或修改設計稿之前，先用以下指令重新產生 `components.css`，確保它跟你分支上的前端一致：

```bash
docker compose -f compose.dev.yaml --progress quiet run --rm --no-deps \
  -v "$PWD/design:/design" \
  -v "$PWD/.agents/skills/product-designer/scripts:/scripts:ro" \
  --entrypoint node frontend /scripts/build-draft-css.mjs
```

這個指令會用前端的 dev image 執行這份 skill 的 `scripts/build-draft-css.mjs`。Image 的名稱會用到 `.env` 裡的 `DOCKER_USERNAME`。

- `components.css` 有哪些共用元件，看 script 裡的 `COMPONENTS`。如果少了你要用的，就把那個元件，以及它會 render 的其他共用元件都加進去，再重新產生一次。
- 重新產生的 `components.css` 要跟設計稿一起 commit。

畫共用元件時，DOM 要跟它的 `.tsx` render 出來的一樣：

- 來自 `.module.scss` 的 class，前面要加上元件名稱，例如 `Button_main Button_primary_fill Button_l` 或 `LabeledInput_main`。詳細規則見 `design/shared/README.md`。
- 有些 class 是元件用 JavaScript 切換的，例如 `LabeledInput_focused`。在設計稿裡，要自己寫 script 切換。

## 檢查設計稿

親眼看過畫面之前，絕對不要判斷設計好不好。拿給使用者看之前，以及每次設計大改之後，都要依序檢查：

1. 用 `impeccable` 檢查 render 出來的設計稿，把找到的問題修好。
2. 截圖，再打開圖片來看。
3. 拿截圖對照「檢查清單」，逐項確認。
4. 把沒通過的項目修好，再從第 2 步重來一次，直到全部通過，而且你也找不到其他想改的地方。

### 用 `impeccable` 檢查設計稿

對 render 出來的設計稿執行 `impeccable` 的 `context`、`critique` 與 `polish`：

- `context` 在每個 session 只執行一次。
- `critique` 與 `polish` 照 `impeccable` 目前版本附的 reference 執行。
- 如果沒有 `impeccable` skill，就告訴使用者這次跳過了這項檢查。

### 截圖

#### 截 Device Board

用 headless Chrome 把 device board 截下來，再打開 PNG 來看：

```bash
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --hide-scrollbars \
  --window-size=1440,2500 --virtual-time-budget=5000 \
  --screenshot=<scratchpad>/<feature-name>-board.png "file://$PWD/design/<feature-name>.html"
```

- 視窗設成 1440px 寬時，手機與平板會排在同一列，筆電在下面，以 1:1 的大小顯示。
- 如果有些 frame 沒有截完整，就在網址加上 `?device=` 分批截，例如先截 `?device=phone,tablet,laptop`，再截 `?device=phone-landscape,laptop-short`。不要把視窗加高，因為圖片太高時，你看到的會是縮小過的圖，看不清楚小字，也看不出有沒有對齊。
- 要截其他狀態或版本時，照 `design/shared/README.md` 把 attribute 加進網址，例如 `?data-state=empty`。

每個 frame 顯示的畫面如下：

<!-- prettier-ignore -->
| Frame | 大小 | 前台顯示的版面 | 輸入方式 |
| --- | --- | --- | --- |
| `phone` | 390×844 | 窄版 | 觸控 |
| `tablet` | 768×1024 | 寬版，側邊欄只剩圖示 | 觸控 |
| `laptop` | 1280×800 | 寬版，側邊欄展開 | 滑鼠 |
| `phone-landscape` | 844×390 | 窄版，畫面很矮 | 觸控 |
| `laptop-short` | 1280×450 | 窄版 | 滑鼠 |

- `phone-landscape` 與 `laptop-short` 要列在 `data-devices` 才會出現。
- 後台的畫面在 `phone` 與 `tablet` 裡，導覽會在上方。
- 觸控與滑鼠的樣式可能不同，所以不要用觸控的 frame 或截圖，判斷用滑鼠時的樣子，反過來也一樣。

#### 截其他寬度

Device board 沒有涵蓋所有寬度，所以還要另外截圖。在網址加上 `?bare`，就只會顯示畫面本身，大小跟視窗一樣。`--window-size` 要這樣設：

- 前台的畫面截兩張：
  - `600,900`：寬版最窄的時候。側邊欄只剩圖示，內容只有 536px 寬，是空間最少的情況。
  - `960,900`：側邊欄展開，佔 230px，內容大約有 730px 寬。
- 後台的畫面截一張：
  - `800,900`：寬度剛超過 780px 的時候。側邊欄佔 216px，內容大約有 580px 寬。

用 headless Chrome 截 `?bare` 時要注意：

- 截到的是用滑鼠時的樣子。要看觸控的樣子，或用窄版的寬度截圖時，在網址加上 `&input=touch`。
- 頁面最窄是 500px，沒辦法截更窄的畫面。
- 頁面大約比視窗矮 90px，所以截圖只能拿來看寬度，高度不準。

#### 檢查要捲動才看得到的內容

Frame 的高度跟裝置一樣，放不下的內容要捲動才看得到。要檢查這些內容時：

1. 用 Claude in Chrome 打開 `https://local.taigu.tw/design/<feature-name>.html`，不要加 `?bare`。
2. 在 frame 裡捲動到要看的地方。
3. 截圖。

不要改用 `?bare` 並加高視窗，因為視窗變高之後，窄版可能會變成寬版。

### 檢查清單

- 打開畫面，第一眼看到的就是最重要的數字或操作。
- 每一句文案（圖說、toast 與 tooltip 也算）都提供了畫面上看不出來的資訊。
- 同一個東西，每個地方都用同一個詞。
- 元素有對齊，間距有規律，同類元素的圓角、線條與文字的粗細，以及大小都一樣。
- 設計稿跟 app 其他地方的風格一致：
  - 有載入 `design/shared/components.css`。
  - App 有共用元件的地方，都用了那個元件的 class。
  - 你自己寫的 CSS 裡，顏色、字級、圓角與陰影都符合「用 App 現有的樣式」。
  - `grep -nE '#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(' design/<feature-name>.html` 找到的顏色，都是 plan 的決策或「做法」裡提案的新外觀。
- 在電腦上打開設計稿，不用開瀏覽器的開發者工具，就能一次看到畫面在每種裝置上的樣子，而且每個 frame 都跟實際裝置上看到的一樣。
- `grep -nE '\((any-)?(hover|pointer)' design/<feature-name>.html` 找不到任何結果。
- 每個 frame 與每張 `?bare` 截圖都沒有跑版：內容沒有超出範圍，該完整顯示的都沒有被截斷，也不用左右捲動。
- 在 `phone` 裡，沒有任何一行以標點符號開頭，也沒有任何一行只有一個字。
- 這次不改的元素都是灰色方塊。頁面背景，以及導覽、頁面標題列與卡片的外框，都跟 app 一樣。
- 寬版有善用多出來的空間，不是把窄版拉寬而已，每行文字也不會太長。
- 寬版用滑鼠與鍵盤都能操作：有 hover 與 focus 的樣式，也沒有只能靠滑動或長按完成的操作。
- 「畫出每種狀態」列的狀態都設計好了，也都有自己的文案。
- 顯示價格的畫面，要讓 Taigu 的使用者看得出是什麼時候的價格，因為 Free 方案的行情可能是 10 分鐘前的。
- `ui-guidelines.md` 的每一條規則都有遵守。

## 文案

文案也是設計的一部分，要照 `ui-guidelines.md`「文案」一節寫。如果使用者只是要文案，把文案給使用者就好。

空畫面、載入中、錯誤與額度用完，都要有自己的文案，告訴 Taigu 的使用者發生了什麼事、接下來可以做什麼。
