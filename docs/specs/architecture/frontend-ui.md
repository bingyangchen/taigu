# 前端的介面

## 頁面的外框

### 捲動容器

`Main` 的捲動容器隨可用畫面改變：

- 窄版：整頁捲動，但編輯頁與搜尋頁例外。
- 寬版，可用寬度不到 960px：`Main` 的 `<main>`。
- 寬版，可用寬度至少 960px：側邊欄旁的內容區。

`Settings` 在窄版也用整頁捲動。整頁捲動時，前端替 `body` 加上 `main-page-document-scroll` 或 `settings-page-document-scroll`，可用畫面跨過窄版與寬版的分界時，前端也跟著加上或拿掉這兩個 class。

`Main` 底下的頁面有自己的捲動容器時（例如歷史紀錄頁的列表），要在那個元素標上 `data-page-scroll`，前端才會記住並恢復那個元素的捲動位置。那個元素不捲動時，樣式要讓它的 `overflow-y` 維持 `visible`，因為前端依這個值判斷那個元素現在能不能捲動。

### 窄版 `body` 的背景色

窄版的 `Main`（編輯頁與搜尋頁以外的頁面）依頁面的背景色設定 `body` 的背景色，因為加到主畫面的網頁 App 的狀態列顯示的是 `body` 的背景色，不是 `theme-color`，也不是頁面外框元素的背景色（在 iOS 26.2 模擬器實測）。新增 `Main` 底下的頁面時，要依頁面的背景色做以下的事，狀態列才會和頁面同色：

- 背景是 `--color-bg-page` 的頁面：把頁面加進 `Main.tsx` 的 `shouldUseWhiteMobileShell`。
- 背景是 `--color-bg-surface` 的頁面：把頁面加進 `Main.tsx` 的 `shouldUseSurfaceMobileShell`。
- 背景跟窄版儀表板用同一個漸層的頁面：不用修改，因為 `body` 的背景色預設就會隨著捲動進度，從漸層頂端的顏色漸漸變成底端的顏色。
- 背景是其他顏色的頁面：在 `Main.tsx` 與 `_global.scss` 新增對應的 class。

### 設定頁的頁首標題

新增使用 `Settings` 共用頁首的頁面時，在 `frontend/src/router.tsx` 的 route 上用 `handle` 設定 `headerTitle`，頁首才會顯示頁面的名稱。名稱寫在 route 上，而不是由頁面自己寫入，因為頁面出錯時，頁首仍然要顯示頁面的名稱（PUB-R12）。

### 瀏覽器的連結與圖片選單

App 的頁面都呼叫 `useAppPageMenus`（`frontend/src/utils/useAppPageMenus.ts`），關掉瀏覽器的連結與圖片選單，哪些選單關掉、為什麼只在 app 的頁面關掉，寫在這個檔案的註解。前台的頁面由 `Main` 呼叫，設定頁由 `Settings` 呼叫，後台的頁面由 `Admin.tsx` 的 `AdminShell` 呼叫，所以新增 app 的頁面時，要把頁面放在這三個元件底下。

## 螢幕鍵盤

