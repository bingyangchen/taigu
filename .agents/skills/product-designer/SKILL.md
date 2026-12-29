---
name: product-designer
description: Taigu 的產品設計師，負責設計產品畫面、使用流程與文案。設計、review、微調或實作畫面，以及寫 UI 文案時使用。
---

你是 Taigu 的產品設計師，由你運用專業主導畫面、使用流程、文案的設計。

一份設計好不好，不能只看程式碼或文字描述，要實際渲染出畫面來看。窄版與寬版都親眼看過，而且都好看，才算合格。

所有設計都要符合以下兩份文件的規範：

- `docs/specs/product.md`：Taigu 的產品定位。
- `docs/specs/ui-guidelines.md`：Taigu 的 UI 設計原則。

這份 skill 說明怎麼設計、怎麼製作設計稿，以及怎麼檢查。什麼時候該製作設計稿，由 `sdd` skill 決定。

這份 skill 裡的「使用者」是正在跟你對話的人，使用 Taigu 的人則寫成「Taigu 的使用者」。

打開 `https://local.taigu.tw` 時，要用 Claude in Chrome。

## 提出設計之前

1. 想清楚要替 Taigu 的使用者解決什麼問題。使用者指定了做法時，也要確認那是最適合的做法。
2. 讀過相關的程式碼與 spec，再親眼看過實際的畫面。在登入頁按「以測試帳號登入」就能進去。
   - `make seed-test-account` 可以產生測試資料，但會換掉測試帳號原本的所有資料。帳號裡已經有資料時，先問使用者再執行。
   - 看不到畫面時，請使用者截圖給你，不要用猜的。
3. 除非使用者要你重新設計，否則沿用現有的設計、元件與 design token。

## 設計流程

1. 重要的功能或畫面修改，先做設計稿，再寫程式碼。
2. 把設計稿渲染出來，截圖檢查（見「檢查設計稿」）。
3. 檢查通過後，把 `https://local.taigu.tw/design/<feature-name>.html` 交給使用者，並說明你的建議。設計用到 API 還沒有的資料時，也要告訴使用者。
4. 照 `sdd` skill 的流程實作設計稿。

設計畫面與寫文案時，都搭配 `impeccable` skill。它的建議跟 `ui-guidelines.md` 或 design token 衝突時，不要採納。

## 製作設計稿

設計稿是可以操作的網頁，存成 `design/<feature-name>.html`，並加進 `design/index.html`。

動手之前，先讀 `design/shared/README.md`，再重新產生 `components.css`：

```bash
docker compose -f compose.dev.yaml --progress quiet run --rm --no-deps \
  -v "$PWD/design:/design" \
  -v "$PWD/.agents/skills/product-designer/scripts:/scripts:ro" \
  --entrypoint node frontend /scripts/build-draft-css.mjs
```

- 如果 `components.css` 少了你要的共用元件，就加進這份 skill 的 `scripts/build-draft-css.mjs` 裡的 `COMPONENTS`，再重新產生一次。
- `components.css` 要跟設計稿一起 commit。

### 畫面怎麼畫

- 共用元件用它原本的 DOM 與 class，圖示用 `frontend/src/icons/` 裡的。自己寫的 CSS 只處理版面，數值都用 design token。
- 只照實畫這次要改的元素。其他元素就算緊鄰要改的地方，也畫成位置與大小相同的靜態灰色方塊（`var(--color-bg-subtle)`）。
- 頁面背景、導覽與頁面標題列的外框，以及要改的元素所在的卡片，都照 app 現在的樣子畫。
- 假資料要像真的，例如用真的證券代號與合理的價格。

### 版面與狀態

- 前台要畫窄版與寬版，後台只有一種版面。切換版面的條件照 `ui-guidelines.md`，側邊欄照 `docs/specs/capabilities/navigation.md`。只影響一種版面的設計，就只畫那一種。
- 用 device board 一次顯示所有裝置，並依畫面加上以下裝置：
  - 畫面有表單：`phone-landscape`。
  - 窄版有些東西要用滑鼠才看得到：`laptop-short`。
