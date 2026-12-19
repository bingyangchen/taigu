# 實作 <id>

實作要在一個沒寫過、也沒改過這份 plan 的 session 裡做。Plan 有缺口，通常要到實作時才看得出來；還記得規劃過程的 agent 會憑記憶把缺口補起來，而不是回頭從 plan 和 spec 找答案。所以如果這段對話寫過或改過 plan NNNN，就停下來，請使用者開一個新的 session。

開始之前，先確認下面每一件事都成立；只要有一件不成立，就停下來告訴使用者：

- 有一個 open PR，它的分支上有 `status: approved` 的 `docs/plans/NNNN-*.md`，PR 內文也連到了核准 commit。
- 核准 commit 之後，分支上沒有任何對 `docs/plans/` 或 `docs/specs/` 的修改，merge `main` 帶進來的不算。如果實作已經開始了，就不用管這一條。
- `depends_on` 裡的每個 plan，都已經在 `main` 上以 `done` 封存。

1. Checkout PR 的分支，並讓它跟上 `main`：
   - 分支從 `main` 分出來之後，如果 `main` 又有新的 commit，就把 `main` merge 進來。絕對不要 rebase，因為 rebase 會改寫核准 commit。
   - 同樣的道理，也要提醒使用者：GitHub 提供更新分支的按鈕時，只能選「Update with merge commit」。
   - 如果 spec 檔有 merge 衝突，表示 `main` 和 plan 對不上，解衝突就等於修改 plan，要照第 3 步處理。
2. 照分支上的 spec 寫程式碼。Plan「設計稿」段落列出的畫面，照 `product-designer` skill 說的方式，依設計稿一個一個做出來。
3. 發現 plan 寫錯時，照下面的規則處理。核准 commit 之後，plan 或 spec 的任何修改都算偏差；哪些偏差要讓使用者知道，第 7 步會列出來。
   - 要修正的錯誤會改變 spec 描述的行為時，先停下來問使用者，問法跟 plan 裡寫決策的方式一樣：列出選項和取捨，再給你的建議。使用者同意後，才在這個分支上改 plan 和 spec。
   - 不會改變 spec 描述的行為的修改，不用等使用者核准。例如實作細節、`references/spec-conventions.md` 要求替既有規則某個邊界補上的情境，或是刪掉 `references/spec-conventions.md` 規定不寫進 spec 的規則或情境。
4. 測試這個分支：
   - 分支上新增或修改的情境，每個都要有測試或 `tests/manual/` 段落，驗證層級照 `references/spec-conventions.md` 選。測試照 `references/spec-conventions.md` 的格式標註情境 ID。`tests/manual/` 段落的步驟要照實際做出來的東西寫，預期結果則從情境來。
   - 既有的 `tests/manual/` 段落，如果它的情境被改過，步驟也要跟著更新。
   - 照 `SKILL.md` 的定義跑自動檢查，直到通過。
   - 照 `SKILL.md` 的定義，把分支上你能跑的手動檢查都跑一遍：用 `make start` 啟動 app，打開 `https://local.taigu.tw`，操作瀏覽器。哪項失敗就先修好再往下；修不好的話，停下來告訴使用者。
5. 進 review 之前，確認分支上這些東西都齊了，再跑一次自動檢查，直到通過：
   - 程式碼，以及第 4 步寫的測試與 `tests/manual/` 段落。
   - 每個偏差都已經寫回 spec 和 plan。
   - 實作新增或修改了程式碼必須維持的決策、限制或機制，或它們依據的實測行為（plan「決策」和「做法要點」裡的也算），都照 `references/spec-conventions.md` 規定的位置與方式記錄了；程式碼改過或刪掉的地方，相關紀錄也更新了。
   - 「做法要點」列出的法律頁面，都換上了新的條文。
   - Plan 已經設成 `status: done`，並用 `git mv` 搬進 `docs/plans/archive/`。PR 標成 ready for review 之後，只要 `docs/plans/` 裡還留著任何 plan，CI 就會失敗。
   - 偏差如果改變了這個 plan 要完成的 roadmap 工作，`roadmap.md` 也跟著改了。

   Roadmap 的其他修改，plan 階段就做完了。這次實作的 review 在分支上記下的問題和改善，照 `references/review.md`「處理 Finding」處理，不算偏差。
