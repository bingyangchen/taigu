# 收尾

Plan 和 change 的程式碼寫好之後，都照本檔的步驟做，直到 PR 可以交給使用者 review。

使用者同意的內容可能在過程中改過，所以本檔用兩個名稱來區分：

<!-- prettier-ignore -->
| 名稱 | Plan | Change |
| --- | --- | --- |
| 「原本同意的版本」 | 核准 commit 當時的 plan 與 spec，用 `git show <approval commit>:<path>` 讀取 | 第一則「使用者同意的內容」留言，用 `references/change.md`「把使用者同意的內容存到 PR」的指令讀取 |
| 「目前的版本」 | 分支上的 plan | 最新一則「使用者同意的內容」留言，讀取方式相同 |

依序做以下的事：

1. 逐項確認以下各點都做到了：
   - Spec 和「目前的版本」都和程式碼一致。
   - 新增或修改的每個情境，都照 `references/spec-conventions.md`「驗證情境」加上了測試或 `tests/manual/` 段落。段落的步驟照實際做出來的東西寫，預期結果照情境寫。
   - 步驟過時的 `tests/manual/` 段落都更新了。
   - 照 `references/spec-conventions.md` 的規定，記錄了程式碼必須維持的決策、限制與機制，以及它們依據的實測行為。過時的紀錄也更新了。
   - 過時的法律頁面都換上了使用者同意的條文。
   - `roadmap.md` 照 `references/roadmap-conventions.md`「Plan 或 Change 怎麼更新 Roadmap」更新了。
2. 跑 `make test` 和手動檢查，做法見下面兩節。
3. 如果分支改變了畫面的版面、狀態或文案，就讓使用者微調畫面：
   1. 告訴使用者哪些畫面改了，附上它們在 `https://local.taigu.tw` 的網址，等使用者說微調完。
   2. 讀使用者的修改，再照第 1 步和第 2 步檢查一次這些修改影響到的地方。
   3. 使用者微調過的地方如果和設計稿不同，就寫進 PR 內文。設計稿本身不要改。
4. 跑 review（見 `references/review.md`）。
   1. 判斷要不要跑 doc review，需要就先跑：
      - Plan：commit 之後執行 `scripts/sdd/plan.sh deviation NNNN`。它會列出偏差，也就是使用者核准之後 plan 和 spec 改了什麼，也會列出要不要跑 doc review，以及 review 的範圍。
      - Change：開始寫程式碼之後，`docs/specs/` 又有修改時才跑。輪數重新從第 1 輪算起，範圍包括：
        - 分支在這段期間對 `docs/specs/` 的修改。
        - 這段期間從 `main` merge 進來的修改，但只算動到這個分支也改過的 spec 檔的那些。
   2. 跑 code review，範圍是分支的所有修改。

   兩種 review 的輸入都是：
   - 「目前的版本」，用來檢查 spec 和程式碼有沒有照它寫。
   - 「原本同意的版本」，用來看出「目前的版本」改了哪些地方。
   - 設計稿，以及使用者微調之後和設計稿不同的地方。
   - 最新的偏差（只有 plan 才有）。每一輪都重新執行 `scripts/sdd/plan.sh deviation NNNN` 取得。
5. 把 PR 交給使用者：
   1. 執行 `scripts/sdd/ids.sh check --fix`。如果它改了任何檔案，就再跑一次 `make test`。
   2. Commit 並 push。
   3. 更新 PR 的標題與內文。Plan 的標題是 `[NNNN] <English title>`，change 的標題是 `<English title>`；內文照下面「PR 內文」寫。
   4. 用 `gh pr ready` 把 PR 標成 ready for review。
   5. 執行 `scripts/sdd/wait-for-ci.sh <PR number>`，等 PR head commit 的 `Lint and test` 跑完，再依結果處理：
      - Exit code 是 0：告訴使用者 PR 可以 review 了。在這之前不要這樣說。
      - Exit code 不是 0，原因是這個分支造成的問題，或分支和 `main` 的衝突：照下面「PR 標成 Ready 之後又要修改」處理。
      - Exit code 不是 0，但問題沒辦法解決，或不是這個分支造成的：停下來告訴使用者。