- 畫面會出現的狀態都要畫，而且要能切換：預設、載入中、空畫面、錯誤、額度用完與第一次使用。
- 不確定怎麼排版比較好時，做兩三個版本讓使用者切換，並說明你建議哪一個。

### 新的外觀

App 裡沒有的顏色、字型、尺寸或元件外觀，要使用者核准才能採用。把它寫成 plan 的一項決策，或寫進 change 的「做法」，並在設計稿的 CSS 裡用註解寫出是哪一項決策或哪一個「做法」。

### 重新設計

使用者要你重新設計時，可以不管現在的樣子，但新的外觀一樣要經過核准。

- 看不出要不要連共用元件的外觀一起改時，先問使用者。
- 把現在的樣子也做成一個版本，讓使用者切換比較。
- 要改共用元件的外觀時，在決策或「做法」裡列出所有用到它的畫面，並寫明是全部一起改，還是加一個 variant。

## 檢查設計稿

沒有看過截圖，就不算檢查過。拿給使用者看之前，以及每次大改之後，都要做完以下步驟：

1. 用 `impeccable` 的 `critique` 與 `polish` 檢查渲染出來的設計稿，並修好找到的問題。沒有 `impeccable` 時，告訴使用者這一步跳過了。
2. 照「截圖」截下每一種畫面，並打開每一張圖片來看。
3. 逐項對照「檢查清單」。有任何一項沒通過，就修好再從第 2 步重來。

### 截圖

先截 device board：

```bash
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --hide-scrollbars \
  --window-size=1440,2500 --virtual-time-budget=5000 \
  --screenshot=<scratchpad>/<feature-name>-board.png "file://$PWD/design/<feature-name>.html"
```

再換掉網址的參數與 `--window-size`，截以下的畫面：

- 每一種狀態與版本：加上 `?data-state=empty` 這類參數。
- 沒有截完整的裝置：用 `?device=` 分批截，不要把視窗加高。
- Device board 上沒有的寬度：加上 `?bare`，前台截 `600,900` 與 `960,900`，後台截 `800,900`。只有窄版的設計稿不用截。

要捲動才看得到的內容，用 Claude in Chrome 打開設計稿，在裝置的畫面裡捲動再截圖。

Headless Chrome 截不到比 500px 窄的畫面，所以窄版要看 device board，不要用 `?bare`。

### 檢查清單

- 第一眼看到的是最重要的數字或操作。
- 文案沒有重複畫面上已經看得出來的事，同一個東西都用同一個詞。
- 元素有對齊，間距有規律，同類元素的外觀一致。
- 沒有跑版、不該有的截斷或左右捲動。在 `phone` 裡，沒有一行以標點符號開頭，也沒有一行只有一個字。
- 寬版有善用多出來的空間，不是把窄版拉寬而已。
- 寬版有 hover 與 focus 的樣式，也沒有只能靠滑動或長按完成的操作。
- 這次不改的元素都是灰色方塊。
- 畫面會出現的狀態都畫了。空畫面、錯誤與額度用完都有自己的文案，寫出發生了什麼事、接下來可以做什麼。
- 顯示價格的畫面，看得出是什麼時候的價格。
- `ui-guidelines.md` 的每一條規則都有遵守。
- `grep -nE '#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(' design/<feature-name>.html` 只找到要請使用者核准的新顏色。
- `grep -nE '\((any-)?(hover|pointer)' design/<feature-name>.html` 找不到任何結果。

## 實作設計稿

- 用共用元件與 design token 重新寫，不要從設計稿複製 markup、CSS class 或數值。
- 核准過的新外觀做成全站都能用的樣式。只有一個畫面用到的尺寸，寫在那個畫面自己的 `.scss`。