6. 分支新增或修改了前端畫面時，先別開始 doc review 或 code review。告訴使用者改了哪些畫面，附上它們在 `https://local.taigu.tw` 的網址，然後等使用者說畫面微調好了。這段時間使用者可能會改這個分支上的程式碼，所以接著要讀過使用者的修改：
   - 使用者的修改如果動到了 spec 寫的行為或文案，跟使用者確認之後，在這個分支上更新 spec，讓兩邊一致。這也算偏差。
   - 畫面如果和 plan「設計稿」段落列出的設計稿不一樣了，這些不同之處也算偏差，寫進 PR 內文，設計稿本身不要改。
   - 照第 4 步，替新增或修改的情境補上測試或 `tests/manual/` 段落。
   - 再跑一次自動檢查。
   - 照 `SKILL.md` 的定義，把這些修改可能影響到的手動檢查再跑一次。

   然後算出偏差。Merge `main` 會把別的 PR 的修改帶進分支，所以直接跟核准 commit 做 diff，得到的並不是偏差。該比的是「核准時分支自己的修改」和「現在分支自己的修改」：`git diff $(git merge-base <approval commit> main) <approval commit>` 對上 `git diff $(git merge-base main HEAD) HEAD`，可以用 `git range-diff`，或把兩份 diff 並排讀。

   有下面任一種情況時，先跑 doc review（見 `references/review.md`）。兩種情況的 review 範圍不同：
   - 核准 commit 之後 merge `main` 時，`main` 的修改碰到了分支也改過的 spec 檔。這時範圍是分支在 `docs/specs/` 底下的所有修改。
   - 不是上一種情況，但有偏差改到了 spec 文字。這時範圍是 spec 文字的偏差。

   Doc review 還要拿到這些輸入：
   - 核准 commit 當時的 plan（`git show <approval commit>:docs/plans/<file>`）。
   - 偏差。
   - Plan「設計稿」段落列出的設計稿。
   - 讀使用者修改時找到的、因為微調而和設計稿不同之處。

   接著跑 code review（見 `references/review.md`），輸入是：
   - 分支的修改。
   - 核准 commit 當時的 plan 與 spec（`git show <approval commit>:<path>`）。
   - 偏差。
   - 讀使用者修改時找到的、因為微調而和設計稿不同之處。

   兩種 review 的 finding，都照 `references/review.md`「處理 Finding」裡寫給實作階段的規則處理。修完之後要重跑自動檢查和手動檢查，這也是那些規則的一部分。

7. Commit 並 push，確認 PR 內文符合 `templates/pr-plan.md`，再把 PR 標成 ready for review（`gh pr ready`）。內文是對照核准 commit 寫的，不是對照分支的歷史：寫最後的狀態，在分支上發現又修好的問題不用提。內文也要符合 `SKILL.md`「每條路徑都適用的規則」對 PR 內文的要求。
   - 「目標」那一段、核准 commit 的連結，以及其他規則要求的段落都要留著，例如 PR 也改到本 skill 時，`SKILL.md`「每條路徑都適用的規則」要求列出的 plan 清單。連結要指向 commit 而不是分支，因為 merge 時 GitHub 會刪掉分支，plan 檔也會搬進封存目錄。
   - 「與 Plan 不同的地方」列出下面幾種項目，以最後一輪 review 之後的狀態為準。其他實作上的選擇不用列，使用者不需要核准它們，看 diff 也看得出來。
     - 改變了 spec 描述的行為的偏差。
     - 畫面和 plan「設計稿」段落列出的設計稿之間的不同之處。
     - 實作偏離「做法要點」裡有風險的項目（例如部署順序或資料 migration）的地方。

     各項目的來源：
     - 偏差：照第 6 步重新算出的 spec 與 plan 的偏差。
     - 畫面和設計稿的不同之處：第 6 步讀使用者修改時找到的，以及 code review 回報了、但你決定不修的。
     - 偏離「做法要點」的地方：code review 回報了、但你決定不修的。
   - 「需要你注意的地方」寫兩種事。一種是 merge 之後使用者要做的事，例如重新 build 開發用的 image。另一種是這個 PR 刪掉的 `tests/manual/` 段落原本有檢查、現在卻沒有任何測試或段落在檢查的事。
   - 「需要你做的手動檢查」就是 `SKILL.md` 說的手動檢查清單。有對應 `tests/manual/` 段落的項目，步驟和預期結果照那個段落寫。
