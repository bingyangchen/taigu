# Plan

Plan 和它的實作共用一個分支與一個 PR。分支通常是 `plan/NNNN-slug`；如果是 PR 開了之後才換成 plan 路徑的 change，就沿用原本的 `change/` 分支（見 `SKILL.md`「換路徑」）。Plan 階段會在分支上寫 plan 檔並修改 spec，讓 spec 直接呈現 merge 進 `main` 之後的樣子，這樣 reviewer 看的是 diff，而不是一段描述要怎麼改的文字。之後的實作階段，由另一個沒有參與寫 plan 的 agent 負責（見 `references/implement.md`），把程式碼加到同一個分支與 PR。PR merge 之前，plan 檔只存在這個分支上；等到 merge 時，plan 檔已經以 `done` 封存了。

## Plan 的狀態

Plan 的狀態列在下表。其中 `draft`、`approved`、`done` 這三種，一律以 plan 檔 frontmatter 的 `status` 為準。只能透過本檔與 `references/implement.md` 的流程改變狀態。

<!-- prettier-ignore -->
| 狀態 | 在哪裡表示 |
| --- | --- |
| `unplanned` | 只是 roadmap 裡的一個階段或小節，還沒有 plan 檔 |
| `draft` | Plan 分支上的 plan 檔寫著 `status: draft`；如果已經開了 PR，PR 是 GitHub 的 draft |
| `approved` | Plan 分支上的 plan 檔寫著 `status: approved`。設定這個狀態的 commit 就是核准 commit，PR 內文會連到它。之後的實作 commit 不會改變狀態 |
| `done` | 封存的 plan 檔寫著 `status: done`，在 PR merge 時進到 `main` |
| `abandoned` | PR 被關掉；沒有任何東西進到 `main` |

## 撰寫 Plan

1. 讀文件，並談定路徑：
   - 讀 `product.md`、`architecture.md`、每份受影響的 spec、`roadmap.md`，以及 `gh pr list --state open` 列出的 open PR 清單。Open PR 可能在自己分支的 `roadmap.md` 新增了「已知問題」或「技術改善」，這些內容也要看。Plan 會新增或修改畫面或 UI 文案時，也要讀 `ui-guidelines.md`。
   - 使用者沒有指定要選 plan 時，先照 `SKILL.md`「選擇路徑」的描述跟使用者談定路徑。
2. 決定 ID：
   - 找出 `main` 上 `docs/plans/**/*.md` 裡最大的 `NNNN`，以及所有 PR 標題裡最大的 `NNNN`，不論 PR 是 open 還是已關閉（`gh pr list --state all --limit 1000`），兩者取較大的再加 1。PR 標題的格式可能是 `[NNNN]`，也可能是舊格式的 `[plan NNNN]` 或 `[impl NNNN]`。
   - 已關閉的 PR 也要算進來，因為被放棄的 plan 不會在 `main` 留下任何東西，如果重複使用它的編號，它的 PR 就會和後來的 plan 共用同一個 ID。
   - 兩個 plan 最後拿到同一個 ID 時，比較晚 merge 的那個要重新編號，要改的有：plan 的檔名與 `id`、PR 標題、分支名稱（只在分支沒有 open PR 時才改，見 `SKILL.md`「每條路徑都適用的規則」），以及這個 plan 寫的設計理由裡連到封存 plan 的連結與路徑。
3. 建立分支與 plan 檔：
   - 從最新的 `main` 開 `plan/NNNN-slug` 分支。
   - 把 `templates/plan.md` 複製成 `docs/plans/NNNN-slug.md`。
4. 照 `SKILL.md`「釐清還沒定案的問題」的描述釐清問題。使用者每給一個答案，就馬上寫進 plan 檔，免得對話被壓縮時答案不見。符合下一步「決策」記錄標準的選擇，寫在「決策」；其他答案寫進 plan 裡它所屬的段落；如果答案只影響 spec 的文字，就直接寫進這個分支上的那份 spec。
5. 填寫 plan。Plan 是寫給在新 session 裡負責實作的 agent 看的，這個 agent 會讀 plan、分支的修改、程式碼，以及 `main` 上的文件，但讀不到這段對話。沒有東西可寫的段落、小節或範本裡的某一行，都直接省略。各段落的寫法如下：
   - Frontmatter：
     - `specs` 列出分支修改的每個 spec 檔。
     - `depends_on` 列出必須先 `done` 的 plan ID。
   - 「目標」用一段話寫出 plan 完成之後，使用者或系統能做到什麼。畫面怎麼顯示、規則的細節，留給「範圍」和 spec 去寫；因為第 9 步會把這一段當成 PR 內文，如果在這裡寫細節，就會和 spec 裡的規則重複。
   - 「範圍」在標題底下直接列出實作要做的事，再在小標題「刻意不做的事」底下列出 plan 刻意不做的事。核准 plan 時分支上就已經有的東西不列在「範圍」，例如 spec 的修改、設計稿、roadmap 的修改，以及對 skill 的修改。
   - Plan 包含的修改如果是 `product-designer` skill 會畫設計稿的那一種（重要的功能、UI 或版面的修改），就照那個 skill 的描述畫設計稿，加進這個分支，並列在「設計稿」段落。設計稿會呈現版面、狀態與文案，但 `references/spec-conventions.md` 允許寫進 spec 的每條規則，還是要寫進 spec，因為測試和 review 檢查的是 spec；畫面的其他細節，則只由設計稿決定。設計稿和 spec 要保持一致。
   - 「決策」記錄後來的 agent 很可能重新提出的每個選擇。判斷標準和 `references/spec-conventions.md`「設計理由」決定要不要寫設計理由的標準相同：有另一個可行的選項，而且只讀 spec 的人可能再次提出它，或以為這個選擇是錯的。不論選擇是使用者還是你做的都要記錄，並寫出選項、取捨與結論，讓 spec 裡的設計理由可以連到完整的討論。不符合這個標準的選擇，例如沒有值時和其他地方一樣顯示「--」，照第 4 步處理其他答案的方式寫。
   - 「做法要點」寫以下這些，不寫逐步的實作清單：
     - 使用者核准之前要知道的事：對架構的影響，以及有風險或難以復原的操作（資料 migration、不相容的 API 變更，或前端與 API server 必須照特定順序部署）。
     - 實作需要知道、但只記錄在這段對話裡、spec 也沒寫的事，例如使用者提出的限制，或規劃時實測過的 library、瀏覽器或外部服務的行為。
     - 照 `SKILL.md` 的要求，寫出這個 plan 會讓哪些法律頁面過時，以及新的條文。
   - 「還沒定案的問題」放第 4 步之後才出現的問題。請使用者核准之前，先把這些問題逐一問完，把每個答案寫進 spec 或 plan 裡它所屬的段落，讓這一段變成空的。
