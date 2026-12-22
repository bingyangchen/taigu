# 收尾

Plan 和 change 的程式碼寫好之後，都照本檔做到 PR 可以讓使用者 review 為止。使用者同意過的內容，本檔用下表的名稱稱呼：

<!-- prettier-ignore -->
| 名稱 | Plan | Change |
| --- | --- | --- |
| 原本同意的版本 | 核准 commit 當時的 plan 與 spec，用 `git show <approval commit>:<path>` 讀取 | 第一則「使用者同意的內容」留言，用 `references/change.md` 第 3 步的指令讀取 |
| 目前的版本 | 分支上的 plan | 最新一則「使用者同意的內容」留言，讀取方式相同 |

1. 逐項確認以下各點都做到了：
   - 新增或修改的每個情境，都照 `references/spec-conventions.md`「驗證情境」加上了測試或 `tests/manual/` 段落。段落的步驟照實際做出來的東西寫，預期結果照情境寫。
   - 步驟過時的 `tests/manual/` 段落都更新了。
   - 程式碼必須維持的決策、限制與機制，以及它們依據的實測行為，都照 `references/spec-conventions.md` 記錄了，過時的紀錄也更新了。
   - 過時的法律頁面都換上了使用者同意的條文。
   - Spec 和目前的版本都和程式碼一致。
   - `roadmap.md` 照 `references/roadmap-conventions.md`「Plan 或 Change 怎麼更新 Roadmap」更新了。
2. 跑 `make test` 和手動檢查，做法見下面兩節。
3. 分支改變了畫面的版面、狀態或文案時，讓使用者微調畫面：
   1. 告訴使用者哪些畫面改了，附上它們在 `https://local.taigu.tw` 的網址，等使用者說微調完。
   2. 讀使用者的修改，再照第 1 步和第 2 步檢查一次這些修改影響到的地方。
   3. 使用者微調過之後，畫面和設計稿不同的地方，都寫進 PR 內文。設計稿本身不要改。
4. 跑 review（見 `references/review.md`）。先判斷要不要跑 doc review：
   - Plan：commit 之後執行 `scripts/sdd/plan.sh deviation NNNN`。輸出會列出偏差、要不要跑 doc review，以及 review 的範圍。
   - Change：開始寫程式碼之後，`docs/specs/` 又有修改才跑，而且從第 1 輪開始。範圍是分支在這段期間對 `docs/specs/` 的修改。`main` 帶進來的修改，只有動到這個分支也改過的 spec 檔時，才算在範圍裡。

   接著跑 code review，範圍是分支的修改。兩種 review 的輸入都是：
   - 目前的版本，用來檢查 spec 和程式碼有沒有照它寫。
   - 原本同意的版本，用來看出目前的版本改了哪些地方。
   - 設計稿，以及使用者微調造成了哪些不同之處。
   - 最新的偏差（只有 plan 才有），每一輪都重新執行 `scripts/sdd/plan.sh deviation NNNN` 取得。
5. 把 PR 交給使用者：
   1. 執行 `scripts/sdd/ids.sh check --fix`。它改了任何檔案時，再跑一次 `make test`。
   2. Commit 並 push。
   3. 更新 PR 的標題與內文。Plan 的標題是 `[NNNN] <English title>`，change 的標題是 `<English title>`；內文照下面「PR 內文」寫。
   4. 用 `gh pr ready` 把 PR 標成 ready for review。
   5. 執行 `scripts/sdd/wait-for-ci.sh <PR number>`，等 PR head commit 的 `Lint and test` 跑完：
      - Exit code 是 0：告訴使用者 PR 可以 review 了。在這之前不要這樣說。
      - Exit code 不是 0，而且問題是這個分支造成的：把問題修好，如果是衝突，就把 `main` merge 進分支。修好之後跑 `make test` 並 push，再執行一次 script。
      - Exit code 不是 0，但問題沒辦法解決，或不是這個分支造成的：停下來告訴使用者。

## 怎麼跑 `make test`

`make test` 會跑所有自動測試，以及 lint、格式、拼字和情境檢查。已經通過的檢查，如果它讀的檔案都沒有再改過，就會自動跳過。

- 完整的 `make test` 沒有任何檢查失敗，才算通過。
- 有情境既沒有測試、也沒有 `tests/manual/` 段落時，不算通過。情境檢查在本機遇到這種情境只會發出 warning，exit code 仍然是 0，所以要看它的輸出。Plan 還沒開始實作時，它新增的情境不受這條限制，等實作時再補上測試。
- 其他工具的 warning：
  - 這個分支新增或修改的程式碼造成的，要修掉才算通過。
  - pytest 把任何 warning 都當成失敗。第三方 library 造成的 warning，有新版修掉就升級那個 library；沒有的話，照 `api-server/pyproject.toml` 裡 `filterwarnings` 的註解列為例外。
  - 除此之外的 warning 不影響是否通過。
- 沒有通過時，找出原因並修好。修的時候用 `make test ONLY=<檢查名稱>`，只跑相關的檢查。
- 修好之後再跑一次完整的 `make test`，通過了才往下做。

## 怎麼跑手動檢查

一個分支的手動檢查包括以下幾種：

- 分支新增或修改的每個 `tests/manual/` 段落。
- 分支的修改可能影響到的其他情境，它們在 `tests/manual/` 的段落。
- 上面的段落沒有涵蓋、但這個分支需要的檢查，例如執行分支上改過的開發用 script。

照以下規則跑：

- 先執行 `make start`，讓 app 用最新的 image 執行，再打開 `https://local.taigu.tw` 操作。
- PR 離開 draft 之前，把你能跑的檢查全部跑完。之後每次 push 之前，再跑一次這次的修改可能影響到的檢查。
- 檢查失敗時，先修好再往下做。修不好就停下來告訴使用者。
- 有些檢查你只能換一種步驟來跑，例如不調整瀏覽器視窗，改成調整 iframe 的大小。換過的步驟如果可能漏掉問題，就把這項檢查列為你跑不了的，原因寫「能跑的步驟可能漏掉問題」。

## PR 內文

PR 內文是寫給使用者看的，使用者靠它決定要不要 merge，以及 merge 之後要做什麼。格式照 `templates/pr.md`。只寫會影響使用者怎麼決定、或使用者需要照著做的事。以下這些不寫：

- 看 diff 或 CI 就知道的事，例如改了哪些檔案、測試怎麼運作、每個測試涵蓋什麼、有幾個測試通過。
- 使用者同意時已經讀過的做法與規則。如果屬於 `templates/pr.md` 要求寫的事，還是要寫。
- 工作的過程，例如怎麼發現問題、一開始怎麼判斷、用了哪些工具，以及在分支上發現又修好的問題。
- 你跑過而且通過的手動檢查。
