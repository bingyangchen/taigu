---
name: sdd
description: 這個 repo 的 spec-driven development 流程。對這個 repo 做任何修改（程式碼、文件或設定）之前都要使用；在 plan 與 change 之間做選擇、撰寫或修改 plan、實作已核准的 plan，或編輯 docs/specs/、tests/manual/、docs/plans/roadmap.md 時也要使用。用法：`/sdd plan`、`/sdd implement <id>`、`/sdd change`。
---

# Spec-Driven Development

只要你的修改會改變 spec 描述的行為，就要在同一個 PR 裡一起改 spec。

本檔寫的是每件工作都要知道的事，包括怎麼選工作流程，以及該遵守的規則。其他內容放在 `references/` 底下，先依下表找到現在該讀的檔案，整份讀完再動手。如果對話被壓縮過，記不得原文了，就再讀一次。

<!-- prettier-ignore -->
| 檔案 | 什麼時候要先讀 |
| --- | --- |
| `references/document-model.md` | 讀或寫 `docs/`、`tests/manual/`、`design/` 底下的任何東西之前。 |
| `references/plan.md` | 撰寫或修改 plan 之前 |
| `references/implement.md` | 實作已核准的 plan 之前 |
| `references/change.md` | 建議選 change，或開始做 change 之前 |
| `references/finish.md` | 程式碼寫好，準備收尾時；跑 `make test`、跑手動檢查或寫 PR 內文之前 |
| `references/review.md` | 跑流程要求的 review，或處理 review 的 finding 之前 |
| `references/spec-conventions.md` | 改 `docs/specs/` 或 `tests/manual/` 之前；替情境寫測試之前；寫程式碼註解來說明實測行為，或程式碼必須維持的技術決策、限制或機制之前 |
| `references/roadmap-conventions.md` | 改 `docs/plans/roadmap.md` 之前 |

（上表中 `references/` 與 `templates/` 開頭的檔案路徑，都從本 skill 的目錄算起。）

## 選擇工作流程

每件工作都要從下面兩種工作流程中選一種：

- **Plan**
  - 分成兩個 session 做：第一個 session 在分支上寫好 plan，並修改 spec；使用者核准之後，才由另一個沒有參與寫 plan 的 session，在同一個 PR 裡寫程式碼。
  - Plan 核准之前要通過 doc review，PR 離開 draft 之前要通過 code review。
  - 寫 plan 前請讀 `references/plan.md`，實作前請讀 `references/implement.md`。
- **Change**
  - 在一個 session 裡做完。
  - 先用文字跟使用者講清楚問題、原因、做法，以及 spec 要怎麼改，使用者同意之後才開始改 spec、寫程式碼。
  - PR 離開 draft 之前，spec 與程式碼都要通過獨立的 review。詳細規則請讀 `references/change.md`。

### 選 Plan 還是 Change？

出現以下任一訊號時，通常建議選 plan：

- 工作會導致須要在 docs/specs/capabilities/ 底下新增一個 capability file。
- 工作是要交付 roadmap 裡的某個「功能願景」。
- 工作會改變架構。例如服務、部署、data model，或 `docs/specs/architecture/` 底下的文件記錄的限制。
- 工作包含有風險或難以復原的操作。例如資料 migration、不相容的 API 變更，或服務必須照特定順序部署。
- Spec 的修改橫跨好幾項 capabilities。

反之，若這些訊號都沒有出現，就建議選 change。

不管選哪一種工作流程，如果你要修正的行為還沒有任何 spec 寫過，就把規則與情境補進去，但 `references/spec-conventions.md` 規定不寫進 spec 的行為除外。

### 向使用者建議工作流程

提出建議之前，先讀這件工作會碰到的東西：

- 程式碼。
- 每份描述到相關行為的 spec。
- `product.md`、`roadmap.md` 裡相關的內容。
- `architecture.md`「各主題的技術文件」表裡，主題和工作有關的文件。
- `ui-guidelines.md`（工作會改變畫面或 UI 文案時）。
- 目前的 open PR（`gh pr list --state open`）。

讀完之後，告訴使用者你基於什麼理由而建議哪一種工作流程。等使用者同意，再開始釐清還沒定案的問題。以下情況例外：

- 使用者已經指定工作流程，例如用了 `/sdd plan` 或 `/sdd change`：照指示做，除非你認為這個選擇非常不妥。
- 你建議選 change，沒有任何事需要釐清，也不需要畫設計稿：先讀 `references/change.md`，再把你的建議，連同「問題」、「原因」、「做法」、「Spec 變更」這四段，寫在同一則訊息裡。

### 改用另一種工作流程

做到一半發現另一種工作流程比較適合時，就建議使用者換。使用者同意之後，在同一個分支上照新的工作流程繼續做。已經完成的東西都留著，例如改好的 spec、寫好的程式碼，以及使用者回答過的問題。如果分支還沒開 PR，就照新工作流程的命名方式替分支改名。

## 釐清還沒定案的問題

寫 plan 或寫 change 的「做法」之前，先檢查有沒有還沒定案的事，比如：

- 使用者的要求裡不清楚的地方。
- 在文件、程式碼與最佳實踐裡都找不到答案的選擇。

如果都沒有，就直接往下做。如果有，就用 `grilling` skill 跟使用者逐項釐清，並注意：查得到的事實就自己查，文件或最佳實踐已經有答案的事自己決定。

## 每種工作流程都適用的規則

### 分支與 PR

- 絕對不要 push 到 `main`，也絕對不要 merge PR。PR 只能由使用者 merge。
- 你認為一段工作完成了，就 commit 並 push，不用等使用者指示。
- 分支第一次 push 時，用 `gh pr create --draft --assignee @me` 開 PR，並告訴使用者。流程要你把 PR 標成 ready 之前，都讓它維持 draft。
- 分支有 open PR 時，絕對不要改分支名稱。
- 分支上有 plan 時，絕對不要 rebase 或 force-push。要跟上 `main`，就把 `main` merge 進來；在 GitHub 上只能用「Update with merge commit」。
- 更新 PR 標題或內文之前，先從 GitHub 抓最新的版本（`gh pr view <number> --json title,body`），看看有沒有新增你需要知道的資訊。
- Plan 和 change 都沒有大小上限，適合放在同一個 PR 的工作就不必硬拆。要拆的話，每個 PR merge 之後，`main` 都要能正常運作。

### 實作和使用者同意的內容不同時

- 需要改變使用者同意的內容時，依情況處理：
  - 有一個做法明顯比較好，而且沒有風險：直接照做。
  - 各個選項都有取捨，或做法有風險：先問使用者，並附上你的建議。
- 使用者同意 plan 或 change 之後，以下內容都要和實作保持一致：spec、plan（change 則是「使用者同意之後的修改」留言），以及 PR 的標題與內文。

### 修改產品定位、UI 規則

除非使用者明確要求，否則不要擅自修改 `ui-guidelines.md`，以及 `product.md` 裡的定位、目標使用者、範圍與不做的事。Plan 或 change 會和它們衝突時，停下來告訴使用者。

### 語言

- 用繁體中文、台灣人的筆調寫：spec、plan、roadmap、PR 內文與 `tests/manual/`。
- 用英文寫：PR 標題、檔名、spec 與 plan 的 frontmatter 的 key 與 value、需求 ID、情境 ID、分支名稱與 Mermaid 的 node ID。
