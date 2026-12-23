# Plan

一個 plan 從規劃到實作，都用同一個分支和同一個 PR：

- **規劃階段**：你在分支上寫 plan 檔，並修改 spec，讓它讀起來就是 plan 完成之後的樣子。
- **實作階段**：由另一個沒有參與寫 plan 的 agent，把程式碼加到同一個分支與 PR（見 `references/implement.md`）。

分支通常叫 `plan/NNNN-slug`。如果是開了 PR 之後才從 change 換成 plan，就沿用原本的 `change/` 分支（見 `SKILL.md`「改用另一種工作流程」）。

PR merge 之前，plan 檔只存在這個分支上。等到 merge 時，plan 檔已經封存，狀態是 `done`。

## Plan 的狀態

只能透過本檔與 `references/implement.md` 的流程改變 plan 的狀態。

<!-- prettier-ignore -->
| 狀態 | 在哪裡表示 |
| --- | --- |
| `unplanned` | 只是 roadmap 裡的一個階段或小節，還沒有 plan 檔 |
| `draft` | Plan 分支上的 plan 檔寫著 `status: draft`。如果已經開了 PR，PR 也是 GitHub 的 draft |
| `approved` | Plan 分支上的 plan 檔寫著 `status: approved`。設定這個狀態的 commit 就是核准 commit，PR 內文會連到它。之後的實作 commit 不會改變狀態 |
| `done` | 封存的 plan 檔寫著 `status: done`，在 PR merge 時進到 `main` |
| `abandoned` | PR 被關掉，沒有任何東西進到 `main` |

`draft`、`approved`、`done` 以 plan 檔 frontmatter 的 `status` 為準。

## 撰寫 Plan

1. 讀資料，並談定工作流程：
   - 讀 `SKILL.md`「向使用者建議工作流程」列的東西。Open PR 可能在自己分支的 `roadmap.md` 新增了「已知問題」或「技術改善」，這些內容也要看。
   - 使用者沒有指定要選 plan 時，先照 `SKILL.md`「選擇工作流程」跟使用者談定。
2. 決定 ID：
   - 用 `scripts/sdd/ids.sh next-plan` 取得 plan 的 ID。
   - 之後如果 `scripts/sdd/ids.sh check` 回報別的 plan 也用了這個 ID，就換成它給的 ID。要改的地方有：
     - Plan 的檔名與 `id`。
     - PR 標題。
     - 分支名稱，只在分支沒有 open PR 時才改。
     - 設計理由裡連到這個 plan 的連結與路徑。
3. 建立分支與 plan 檔：
   - 從最新的 `main` 開 `plan/NNNN-slug` 分支。
   - 把 `templates/plan.md` 複製成 `docs/plans/NNNN-slug.md`。
4. 照 `SKILL.md`「釐清還沒定案的問題」跟使用者釐清問題。使用者每給一個答案，就馬上寫下來。依答案的內容，寫在以下其中一個地方：
   - 符合下面「決策」的記錄標準：寫在 plan 的「決策」。
   - 只會改到 spec，不影響 plan：直接寫進這個分支上的那份 spec。
   - 其他答案：寫進 plan 裡相關的段落。
5. 照下面「Plan 的每一段怎麼寫」填寫 plan。
6. 修改 spec 與 roadmap：
   - 讓 spec 讀起來就是 plan 完成之後的樣子。需求、情境、設計理由、術語、圖，以及 `architecture.md` 的段落，都照 `references/spec-conventions.md` 寫。
   - 照 `references/roadmap-conventions.md`「Plan 或 Change 怎麼更新 Roadmap」更新 `roadmap.md`。
   - 以下東西留到實作階段才寫或更新：
     - 程式碼與測試。
     - 要寫在程式碼註解裡的設計理由。
     - `tests/manual/` 裡的步驟。
   - 如果有情境改名、刪除或換 ID，現在就要更新或刪除測試上的標註與 `tests/manual/` 段落，不要等到實作階段。做法見 `references/spec-conventions.md`「驗證情境」。
   - 設計理由會連到 plan 封存之後的路徑，所以這些連結現在打不開是正常的。
