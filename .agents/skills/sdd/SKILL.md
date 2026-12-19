---
name: sdd
description: 這個 repo 的 spec-driven development 流程。對這個 repo 做任何修改（程式碼、文件或設定）之前都要使用；在 plan 與 change 之間做選擇、撰寫或修改 plan、實作已核准的 plan，或編輯 docs/specs/、tests/manual/、docs/plans/roadmap.md 時也要使用。用法：`/sdd plan`、`/sdd implement <id>`、`/sdd change`。
---

# Spec-Driven Development

只要修改會改變 spec 描述的行為，就要和對應的 spec 文字放在同一個 PR merge 進 `main`，這樣 `main` 上的 spec 才會和 `main` 上的程式碼一致。本檔寫的是每件工作都需要知道的事：怎麼選路徑，以及每條路徑都適用的規則。各種文件放在哪裡、各個流程與各項慣例，則寫在 `references/`。進行下表列出的步驟之前，先讀完整份對應的檔案；如果已經記不得原文，例如對話被壓縮過，就再讀一次。本 skill 裡所有檔案的路徑，例如 `references/plan.md`、`templates/plan.md`，都是相對於本 skill 的目錄。

<!-- prettier-ignore -->
| 檔案 | 什麼時候要先讀 |
| --- | --- |
| `references/document-model.md` | 讀或寫 `docs/`、`tests/manual/`、`design/` 底下的任何東西之前。每件工作都會碰到 |
| `references/plan.md` | 撰寫或修改 plan 之前 |
| `references/implement.md` | 實作已核准的 plan 之前 |
| `references/change.md` | 建議或進行 change 之前 |
| `references/review.md` | 執行流程要求的 review、處理 review 的 finding 之前 |
| `references/spec-conventions.md` | 撰寫或編輯以下任何一種東西之前：`docs/specs/` 或 `tests/manual/` 裡的內容；記錄實測行為的程式碼註解；記錄程式碼必須維持的技術決策、限制或機制的程式碼註解；標註情境的測試 |
| `references/roadmap-conventions.md` | 編輯 `docs/plans/roadmap.md` 之前 |

## 選擇路徑

每件工作都要從兩條路徑中選一條。依工作需要什麼來選，而不是看有沒有動到 spec：

- **Plan**：由一個 session 在分支上寫好 plan，並修改 spec。使用者在任何程式碼出現之前核准這些內容，之後再由另一個沒有參與寫 plan 的 session，在同一個 PR 裡實作。寫 plan 時讀 `references/plan.md`，實作時讀 `references/implement.md`。
- **Change**：由一個 session 完成整件工作。寫任何程式碼或 spec 文字之前，先用文字跟使用者講清楚問題、原因、做法，以及 spec 要怎麼改，等使用者同意。接著同一個 session 修改 spec 與程式碼，而在 PR 離開 draft 之前，spec 與程式碼都要通過獨立的 review。讀 `references/change.md`。

### Plan 還是 Change

和 change 比起來，plan 多了以下好處：

- 使用者在任何程式碼寫出來之前，就核准了 spec 文字與每個決策，所以就算方向錯了，損失的也只是文件。
- 實作的人手上只有文件。規劃時的對話會憑記憶補上的缺口，因此會在 plan 還能修改時就暴露出來。
- 後來的 agent 可能想重新討論的決策，plan 的「決策」段落都保留了完整的討論，spec 裡的設計理由也連到那裡。

代價是要開兩個 session、使用者要停下來處理兩次，而且核准之前要跑 doc review。工作需要上面這些好處時，就建議選 plan。出現以下訊號時，通常就是需要：

- 工作會新增一項能力，也就是新的 spec 檔，或要交付 roadmap「功能願景」裡的某個階段。
- 工作會改變架構，例如服務、部署、data model，或 `architecture.md` 記錄的限制。
- 工作包含有風險或難以復原的操作，例如資料 migration、不相容的 API 變更，或前端與 API server 必須照特定順序部署。
- 工作會留下需要使用者決定、而且各個選項都有取捨的問題，之後的 agent 可能又會提出來，值得把討論留下來。
- Spec 的修改橫跨好幾項能力，或多到使用者沒辦法在一則訊息裡看完並同意。

沒有任何訊號時就建議選 change，不論工作有沒有改變 spec 描述的行為，例如：

- 在一項能力裡新增一條規則。
- 修 bug。
- 重構或改善效能。
- 修改開發工具或 CI 設定。
- 升級 dependency。
- 修改畫面上的細節，而且 `references/spec-conventions.md` 規定這種細節不寫進 spec。

判斷不出來時，建議選 plan，並說明是什麼讓你拿不定主意。

能力的 spec 裡如果沒有任何需求涵蓋某個情況，那麼修正這個情況的行為，就等於補上 spec 的缺口，所以不論選哪條路徑，都要把相應的規則與情境加進 spec。

### 建議路徑

建議路徑之前，先讀這件工作會碰到的東西：

- 程式碼。
- 每份描述到相關行為的 spec。
- `product.md`、`architecture.md`、`roadmap.md` 裡相關的內容。
- `ui-guidelines.md`（工作會改變畫面或 UI 文案時）。
- 目前的 open PR（`gh pr list --state open`）。