6. 在這個分支上修改 spec 與 roadmap：
   - 修改 spec，讓它讀起來就是 plan 完成之後的樣子：需求、情境、設計理由、術語、圖，以及 `architecture.md` 的段落，都照 `references/spec-conventions.md` 寫。
   - 照 `references/roadmap-conventions.md`「Plan 或 Change 怎麼更新 Roadmap」更新 `roadmap.md`。這樣 plan 就不會把 roadmap 的修改留給實作階段。
   - 設計理由只在 `references/spec-conventions.md`「設計理由」要求時才寫，位置是 `references/spec-conventions.md` 規定記錄那個決策的地方，緊接在設計理由要解釋的內容後面。應該寫在程式碼註解裡的設計理由，留到實作階段再寫。設計理由裡連到封存 plan 的連結，要等實作階段把 plan 封存之後才會有效。
   - 程式碼、測試，以及 `tests/manual/` 裡的步驟，都留給實作階段寫或更新。
   - 唯一的例外，是標註既有情境的測試與 `tests/manual/` 段落。情境檢查會拿它們比對 spec，所以 spec 改了而它們沒跟著改，分支上的自動檢查就會失敗。這種情況要在這一步改好：
     - 分支改了某個情境的名稱時，也改掉這個情境的 `tests/manual/` 段落標題。
     - 分支刪掉某個情境，或因為情境的需求搬到拆出去的 spec 而重新編號時，刪掉或改名測試上每個標註它的情境 ID，以及每個寫到它的 `tests/manual/` 段落。
7. 跑 doc review（見 `references/review.md`）。Review 的範圍是分支在 `docs/specs/` 底下的修改，輸入是 plan 檔、這些 spec 修改，以及 plan「設計稿」段落列出的設計稿。處理 finding 的方式，照 `references/review.md`「處理 Finding」裡寫給 plan 的規則。
8. 如果分支從 `main` 分出來之後，`main` 又有新的 commit，就把 `main` merge 進分支（絕對不要 rebase，見 `references/implement.md`）。Spec 檔的衝突要當成修改 plan 來解，讓使用者核准的 spec 和 `main` 一致。
9. Commit 並 push。PR 的標題與內文要符合以下規則：
    - 標題：`[NNNN] <English title>`。
    - 內文：plan 的「目標」那一段。不要連到 plan 檔，因為 PR 的 changed files 裡就有這個檔案，而且 GitHub 不會解析 PR 內文裡的相對連結。

    PR 要維持 draft，直到實作完成。Push 之後，告訴使用者 plan 寫好了，等使用者核准。

10. 使用者在對話裡核准 plan 之後：
    1. 如果分支上還有其他修改，先 commit。
    2. 在 plan 檔設定 `status: approved`，只 commit 這個修改，commit 訊息寫 `Approve plan NNNN`。這個 commit 就是核准 commit，實作階段與實作的 review 都會拿它來比對。
    3. Push。
    4. 在 PR 內文的「目標」那一段後面加上這一行：`核准的 plan：[plan NNNN](https://github.com/bingyangchen/taigu/blob/<approval commit>/docs/plans/NNNN-slug.md)`。
    5. 停下來，請使用者開一個新的 session 執行 `/sdd implement NNNN`。

    GitHub 不讓 PR 的作者核准自己的 PR，所以核准指的是使用者在對話裡說的話，而不是 GitHub 上的 review 或 PR 留言。

## 修改 Plan

修改 plan 的方式，取決於實作開始了沒有。核准 commit 之後，只要有某個 commit 符合下面所有條件，就代表實作已經開始了：

- 不是 merge `main` 的 commit。
- 改到了 `docs/plans/`、`docs/specs/`、`design/`、`tests/manual/` 以外的檔案。
- 改的不只是把測試標註的情境 ID 改名或刪掉。

兩種情況的做法如下：

- 實作開始之前，依序做以下的事：
  1. 如果 plan 已經核准，先把狀態設回 `status: draft`。
  2. 在 plan 的分支上修改 plan 和 spec。
  3. 跑 doc review，範圍是修改過的部分。
  4. 照「撰寫 Plan」第 10 步再請使用者核准一次。這會產生新的核准 commit，PR 內文裡的連結也要換成新的。
- 實作開始之後，透過 `references/implement.md` 的第 3 步修改 plan。