7. 跑 doc review（見 `references/review.md`）。範圍是分支在 `docs/specs/` 底下的修改，輸入是 plan 檔、這些 spec 修改，以及 plan「設計稿」段落列出的設計稿。
8. 分支從 `main` 分出來之後，如果 `main` 又有新的 commit，就把 `main` merge 進分支（不要用 rebase 的）。Spec 檔有衝突時，解衝突就等於修改 plan，要照下面「修改 Plan」處理。
9. 照 `references/finish.md` 跑 `make test`，再 commit 並 push。PR 維持 draft，標題與內文這樣寫：
   - 標題：`[NNNN] <English title>`。
   - 內文：貼上 plan 的「目標」那一段，不需要放 plan 檔的連結。

   Push 之後，告訴使用者 plan 寫好了，等使用者核准。使用者要在對話裡說核准才算，GitHub 上的 review 或 PR 留言都不算。

10. 使用者核准之後：
    1. 如果分支上還有其他修改，先 commit。
    2. 執行 `scripts/sdd/plan.sh approve NNNN`。它建立的 commit 就是核准 commit，之後要看 plan 和 spec 改了什麼，或 review 實作時，都拿這個 commit 來比對。
    3. 停下來，請使用者開一個新的 session 執行 `/sdd implement NNNN`。

## Plan 的每一段怎麼寫

Plan 是寫給負責實作的 agent 看的。那個 agent 在新的 session 裡工作，讀得到 plan、分支的修改、程式碼，以及 `main` 上的文件，但讀不到你和使用者的對話。

範本裡的段落、小節或某一行，如果沒有東西可寫，就直接省略。

### Frontmatter

- `specs`：分支修改的每個 spec 檔。
- `depends_on`：這個 plan 要等哪些 plan 完成，列出它們的 ID。

### 目標

用一段話寫出 plan 完成之後，使用者或系統能做到什麼。畫面怎麼顯示、規則有哪些細節，留給「範圍」和 spec 去寫。

### 範圍

在標題底下直接列出實作要做的事，再用小標題「刻意不做的事」列出不做的事。

核准 plan 時分支上就已經有的東西，不用列在「範圍」，例如 spec、設計稿、roadmap 與 skill 的修改。

### 設計稿

Plan 包含重要的功能、UI 或版面的修改時，照 `product-designer` skill 畫設計稿，加進這個分支，並列在這一段。

設計稿要和 spec 保持一致，兩者的分工如下：

- `references/spec-conventions.md` 允許寫進 spec 的規則，即使設計稿已經畫出來，還是要寫進 spec。
- 版面、狀態、文案等其他畫面細節，只由設計稿決定。

### 決策

記錄同時符合以下兩點的選擇，不管是使用者做的還是你做的：

- 當時有另一個可行的選項。
- 之後的 agent 如果只讀 spec，很可能再次提出沒被選上的選項，或以為現在的選擇是錯的。

這和 `references/spec-conventions.md`「設計理由」的標準相同。每個決策都要寫出選項、取捨與結論。

不符合標準的選擇，就寫進 plan 裡相關的段落，或直接寫進 spec。例如某個欄位沒有值時，畫面和其他地方一樣顯示「--」。

### 做法要點

只寫以下幾種內容，不寫逐步的實作清單：

- 使用者核准之前要知道的事：對架構的影響，以及有風險或難以復原的操作。例如資料 migration、不相容的 API 變更，或前端與 API server 必須照特定順序部署。
- 只在這段對話裡出現過，spec 沒寫，但實作時需要知道的事。例如使用者提出的限制，或規劃時實測過的 library、瀏覽器或外部服務的行為。
- 哪些法律頁面會因為這個 plan 過時，以及新的條文。

### 還沒定案的問題

「撰寫 Plan」第 4 步問完之後，如果又出現新的問題，就寫在這裡。例如處理 doc review 的 finding 時，發現有事情要由使用者決定。

每一輪 doc review 開始之前，先逐一問使用者這些問題，再把答案寫進 spec 或 plan 裡相關的段落，讓這一段變成空的。

## 修改 Plan

先判斷實作開始了沒有。符合以下任一條件，就是已經開始了：

- 你是負責實作的 session，而且 `scripts/sdd/plan.sh ready NNNN` 已經通過。
- `scripts/sdd/plan.sh started NNNN` 印出某個 commit 的 hash。

實作已經開始時，照 `references/implement.md` 第 3 步修改。實作還沒開始時，依序做以下的事：

1. 如果 plan 已經核准，先把狀態改回 `status: draft`。
2. 在 plan 的分支上修改 plan 和 spec。
3. 跑 doc review，範圍是修改過的部分。
4. 把「撰寫 Plan」第 9 步和第 10 步再做一次。