讀完之後，先別急著釐清還沒定案的問題，而是用一兩句話告訴使用者你建議哪條路徑、依據是哪些訊號，等使用者同意。以下情況例外：

- 你建議選 change、所有問題都已經定案，而且 change 不需要設計稿時，先讀 `references/change.md`，裡面寫了「問題」、「原因」、「做法」、「Spec 變更」各要寫什麼，然後把建議和這幾段放在同一則訊息裡。
- 使用者已經指定路徑時，例如呼叫了 `/sdd plan` 或 `/sdd change`，就照指定的路徑做。如果你認為另一條比較適合，開始之前說一次，並附上理由。

### 換路徑

工作做到一半，發現另一條路徑比較適合時，就建議換。使用者同意之後，在同一個分支上照新的路徑繼續做，已經完成的東西都保留，例如 spec 的修改、程式碼，以及使用者給過的答案。分支還沒開 PR 時，照新路徑的命名方式替分支改名；已經開了 PR，就照「每條路徑都適用的規則」保留原本的名稱。

## 釐清還沒定案的問題

寫 plan 之前，或寫 change 的「做法」之前，先列出讀完相關資料之後還沒定案的事：

- 使用者的要求裡不清楚的地方。
- 從文件、程式碼與最佳實踐都找不到答案的選擇。

清單是空的就直接往下做，不用問使用者任何問題。否則用 `grilling` skill 跟使用者逐項釐清；環境裡沒有這個 skill 時，就直接問。釐清時要注意：

- 只問清單上的項目。事實自己查；文件或最佳實踐已經有答案的事，自己決定。
- 清單上的項目都釐清了就停，即使照 `grilling` skill 的做法還會繼續往下追問。
- 每個答案都寫在流程指定的地方。

## 每條路徑都適用的規則

- 絕對不要 push 到 `main`，也絕對不要 merge PR。PR 由使用者 merge，merge 就代表使用者核准。
- 分支有 open PR 時，絕對不要改分支名稱，因為 GitHub 會把 head branch 被改名的 PR 關掉。
- 分支上有 plan 時，不論是 `plan/` 分支，還是後來換成 plan 路徑的 `change/` 分支，都絕對不要 rebase 或 force-push，而是把 `main` merge 進來；在 GitHub 上也只能用「Update with merge commit」。Rebase 會改寫 PR 內文連到的核准 commit，而實作的 review 要拿這個 commit 來比對。
- 只要你認為一段工作完成了，就 commit 並 push，不用等使用者指示。每一輪 review（doc review 或 code review）開始之前也要這麼做，詳見 `references/review.md`。
- 分支第一次 push 時，用 draft 開 PR（`gh pr create --draft`）。PR 只在流程指定的時候離開 draft。
- 每次開 PR 都要告訴使用者。
- PR 離開 draft（`gh pr ready`）之後，執行 `scripts/sdd/wait-for-ci.sh <PR number>`。這個 script 會等 PR head commit 的 `Lint and test` 跑完：
  - Exit code 是 0：告訴使用者 PR 可以 review 了。在這之前不要這樣說。
  - Exit code 不是 0：處理 script 回報的問題，如果是衝突，就把 `main` merge 進分支。接著重跑自動檢查並 push，再執行一次 script。
  - 問題沒辦法解決，或不是這個分支造成的：停下來告訴使用者。
- 每個 PR merge 之後，`main` 都必須能正常運作。Plan 和 change 都沒有大小上限，PR 要依「哪些部分可以單獨上線」來拆。
- 本節的規則規範的是 PR 的內容，不是 commit 的結構。人類開發者（包括使用者）可以在任何分支上 commit，commit 的數量與順序都不重要。
- 流程要求跑自動檢查時，自己挑要跑哪幾項，不要整個 `make test` 都跑。挑選的方式如下：
  - 自動檢查會用每個分支共用的開發 image 啟動新的 container。Container 會掛載工作目錄裡的程式碼與設定，其他東西則在 image 裡，例如安裝好的 dependency 和 Node 的版本。Image 的內容由 dependency manifest 或 lockfile、Dockerfile、`frontend/.node-version` 與 `scripts/build.sh` 決定。
  - 跑任何檢查之前，如果分支在 image build 好之後改過上面這些檔案，或 image 可能是在別的分支上 build 的（例如 session 剛開始時），先執行 `make build-dev`。
  - 某項檢查上次在這個分支上通過之後，分支上只要有任何改過的檔案會影響這項檢查的結果，就用 `make test ONLY=<checks>` 跑這項檢查。沒有任何改過的檔案會影響任何檢查時，就一項都不用跑。
  - 檢查會讀、會執行或執行時會用到的檔案，都會影響這項檢查，例如測試執行的程式碼、工具的設定、`compose.dev.yaml`、`scripts/dev/test.sh`。上面那些決定 image 內容的檔案，會影響所有在那個 image 裡跑的檢查。要知道有哪些檔案，就讀 `scripts/dev/test.sh` 和它執行的每個工具的設定。
  - 沒有任何改過的檔案會影響的檢查，結果會和在 `main` 上一樣。判斷不出某個改過的檔案會不會影響某項檢查時，就跑那項檢查。
  - 你跑的每項檢查都順利跑完、沒有報錯，而且如果跑了情境檢查，它也沒有回報任何既沒有測試、也沒有 `tests/manual/` 段落的情境，自動檢查才算通過。`main` 上不會有這種情境，所以回報出來的每一個都是這個分支造成的。例外是 plan 的分支在實作之前：它新增的情境會等到實作時才補上測試。
  - 其他工具的 warning 不算，例如 pytest 裡某個 library 的 deprecation warning。
  - 在本機跑情境檢查時，遇到既沒有測試、也沒有 `tests/manual/` 段落的情境，情境檢查只會發出 warning（見 `references/spec-conventions.md`）。所以就算 exit code 是 0，也不代表每個情境都有測試或段落。