## PR 標成 Ready 之後又要修改

不管是 CI 沒過、分支和 `main` 有衝突，還是使用者要求修改，都照以下步驟做：

1. 做需要的修改。如果是和 `main` 有衝突，就把 `main` merge 進分支。
2. 跑 `make test`，以及這次的修改可能影響到的手動檢查。
3. 看這次的修改有沒有改變 spec 文字的意思或程式碼的行為：
   - 有：用 `gh pr ready --undo` 把 PR 改回 draft，再從本檔的第 4 步（跑 review）重新往下做。
   - 沒有：push，再執行一次 `scripts/sdd/wait-for-ci.sh <PR number>`。

## 怎麼跑 `make test`

`make test` 會跑所有自動測試，以及 lint、格式、拼字和情境檢查。已經通過的檢查，如果它讀的檔案都沒有再改過，就會自動跳過。

`make test` 不加 `ONLY`，把所有檢查都跑完，並且符合以下各點，才算通過：

- 沒有任何檢查失敗。
- 每個情境都有測試或 `tests/manual/` 段落。還沒開始實作的 plan 例外，它新增的情境等實作時再補上測試。
- 這個分支新增或修改的程式碼，沒有造成任何 warning。

情境檢查在本機遇到沒有測試、也沒有段落的情境時，只會發出 warning，exit code 仍然是 0，所以一定要看它的輸出。

其他不是這個分支造成的 warning，不影響是否通過，只有 pytest 例外：pytest 把任何 warning 都當成失敗。如果 pytest 的 warning 來自第三方 library，先看有沒有已經修掉它的新版，有就升級；沒有的話，照 `api-server/pyproject.toml` 裡 `filterwarnings` 的註解列為例外。

沒有通過時，找出原因並修好。修的時候用 `make test ONLY=<檢查名稱>`，只跑相關的檢查。修好之後再跑一次完整的 `make test`，通過了才往下做。

## 怎麼跑手動檢查

要跑的手動檢查有以下幾種：

- 分支新增或修改的每個 `tests/manual/` 段落。
- 其他可能被這個分支影響到的 `tests/manual/` 段落。
- 上面的段落沒有涵蓋，但這個分支需要的檢查，例如執行分支上改過的開發用 script。

照以下規則跑：

- 先執行 `make start`，讓 app 用最新的 image 執行，再打開 `https://local.taigu.tw` 操作。
- PR 離開 draft 之前，把你能跑的檢查全部跑完。之後每次 push 之前，再跑一次這次的修改可能影響到的檢查。
- 檢查失敗時，先修好再往下做。修不好就停下來告訴使用者。
- 有些檢查你沒辦法照原本的步驟跑，只能換一種方式，例如用調整 iframe 的大小代替調整瀏覽器視窗。如果換了方式可能漏掉問題，就不算跑過。把這項檢查留給使用者做，寫進 PR 內文，原因寫「換過的檢查方式可能漏掉問題」。

## PR 內文

使用者靠 PR 內文決定要不要 merge，以及 merge 之後要做什麼。所以只寫會影響這個決定的事，以及使用者需要照著做的事。格式照 `templates/pr.md`。

以下這些不寫：

- 看 diff 或 CI 就知道的事，例如改了哪些檔案、測試怎麼運作、每個測試涵蓋什麼、有幾個測試通過。
- 使用者同意時已經讀過的做法與規則（但如果 `templates/pr.md` 有特別要求，還是要寫）。
- 工作的過程，例如怎麼發現問題、一開始怎麼判斷、用了哪些工具，以及在分支上發現又修好的問題。
- 你跑過而且通過的手動檢查。