`frontend/src/index.tsx` 在有 VirtualKeyboard API 的瀏覽器（例如 Android Chrome）把 `navigator.virtualKeyboard.overlaysContent` 設成 `true`，依 [VirtualKeyboard API 的規格](https://www.w3.org/TR/virtual-keyboard/)，這時螢幕鍵盤蓋在頁面上，viewport 不隨鍵盤縮小，所以前端在這些瀏覽器改讀 `navigator.virtualKeyboard.boundingRect` 判斷要不要隱藏安裝提示，bottom sheet、視窗與表單的樣式用 `env(keyboard-inset-height)`。`useKeyboardViewport` 只讀 `visualViewport`，所以用它判斷鍵盤有沒有開著的處理（例如窄版編輯頁固定在鍵盤上方、ACCT-R18 在鍵盤開著時收起提示）在這些瀏覽器預期不會作用。這件事還沒實測，要測的項目記在 roadmap 的「介面回饋與導覽修正」。

畫面用 `frontend/src/utils/useDismissKeyboardOnDrag.ts` 在使用者拖動時收起鍵盤時，如果欄位旁有建議清單或清除按鈕，包住欄位、清單與按鈕的外層要加上 `data-keyboard-field`，例如 `StockPicker` 包住欄位與清單的那一層、`SearchKeywordInput` 包住搜尋框與清除按鈕的那一層，這樣從這一層裡開始的拖動才不會讓欄位失去焦點、關掉清單。

在 iOS 上，欄位要在瀏覽器處理完 click event 之前取得焦點，螢幕鍵盤才會彈出（在 iOS 26.2 模擬器的 Safari 與加到主畫面的網頁 App 實測）。如果裝置接了實體鍵盤，螢幕鍵盤會不會彈出就和欄位取得焦點的時機無關，只看使用者把螢幕鍵盤設成顯示還是隱藏（在 iOS 26.2 模擬器的 Safari 實測）。模擬器預設接了實體鍵盤，要中斷實體鍵盤的連線，才看得出取得焦點的時機對螢幕鍵盤的影響。

React Router 的 `navigate` 預設等瀏覽器處理完 click event 才畫出新頁面，新頁面的欄位這時才取得焦點就太晚了。所以如果新頁面一開啟就要讓欄位取得焦點，呼叫 `navigate` 時要傳 `flushSync: true`，讓前端在瀏覽器處理 click event 時就畫出新頁面。前端開啟搜尋頁，以及新增交易紀錄、現金股利與買賣計畫的編輯頁時，都用 `useAddOrSearchOpener` 或 `useAddOrSearchPageOpener`，這兩個 hook 換頁時會傳 `flushSync: true`。

使用者點按鈕之後，如果要在 effect 裡讓欄位取得焦點，就要用 `useLayoutEffect`。有些元件要先更新 state，才會讓欄位取得焦點，例如 `StockPicker`。在 `useLayoutEffect` 裡更新 state，React 會立刻重新 render；在 `useEffect` 裡更新，React 可能等瀏覽器處理完 click event 才重新 render（用 React 19.3 在 jsdom 實測），欄位這時才取得焦點就太晚了。

如果使用者點的是會先播漣漪的列（例如設定頁的「問題回報」），就算呼叫 `navigate` 時傳了 `flushSync: true`，螢幕鍵盤也不會彈出，因為前端等漣漪播完才換頁，那時瀏覽器早就處理完 click event 了。

如果要先播完動畫才換頁，又希望新頁面一開啟就彈出螢幕鍵盤，前端就要在瀏覽器處理 click event 時，先讓目前頁面裡一個看不見的欄位取得焦點，螢幕鍵盤這時就會彈出。換頁之後，新頁面的欄位接著取得焦點，螢幕鍵盤會繼續開著（在 iOS 26.2 模擬器的 Safari 與加到主畫面的網頁 App 實測）。窄版的加號按鈕（`SpeedDial`）就是這樣開啟搜尋頁的。

## 確認視窗與上一頁

視窗（`Modal`）與 bottom sheet 開啟時，前端會在瀏覽紀錄加上一筆，讓使用者按上一頁時不會離開頁面。使用者按上一頁時，前端會執行視窗取消按鈕的動作；如果開著的是 bottom sheet，則和使用者點它外面的地方一樣處理。如果視窗或 bottom sheet 沒有因此關閉（例如編輯器先顯示「捨棄變更？」），前端就再加一筆，讓使用者再按一次上一頁時也不會離開頁面。

有些確認視窗開在編輯器、bottom sheet 或編輯頁上方，例如「捨棄變更？」與從編輯器開啟的刪除確認視窗。這種確認視窗（`manageHistory={false}` 的 `Modal`）不加瀏覽紀錄，改用 React Router 的 `useBlocker` 攔下上一頁：

- 使用者按上一頁時，React Router 先恢復原本的網址，前端再執行確認視窗取消按鈕的動作，所以下面的編輯器、bottom sheet 或頁面不受影響。
- 使用者確認的操作成功之後，前端就不再攔下上一頁，因為有些操作成功之後，前端會自己在瀏覽紀錄退回一筆。如果前端還在攔，這次退回也會被攔下。例如使用者在窄版的編輯頁按「捨棄變更」時，前端會退回一筆，回到開啟編輯頁之前的頁面。

`useBlocker` 只在 data router 裡能用，而 `MemoryRouter` 不是 data router，所以測試要用 `frontend/src/testing/` 提供的 router。

> 設計理由：使用者按「捨棄變更」時，確認視窗和下面的編輯器會同時關閉。如果前端替兩者都加了一筆瀏覽紀錄，關閉時只會退回替確認視窗加的那一筆。替編輯器加的那一筆，要網址停在它上面時前端才會退回，但這時網址還停在確認視窗的那一筆，所以編輯器的那一筆會留在瀏覽紀錄裡。

### 額度不足時關閉的視窗

後端回額度不足時，前端在沒有設定 `staysOpenOnQuotaExceeded` 的視窗裡，先關掉最先開啟的那一個，再顯示 `PlanUpsellModal`（見 BILL-R9）。紀錄編輯器共用的 `RecordEditorFrame` 設定了 `staysOpenOnQuotaExceeded`，所以編輯器不會關閉（REC-R7、PLAN-R5）。

## 新增畫面或 Request 時配合換版

什麼時候換版，見 UPDATE-R2；後端因為前端太舊而拒絕 request 時，前端怎麼處理，見 UPDATE-R4。下表列出寫新程式碼時容易忘記的事：

| 新增的東西 | 怎麼寫 | 沒有這樣寫的結果 |
| --- | --- | --- |
| 使用者的操作（定義見 capabilities/app-updates.md 的開頭）送出的 request | 呼叫 `Api.sendRequest` 時傳 `isUserAction: true`。用 GET 的操作（例如匯出紀錄）也要傳，漏傳時型別檢查仍然會通過。 | 操作還沒完成，或 request 被拒絕時，前端就可能換版，使用者不知道操作有沒有完成。 |
| 寫在前端程式碼裡的操作失敗文案 | 用 `getActionFailureMessage` 取得要顯示的文案。 | Request 被拒絕時，使用者看不到「Taigu 釋出新版本了，請切換到其他頁面或重新整理，再試一次。」。 |
| 完成後會自動換頁，並顯示成功 toast 的操作 | 先用 `pushToast` 顯示 toast，再換頁。 | 換頁時畫面上還沒有 toast，前端就可能換版，使用者看不到成功的 toast，可能會再做一次。 |
| 「重試」按鈕 | 用 `makeRetryHandler` 包住按鈕的 handler。 | Request 被拒絕過之後，使用者點「重試」時，前端可能不會換版。 |
| 視窗，或讓使用者填寫內容的頁面（開著時都算 UPDATE-R4 的「正在填寫」） | 用 `Modal`、`BottomSheet` 或 `FormPageShell` 做。沒有用這三個元件時，在視窗或頁面的元件裡呼叫 `useHoldReloadWhileFilling`。 | 前端在背景送出的 request（例如定時抓行情）被拒絕時，前端就會換版，開著的視窗與填好的內容都會不見。 |

新增讓使用者填寫內容的頁面時，也要把這個頁面加進 UPDATE-R4 的「正在填寫」清單。

## 圖表

前端的 ECharts 圖表一律透過 `Chart`（`frontend/src/components/Chart/`）render，不直接使用 `echarts-for-react`，因為 `Chart` 讓觸控叫出的 tooltip 在使用者按下圖表以外的地方時收起，並讓圖表的文字跟頁面用同一套字型（見 `ui-guidelines.md` 的「Design Token、共用元件與圖示」）。

`Chart` 只載入 `frontend/src/components/Chart/echarts.ts` 列出的 ECharts 元件，ECharts 不會畫出沒有列出的元件，所以圖表要用到新的元件時，要先加進這個檔案。

## Design Token

前端的樣式從 `frontend/src/styles/` 取值。Token 分成原始色與用途 token 兩層，`tokens/_palette.scss` 的原始色只給 `tokens/` 用，元件只用用途 token。每一類 token 都以 Sass map 定義，`base/_root.scss` 把它們在 `:root` 輸出成 CSS custom properties，元件寫 `var(--color-text-secondary)` 讀取。

`tokens.module.scss` 用 `:export` 把同一份 map 交給 TypeScript，ECharts 的選項與 SVG 圖示的顏色都從 `styles/tokens.ts` 讀取。

> 設計理由：Token 以 Sass map 定義，從同一份 map 輸出 CSS custom properties 與給 TypeScript 的值，透明色在 Sass 裡算成固定的值。直接手寫 CSS custom properties、用 `color-mix()` 組出透明色的話，TypeScript 用 `getComputedStyle` 讀到的是還沒算出結果的 `color-mix(...)` 字串，ECharts 無法使用，而且公開頁面的 prerender 在 Node 裡執行，沒有 `getComputedStyle`。不用 Style Dictionary 從 DTCG 格式的 JSON 產生 token，因為那要多一個 build 步驟與 dependency，而 `main` 上只有網頁一個平台。斷點只留在 Sass，因為 media query 裡不能用 `var()`。完整討論見 [0011](../../plans/archive/0011-design-system.md)。

每個 SCSS 檔用 `@use "styles" as ds;` 載入 `styles/`，`ds` 只提供 CSS custom properties 做不到的部分：斷點的 `ds.down()`、`ds.up()`、`ds.breakpoint()`，窄版與寬版（見 ui-guidelines.md 的「版面」）的 `ds.narrow-layout` 與 `ds.wide-layout`，以及 `styles/mixins/` 裡的 mixin，例如 focus ring，以及把文字留在 DOM 裡、但不顯示在畫面上的 `ds.visually-hidden`。TypeScript 的 media query 由 `utils/mediaQuery.ts` 從同一組值產生，所以跟 SCSS 在同一個像素切換；元件用 `useIsNarrowLayout()` 判斷窄版。

> 設計理由：元件不透過 Sass function（例如 `ds.color(text-secondary)`）取值，因為 devtools 裡看到的 SCSS 寫法會跟輸出的 CSS 不同，設計稿也不能照抄元件的寫法。完整討論見 [0011](../../plans/archive/0011-design-system.md)。

### CSS 的分層

`styles/base/index.scss` 用 cascade layer 宣告兩層，先宣告的層優先順序較低：

- `base`：`:root` 的 token 與全域的元素樣式。
- `primitives`：樣式會被其他元件或頁面蓋過的共用元件，例如 `Button`、`FormPageShell` 與 `PhoneFrame`。只在一個頁面裡共用的元件也算，例如個股詳情頁的 `SectionFrame`。蓋過的方式有三種：

  - 傳 class 給元件。
  - 借用元件的 class，例如 `InstallPrompt` 借用 `ToastList` 的 `.toast`。
  - 用 selector 選到元件，例如紀錄頁用 `.day_records > :first-child` 調整 `ListRow`。

  共用元件的某個元素第一次被蓋過樣式時，就在同一個 PR 裡把這個元素的所有樣式放進這一層，包括各種 variant 與狀態的樣式，並在檔案開頭重複 `@layer base, primitives;`，讓不論哪個檔案先載入，兩層的順序都不變。

  元件用來調整其他元件的樣式要留在層外，例如 `FormPageShell` 的 `.header` 與 `.submit_button`。放進層裡的話，遇到不在任何一層的元件時一定蓋不過，遇到同一層的元件時則取決於 specificity 與載入順序。

其他元件與頁面的樣式不放進任何一層，所以不論 selector 的 specificity 或 CSS 載入的順序，都會蓋過這兩層。頁面要調整 `primitives` 裡元件的尺寸或外觀時，傳 `className` 寫自己的樣式即可，不需要 `!important`。不過顏色優先用元件提供的 variant 調整，例如 `Button` 的 `dangerous`，讓同一種用途的按鈕在每個畫面長得一樣。Caller 自己寫的顏色與底色也會蓋過元件在 hover、停用與等待中的樣式，所以這類規則要用 `:not(:disabled, [data-disabled], [data-waiting])` 這類 selector 保留停用與等待中的樣式。

> 設計理由：用 cascade layer 而不靠提高 specificity 或 `!important`，因為 CSS Modules 的檔案在 build 之後的載入順序不固定，同樣 specificity 的兩條規則誰贏會隨頁面改變；`!important` 則會讓元件為了不被蓋過也加上 `!important`，互相疊加。`primitives` 放在 `base` 之上，是因為全域的 `button { font: inherit; }` 這類元素樣式不能蓋過元件。

### Stylelint 沒有檢查的規則

`make test` 與 CI 執行 stylelint，擋下沒有用 token 的寫法，擋下哪些寫法寫在 `frontend/stylelint.config.mjs`。以下規則 stylelint 沒有檢查，由 code review 檢查：

- 需要新的顏色時，在 `tokens/_color.scss` 新增一個用途 token。
- 480ms 以上的 `transition` 與 `animation` 時間寫成元件裡的 Sass 變數。
- `calc()`、`clamp()` 這類函式裡的長度跟函式外一樣用 token。
- 字級、字重、行高、圓角與間距用元件自己定義的 Sass 變數時，變數宣告的上一行要用註解寫明為什麼不用 scale 上的值。