- PR 內文是寫給使用者看的，使用者靠它決定要不要 merge，以及 merge 之後要做什麼。所以只有在使用者沒讀到某一句就可能做出不同決定或行動時，才寫那一句。PR 內文不寫：
  - 看 diff 或 CI 就知道的事，例如改了哪些檔案、測試怎麼運作、每個測試涵蓋什麼、有幾個測試通過。
  - 工作的過程，例如怎麼發現問題、一開始怎麼判斷、用了哪些工具。
  - Template 裡沒有內容可寫的段落。
- 一個分支的手動檢查包括以下幾種：
  - 分支新增或修改的每個 `tests/manual/` 段落。
  - 分支目前的內容可能影響到的其他情境的段落。
  - 這個分支本身的工作需要的其他檢查，例如執行分支上改過的開發用 script。

  什麼時候跑、怎麼寫進 PR：
  - PR 離開 draft 之前，把分支上你能跑的手動檢查全部跑完。
  - 之後每次 push 之前，把這次 push 的修改可能影響到的檢查再跑一次。
  - 你跑過而且通過的檢查，PR 內文一個字都不提。
  - PR 內文的手動檢查清單，只列你跑不了的檢查，例如需要實機、使用者自己的帳號或真的付款的檢查。每一項底下寫出原因，讓使用者知道還剩哪些要自己做。
  - 如果只能用和檢查原本不同的步驟來跑，例如調整 iframe 的大小而不是瀏覽器視窗，只有在這些步驟抓得到原本步驟會抓到的所有問題時，才算通過。否則就列為跑不了的檢查，原因寫「能跑的步驟可能漏掉問題」。
- 你開的每個 PR 都要 assign 給要你做這件工作的使用者：`gh pr create --assignee @me`，`@me` 會解析成 `gh` 登入的帳號。`gh` 登入的是 bot 或其他人時，問使用者要 assign 給誰。
- 每次 push 新內容到有 open PR 的分支時，檢查 PR 的標題與內文是否還符合分支目前的狀態，不符合就更新。
- 每次更新 PR 標題或內文之前，都要先從 GitHub 抓最新的版本（`gh pr view <number> --json title,body`），在那個版本上修改，就算你覺得自己很清楚上次寫了什麼也一樣。其他人可能同時在編輯同一個 PR。
- 工作改到任何法律頁面描述的東西時，例如 Taigu 記錄哪些資料、保存多久，或付費方案，同一個 PR 就要更新每個受影響的法律頁面，而且使用者要在任何程式碼寫出來之前同意新的條文：plan 把條文寫在「做法要點」，change 寫在「做法」。Spec 不描述法律頁面的文字，所以除了這條規則，沒有其他機制能發現法律頁面已經過時。
- 除非使用者明確要求，絕對不要修改 `product.md` 裡的定位、目標使用者、範圍與不做的事，也不要修改 `ui-guidelines.md`。
- Plan 或 change 會和 `product.md` 的定位、目標使用者、範圍、不做的事，或和 `ui-guidelines.md` 衝突時，停下來告訴使用者。
- `product.md` 的定位、目標使用者、範圍或不做的事用到的術語，要和用到它的那段文字一起加進術語表。除此之外，新增或修改術語表的內容，都算是 plan 或 change 分支上的 spec 修改。
- 修改本 skill 或它的 templates 時，如果改變了 plan 必須包含的內容，或 plan 必須通過的 review，要在這次修改的 PR 內文列出目前所有 open PR 裡的 plan，並寫出使用者對每個 plan 的決定：照新規則更新，或維持原樣。要更新的 plan，在它自己的分支上照 `references/plan.md` 修改 plan 的方式更新，這會讓已核准的 plan 回到使用者手上重新核准。如果某個 plan 從來沒通過新規則要求的某種 review，就像對待新的 plan 一樣完整跑那種 review，而不是只 review 修改過的部分。
- 語言：spec、plan、roadmap、PR 內文與 `tests/manual/` 用繁體中文（台灣用語）寫。PR 標題、檔名、frontmatter 的 key 與 value、需求 ID、情境 ID、分支名稱與 Mermaid 的 node ID 用英文。
